// Integration and packaging regression tests for Haow v0.2.2.
// These tests are read-only towards the real profile; bundler fixtures use the OS temp directory.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { buildClient } from '../build.mjs'
import { tokens } from '../src/palette.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = rel => readFileSync(join(ROOT, rel), 'utf8')
const pkg = JSON.parse(read('package.json'))
const css = Object.fromEntries(['reading', 'a2ui', 'settings', 'editor'].map(name => [name, read(`src/${name}.css`)]))
const CLIENT_CSS_KEYS = ['reading', 'a2ui', 'settings', 'editor']
// Keep in sync with the plugin contract exported by src/ui.js and confirmed with shell.
const EXPECTED_CLIENT_INJECT = ['slots', 'theme', 'locale', 'contextMenus', 'connection']

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')
  return new RegExp(`^${escaped}$`)
}

function packaged(rel) {
  return pkg.files.some(entry => entry.includes('*') ? globToRegExp(entry).test(rel) : entry === rel)
}

// Follow relative imports from a Node-runtime entry to find every file the host needs.
function runtimeGraph(entry) {
  const seen = new Set()
  const queue = [entry]
  while (queue.length > 0) {
    const rel = queue.shift()
    if (seen.has(rel)) continue
    seen.add(rel)
    const source = read(rel)
    for (const m of source.matchAll(/(?:from\s+|import\s*)['"](\.\.?\/[^'"]+)['"]/g)) {
      const target = posix.normalize(posix.join(posix.dirname(rel), m[1]))
      assert.ok(existsSync(join(ROOT, target)), `${rel}: missing runtime import ${m[1]}`)
      if (target.endsWith('.js') && target.startsWith('src/')) queue.push(target)
    }
  }
  return [...seen]
}

function tempFixture(prefix = 'haow-build-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function loadClientFactory(code) {
  let loaded
  const sandbox = { window: { __ModuleLoader__: { load(mod) { loaded = mod } } } }
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  assert.ok(loaded, 'client.js must call window.__ModuleLoader__.load')
  return loaded
}

test('package stays private v0.2.2 for exactly DSH RC1 through RC5 with no runtime dependencies', () => {
  assert.equal(pkg.name, '@jianghaowenjhw/dsh-theme-haow')
  assert.equal(pkg.version, '0.2.2')
  assert.equal(pkg.private, true)
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.engines.dsh, '0.3.0-rc.1 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4 || 0.3.0-rc.5')
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.devDependencies, undefined)
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  for (const name of ['@deepseek-ai/dsh-client-ui-theme', '@deepseek-ai/dsh-client-ui-settings-general',
    '@deepseek-ai/dsh-client-ui-session-panel', '@deepseek-ai/dsh-client-ui-context-menu',
    '@deepseek-ai/dsh-client-ui-conversation', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-connection']) {
    assert.ok(pkg.dsh.client.inject.includes(name), `dsh.client.inject must wait for ${name}`)
  }
  assert.ok(read(pkg.dsh.bundle.patch).includes(`name: '${pkg.name}'`))
  assert.ok(pkg.scripts.build.includes('node build.mjs'))
  assert.ok(pkg.scripts.test.includes('node build.mjs --check'))
  assert.ok(pkg.scripts.test.includes('node --test test/*.test.mjs'))
})

test('packaging ships every host runtime file and never backups, tests or user data', () => {
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'icon.svg',
    'README.md', '阅读样例.md', 'LICENSE', 'src/schema.js', 'src/storage.js', 'src/bridge.js']) {
    assert.ok(pkg.files.includes(required), `package.json files is missing ${required}`)
  }
  for (const entry of pkg.files) {
    assert.ok(!entry.includes('.backup'), `backup must not be packaged: ${entry}`)
    assert.ok(!/^(?:\.|test(?:\/|$))/.test(entry), `tests or dotfiles must not be packaged: ${entry}`)
    assert.ok(!/\.test\.|settings\.json|styles\/|\.localstorage|user/i.test(entry), `test or user data must not be packaged: ${entry}`)
    if (entry.includes('*')) {
      const sample = entry.replace('locale/', '')
      assert.ok(sample.length > 0)
    } else {
      assert.ok(existsSync(join(ROOT, entry)), `files entry does not exist: ${entry}`)
    }
  }
  for (const language of ['zh', 'en']) {
    assert.ok(packaged(`locale/${language}.json`), `locale/${language}.json must be packaged`)
  }
  const hostFiles = runtimeGraph('index.js')
  for (const rel of hostFiles) assert.ok(packaged(rel), `host runtime file is not declared in package.json files: ${rel}`)
  for (const name of ['ui', 'editor', 'typography', 'preferences', 'palette']) {
    assert.ok(!hostFiles.includes(`src/${name}.js`), `client-only module must not be imported by the host entry: ${name}`)
  }
  // bridge.js holds the shared wire protocol and is imported by both storage.js and the browser bundle.
  assert.ok(hostFiles.includes('src/bridge.js'), 'storage.js and the client share src/bridge.js')
  assert.ok(!existsSync(join(ROOT, 'node_modules')), 'the theme must stay dependency-free')
})

test('generated client.js matches a fresh closure bundle of every client module', () => {
  const built = buildClient()
  assert.equal(read('client.js'), built.code, 'client.js is stale: run node build.mjs')
  assert.deepEqual(built.css, CLIENT_CSS_KEYS)
  assert.equal(built.modules.at(-1), 'ui')
  assert.equal(built.modules[0], 'schema')
  const clientSources = readdirSync(join(ROOT, 'src'))
    .filter(file => file.endsWith('.js') && file !== 'storage.js')
    .map(file => file.slice(0, -3))
  assert.deepEqual([...built.modules].sort(), clientSources.sort(), 'every client-side src/*.js module must be reachable from ui.js, and only those')
  assert.deepEqual([...built.code.matchAll(/require\('([^']+)'\)/g)].map(m => m[1]), ['react'], 'React is the only host requirement')
  assert.ok(built.code.includes("const React = require('react')"))
  const closures = [...built.code.matchAll(/^    __haow\[("(?:[^"\\]|\\.)*")\] = \(\(\) => \{$/gm)].map(m => JSON.parse(m[1]))
  assert.deepEqual(closures, built.modules, 'each local module must live in its own closure')
  assert.doesNotMatch(built.code, /^\s*(?:import|export)\s/m, 'no ESM syntax may remain in the browser artifact')
  assert.doesNotMatch(built.code, /\bimport\s*\(/, 'no dynamic import may remain in the browser artifact')
  assert.doesNotMatch(built.code, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:\/\/|@import\b|url\(|\.setTheme\s*\(/,
    'the client bundle must not fetch, embed URLs, import CSS or rewrite DSH appearance preferences')
  assert.ok(!built.code.includes('.backup'), 'backups must never leak into the bundle')
  assert.ok(!built.code.includes('node:'), 'Node built-ins must never leak into the browser artifact')
})

test('client wiring keeps the shell slots, overlay, menu and sheet scoping from the finalized UI', () => {
  const built = buildClient()
  for (const marker of [
    'settings.section', 'conversation.session.panel.section', 'sessionHeader', 'haow.open-panel',
    'haow.styles', 'data-haow-styles', 'showSwitcher', 'haow-settings haow-page',
    'data-haow-panel', '在会话面板显示 HaoW 排版', 'Show HaoW typography in the session panel', 'HaoW 排版',
  ]) {
    assert.ok(built.code.includes(marker), `client bundle is missing the UI wiring marker: ${marker}`)
  }
  // Acceptance-fix wiring: stale save dialog guard, separate formula annotation nodes, and
  // compact pinned rows that stay distinguishable by their block name.
  for (const marker of ['dialogStale', 'baseMode', 'baseId', 'mord text', 'cjk_fallback', 'haow-quick-block', 'haow-quick-item']) {
    assert.ok(built.code.includes(marker), `client bundle is missing the acceptance-fix wiring marker: ${marker}`)
  }
  assert.ok(!built.code.includes('打开 HaoW 排版面板'), 'the retired menu label must not come back')
  assert.match(css.settings, /\.haow-settings\.haow-page\b/, 'settings page styles are scoped')
  assert.match(css.settings, /\.haow-panel\b/, 'sidebar panel styles are present')
  assert.match(css.settings, /\.haow-sample\b/, 'live sample styles are present')
  assert.match(css.settings, /\.haow-settings \.haow-sample > article svg\.image\b/, 'the sample SVG image consumes image variables')
  assert.match(css.settings, /p:has\(> svg\.image\)/, 'image paragraph rhythm targets the sample SVG image node')
  assert.match(css.editor, /\.haow-editor\b/, 'editor styles are scoped under .haow-editor')
  assert.match(css.editor, /\.haow-quick\b/, 'quick-field styles are scoped under .haow-quick')
  // The export download helper is the only browser DOM touch point in ui.js; it runs only on click.
  const ui = read('src/ui.js')
  const downloadAt = ui.indexOf('function haowUiDownload')
  assert.ok(downloadAt > 0, 'ui.js should define the download helper')
  for (const match of ui.matchAll(/\bdocument\./g)) {
    assert.ok(match.index > downloadAt, 'document.* may only be used inside the click-time download helper')
  }
  assert.ok(!/\bwindow\./.test(ui), 'ui.js must not access window directly')
})

test('the lazy factory initializes without DOM/localStorage and returns the host plugin contract', () => {
  const built = buildClient()
  const loaded = loadClientFactory(built.code)
  assert.equal(loaded.id, pkg.name)
  assert.equal(typeof loaded.factory, 'function')
  assert.deepEqual(Object.keys(loaded).sort(), ['factory', 'id'])
  // A frozen token stands in for React only to prove the factory needs nothing else and does not call React while loading.
  const hostReact = Object.freeze({})
  const requested = []
  const plugin = loaded.factory(name => { requested.push(name); return hostReact })
  assert.deepEqual(requested, ['react'])
  assert.equal(typeof plugin.apply, 'function')
  assert.ok(Array.isArray(plugin.inject))
  assert.deepEqual(Array.from(plugin.inject), EXPECTED_CLIENT_INJECT)
  assert.deepEqual(Object.keys(plugin).sort(), ['apply', 'inject'])
})

test('readable runtime modules load as plain Node ESM and the host entry only touches host files', async () => {
  const host = await import(pathToFileURL(join(ROOT, 'index.js')).href)
  assert.equal(typeof host.apply, 'function')
  assert.doesNotMatch(read('index.js'), /\bfrom\s+['"]react['"]/)
  const schema = await import(pathToFileURL(join(ROOT, 'src', 'schema.js')).href)
  for (const name of ['blocks', 'defaultStyle', 'defaultSettings', 'validateStyle', 'validateSettings', 'effectiveValue', 'migrateV1']) {
    assert.ok(name in schema, `schema.js must export ${name}`)
  }
  assert.ok(Array.isArray(schema.blocks) && schema.blocks.length > 0)
})

test('both palettes supply a complete pair and preserve semantic colors', () => {
  for (const [key, pair] of Object.entries(tokens)) {
    assert.doesNotMatch(key, /diff|warn|success|error/)
    for (const mode of ['light', 'dark']) assert.match(pair[mode], /^#[\da-f]{6}([\da-f]{2})?$/)
  }
  assert.deepEqual(tokens['--dsw-alias-bg-base'], { light: '#e3eddf', dark: '#1d1c1a' })
  assert.deepEqual(tokens['--dsw-alias-link'], { light: '#1a4d8f', dark: '#e5594d' })
})

test('every editable field from the shared schema has a visible effect in the typography engine', async () => {
  const schema = await import('../src/schema.js')
  const { stylesheet } = await import('../src/typography.js')
  // Coverage is checked against the live schema; block/field totals are deliberately not pinned here
  // because the model keeps growing (for example table spacing and cell fields).
  const blockIds = new Set(schema.blocks.map(block => block.id))
  for (const id of ['base', 'p', 'quote', 'list', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'th', 'td', 'tableCode', 'inlineCode', 'codeBlock', 'inlineMath', 'blockMath',
    'hr', 'link', 'strong', 'em', 'image', 'user', 'thinking', 'a2ui']) {
    assert.ok(blockIds.has(id), `schema.blocks is missing the ${id} block`)
  }
  const totalFields = schema.blocks.reduce((sum, block) => sum + block.fields.length, 0)
  assert.ok(totalFields > 0, 'schema.blocks must define editable fields')
  const base = schema.validateStyle(schema.defaultStyle('light'))
  assert.deepEqual(base.values, {}, 'default style stores overrides only')
  const plain = stylesheet(base, css)
  assert.equal(typeof plain, 'string')
  assert.ok(plain.length > 1000)

  const withCompanion = value => schema.validateStyle({
    ...base, values: value ? { 'base.fullWidth': false } : {},
  })
  // One field is only meaningful in context: a measure cap applies when fullWidth is off.
  // For that field both the baseline and the candidate disable fullWidth; every other field
  // is compared directly against the untouched default style.
  const baselineFor = path => path === 'base.width' ? stylesheet(withCompanion(true), css) : plain
  const failures = []
  let checked = 0
  for (const block of schema.blocks) {
    for (const field of block.fields) {
      const path = `${block.id}.${field.key}`
      const baselineStyle = withCompanion(path === 'base.width')
      const effective = schema.effectiveValue(baselineStyle, path)
      let candidate
      if (field.type === 'boolean') candidate = !effective
      else if (field.type === 'select') candidate = field.options.find(option => option.value !== effective)?.value
      else if (field.type === 'font') candidate = 'Haow Test Font'
      else if (field.type === 'color') candidate = '#123456'
      else if (field.type === 'number') {
        const decimals = (String(field.step).split('.')[1] || '').length
        const round = value => Number(value.toFixed(decimals))
        if (field.key === 'px' && effective === 0) candidate = 16
        else {
          candidate = round(Number(effective) + field.step)
          if (candidate > field.max) candidate = round(Number(effective) - field.step)
          if (candidate < field.min) candidate = field.min
        }
      }
      assert.notEqual(candidate, undefined, `${path}: cannot derive a candidate value`)
      assert.notEqual(candidate, effective, `${path}: candidate must differ from the effective default`)
      const next = schema.validateStyle({ ...baselineStyle, values: { ...baselineStyle.values, [path]: candidate } })
      assert.equal(schema.effectiveValue(next, path), candidate, `${path}: candidate must survive validateStyle`)
      checked += 1
      if (stylesheet(next, css) === baselineFor(path)) failures.push(`${path} (${field.type}, -> ${JSON.stringify(candidate)})`)
    }
  }
  assert.equal(checked, totalFields)
  assert.deepEqual(failures, [], `fields with no effect on the stylesheet output: ${failures.join(', ')}`)
})

test('bundler isolates local modules, resolves named/alias/default/namespace imports and rejects unresolved references', () => {
  const dir = tempFixture()
  const write = (rel, text) => {
    const file = join(dir, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  try {
    write('package.json', JSON.stringify({ name: '@x/haow-fixture', version: '0.2.2-test' }))
    write('src/base.js', [
      'export const answer = 40',
      'const hidden = 2',
      'export function add(a, b = hidden) { return a + b }',
      "export default function named() { return 'default' }",
      'export { answer as aliasAnswer }',
      '',
    ].join('\n'))
    write('src/helper.js', [
      "import { answer as a, add } from './base.js'",
      'export const doubled = () => add(a, 2)',
      'export { add }',
      '',
    ].join('\n'))
    write('src/ui.js', [
      "import { doubled, add } from './helper.js'",
      "import base from './base.js'",
      "import * as ns from './base.js'",
      "import './base.js'",
      "export const inject = ['slots']",
      'export function register(ctx, React, id, css) {',
      '  ctx.got = { id, React, css, value: doubled(), add: add(1, 3), d: base(), nsAnswer: ns.answer }',
      '}',
      '',
    ].join('\n'))
    for (const name of CLIENT_CSS_KEYS) write(`src/${name}.css`, `.${name} { color: red }\n`)
    const { code, modules, css: keys } = buildClient({ root: dir })
    assert.deepEqual(modules, ['base', 'helper', 'ui'])
    assert.deepEqual(keys, CLIENT_CSS_KEYS)
    const loaded = loadClientFactory(code)
    assert.equal(loaded.id, '@x/haow-fixture')
    const hostReact = Object.freeze({})
    const plugin = loaded.factory(name => { assert.equal(name, 'react'); return hostReact })
    assert.deepEqual(Array.from(plugin.inject), ['slots'])
    const ctx = {}
    plugin.apply(ctx)
    assert.equal(ctx.got.id, '@x/haow-fixture')
    assert.equal(ctx.got.React, hostReact)
    assert.equal(ctx.got.value, 42)
    assert.equal(ctx.got.add, 4)
    assert.equal(ctx.got.d, 'default')
    assert.equal(ctx.got.nsAnswer, 40)
    assert.equal(ctx.got.css.editor, '.editor { color: red }\n')
    assert.equal((code.match(/require\('react'\)/g) || []).length, 1)

    const rejected = [
      ["import { nope } from './base.js'\nexport const inject = []\nexport function register() {}\n", /unresolved import "nope"/],
      ["export { missing }\nexport const inject = []\nexport function register() {}\n", /unresolved export "missing"/],
      ["export * from './base.js'\nexport const inject = []\nexport function register() {}\n", /export \*/],
      ["import x from './nowhere.js'\nexport const inject = []\nexport function register() {}\n", /unresolved import "\.\/nowhere\.js"/],
      ["import x from 'react'\nexport const inject = []\nexport function register() {}\n", /not a local module/],
      ["import('./base.js')\nexport const inject = []\nexport function register() {}\n", /dynamic import/],
      ['export const a = 1, b = 2\nexport const inject = []\nexport function register() {}\n', /one binding per line/],
      ["export default () => 1\nexport const inject = []\nexport function register() {}\n", /default exports are not supported/],
    ]
    for (const [source, expected] of rejected) {
      write('src/ui.js', source)
      assert.throws(() => buildClient({ root: dir }), expected, String(expected))
    }
    write('src/ui.js', "import { x } from './cycle.js'\nexport const inject = []\nexport function register() {}\n")
    write('src/cycle.js', "import { x } from './ui.js'\nexport const x = 1\n")
    assert.throws(() => buildClient({ root: dir }), /circular local import/)
    write('src/ui.js', "export const inject = []\nexport function register() {}\n")
    rmSync(join(dir, 'src', 'editor.css'))
    assert.throws(() => buildClient({ root: dir }), /missing src\/editor\.css/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
