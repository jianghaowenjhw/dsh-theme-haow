// Pure in-memory checks for the v0.2 schema. No file writes, no browser storage,
// no real profile or DSH configuration is touched by this suite.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  blocks, defaultStyle, defaultSettings, validateStyle, validateSettings, effectiveValue, migrateV1,
} from '../src/schema.js'

const rawStyle = (values = {}, extra = {}) => ({ version: 2, id: 'mine', name: '我的排版', mode: 'light', values, ...extra })
const cleaned = values => validateStyle(rawStyle(values)).values
const snap = (path, value) => validateStyle(rawStyle({ [path]: value })).values[path]
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

const REQUIRED_BLOCKS = [
  'base', 'p', 'quote', 'list', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'th', 'td', 'tableCode', 'inlineCode', 'codeBlock', 'inlineMath', 'blockMath',
  'hr', 'link', 'strong', 'em', 'image', 'user', 'thinking', 'a2ui',
]
const REQUIRED_BASE = ['size', 'lineHeight', 'responsive', 'fullWidth', 'width', 'fonts', 'preview', 'a2ui']
const EXPECTED_KEYS = {
  base: REQUIRED_BASE,
  p: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'weight', 'indent', 'before', 'after', 'align', 'color'],
  quote: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'before', 'after', 'color', 'borderColor'],
  list: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'before', 'after'],
  li: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'before', 'after'],
  h1: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'weight', 'before', 'after', 'color'],
  table: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'before', 'after', 'borderColor', 'stripe'],
  th: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'weight', 'paddingX', 'paddingY', 'color', 'background'],
  td: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'weight', 'paddingX', 'paddingY', 'color'],
  tableCode: ['font', 'size', 'px', 'lineHeight', 'color', 'background'],
  inlineCode: ['font', 'size', 'px', 'lineHeight', 'color', 'background'],
  codeBlock: ['font', 'size', 'px', 'lineHeight', 'before', 'after', 'padding', 'color', 'background', 'borderColor'],
  inlineMath: ['zhFont', 'latinFont', 'size', 'px', 'color'],
  blockMath: ['zhFont', 'latinFont', 'size', 'px', 'align', 'before', 'after', 'color'],
  hr: ['thickness', 'style', 'color', 'before', 'after'],
  link: ['color', 'underline'],
  strong: ['zhFont', 'latinFont', 'color'],
  em: ['zhFont', 'latinFont', 'color'],
  image: ['maxWidth', 'radius', 'gap', 'before', 'after'],
  user: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight'],
  thinking: ['zhFont', 'latinFont', 'size', 'px', 'lineHeight', 'color'],
  a2ui: ['titleFont', 'bodyFont', 'codeFont', 'lineHeight', 'accent'],
}
for (const id of ['h2', 'h3', 'h4', 'h5', 'h6']) EXPECTED_KEYS[id] = EXPECTED_KEYS.h1
const EXPECTED_INHERIT = {
  'p.lineHeight': 'base.lineHeight',
  'quote.lineHeight': 'base.lineHeight',
  'list.lineHeight': 'base.lineHeight',
  'li.lineHeight': 'base.lineHeight',
  'th.zhFont': 'table.zhFont', 'th.latinFont': 'table.latinFont',
  'th.size': 'table.size', 'th.px': 'table.px', 'th.lineHeight': 'table.lineHeight',
  'td.zhFont': 'table.zhFont', 'td.latinFont': 'table.latinFont',
  'td.size': 'table.size', 'td.px': 'table.px', 'td.lineHeight': 'table.lineHeight',
}

test('schema is a pure standalone module with the agreed exports', () => {
  const source = readFileSync(new URL('../src/schema.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /\b(window|document|localStorage|sessionStorage|fetch|process|require|Buffer)\b/)
  assert.doesNotMatch(source, /^\s*import\s/m)
  assert.doesNotMatch(source, /\bexport\s+default\b/)
  assert.doesNotMatch(source, /\bexport\s*\{/)
  for (const name of ['blocks', 'defaultStyle', 'defaultSettings', 'validateStyle', 'validateSettings', 'effectiveValue', 'migrateV1']) {
    assert.ok(source.includes(`export const ${name}`) || source.includes(`export function ${name}`), name)
  }
  assert.deepEqual(JSON.parse(JSON.stringify(blocks)), blocks)
})

test('blocks declare every required block and field with strict metadata', () => {
  assert.ok(Array.isArray(blocks))
  assert.deepEqual(blocks.map(block => block.id), REQUIRED_BLOCKS)
  const paths = new Set()
  const fieldsByPath = new Map()
  for (const block of blocks) {
    assert.deepEqual(Object.keys(block).sort(), ['en', 'fields', 'id', 'zh'], block.id)
    assert.match(block.id, /^[A-Za-z0-9]+$/)
    assert.ok(typeof block.zh === 'string' && block.zh.length > 0)
    assert.ok(typeof block.en === 'string' && block.en.length > 0)
    assert.ok(Array.isArray(block.fields) && block.fields.length > 0)
    const keys = new Set()
    for (const field of block.fields) {
      const path = `${block.id}.${field.key}`
      assert.match(field.key, /^[A-Za-z0-9]+$/, path)
      assert.ok(!keys.has(field.key), `duplicate ${path}`)
      assert.ok(!paths.has(path), `duplicate ${path}`)
      keys.add(field.key)
      paths.add(path)
      fieldsByPath.set(path, field)
      assert.ok(typeof field.zh === 'string' && field.zh.length > 0, path)
      assert.ok(typeof field.en === 'string' && field.en.length > 0, path)
      assert.ok(['number', 'font', 'color', 'select', 'boolean'].includes(field.type), path)
      const allowed = ['key', 'zh', 'en', 'type', 'default', 'min', 'max', 'step', 'unit', 'options', 'inherit']
      for (const key of Object.keys(field)) assert.ok(allowed.includes(key), `${path}.${key}`)
      if (field.type === 'number') {
        assert.equal(typeof field.unit, 'string', path)
        assert.ok(field.unit.length > 0, path)
        for (const edge of ['min', 'max', 'step']) assert.ok(Number.isFinite(field[edge]), `${path}.${edge}`)
        assert.ok(field.min < field.max && field.step > 0, path)
        if (field.default === null) {
          // Inherited numbers are only prose line heights and th/td table metrics.
          assert.ok(typeof field.inherit === 'string' && field.inherit.length > 0, path)
        } else {
          assert.equal(typeof field.default, 'number', path)
          assert.ok(field.default >= field.min && field.default <= field.max, path)
          const steps = (field.default - field.min) / field.step
          assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${path} default must sit on its step grid`)
          assert.equal(field.inherit, undefined, path)
        }
      } else {
        for (const edge of ['min', 'max', 'step', 'unit']) assert.equal(field[edge], undefined, `${path}.${edge}`)
        if (field.type === 'boolean') {
          assert.equal(typeof field.default, 'boolean', path)
          assert.equal(field.inherit, undefined, path)
        } else if (field.type === 'font') {
          // Most fonts are '' (theme role default); th/td fonts inherit table.*.
          if (field.default === null) assert.ok(typeof field.inherit === 'string' && field.inherit.length > 0, path)
          else {
            assert.equal(field.default, '', path)
            assert.equal(field.inherit, undefined, path)
          }
        }
        else if (field.type === 'color') {
          assert.equal(field.default, '', path)
          assert.equal(field.inherit, undefined, path)
        }
        else {
          assert.equal(field.type, 'select', path)
          assert.equal(field.inherit, undefined, path)
          assert.ok(Array.isArray(field.options) && field.options.length > 1, path)
          const values = new Set()
          for (const option of field.options) {
            assert.deepEqual(Object.keys(option).sort(), ['en', 'value', 'zh'], path)
            assert.ok(typeof option.value === 'string' && option.value.length > 0, path)
            assert.ok(typeof option.zh === 'string' && option.zh.length > 0, path)
            assert.ok(typeof option.en === 'string' && option.en.length > 0, path)
            assert.ok(!values.has(option.value), `${path} duplicate option`)
            values.add(option.value)
          }
          assert.ok(values.has(field.default), `${path} default must be an option`)
        }
      }
    }
  }
  const inheritMap = {}
  for (const [path, field] of fieldsByPath) {
    if (!field.inherit) continue
    const target = fieldsByPath.get(field.inherit)
    assert.ok(target, `${path} inherits unknown ${field.inherit}`)
    assert.equal(target.type, field.type, `${path} inherits ${field.inherit} with a different type`)
    assert.notEqual(target.default, null, `${path} inherits ${field.inherit} which has no concrete default`)
    assert.notEqual(field.inherit, path, path)
    inheritMap[path] = field.inherit
  }
  assert.deepEqual(inheritMap, EXPECTED_INHERIT)
  for (const [id, keys] of Object.entries(EXPECTED_KEYS)) {
    const block = blocks.find(item => item.id === id)
    const actual = block.fields.map(field => field.key)
    if (id.startsWith('h') && !['hr'].includes(id)) assert.deepEqual(actual, EXPECTED_KEYS.h1, id)
    else assert.deepEqual(actual, keys, id)
  }
  // All five control types are actually exercised.
  const types = new Set(blocks.flatMap(block => block.fields.map(field => field.type)))
  assert.deepEqual([...types].sort(), ['boolean', 'color', 'font', 'number', 'select'])
})

test('defaultStyle returns fresh, override-free originals; defaultSettings is fresh too', () => {
  const light = defaultStyle('light')
  const dark = defaultStyle('dark')
  assert.deepEqual(light, { version: 2, id: 'default', name: '青笺', mode: 'light', values: {} })
  assert.deepEqual(dark, { version: 2, id: 'default', name: '松烟', mode: 'dark', values: {} })
  assert.notEqual(light, defaultStyle('light'))
  assert.notEqual(light.values, defaultStyle('light').values)
  light.values['p.before'] = 0
  assert.deepEqual(defaultStyle('light').values, {})
  assert.throws(() => defaultStyle('sepia'), /mode/)
  assert.throws(() => defaultStyle(), /mode/)

  const settings = defaultSettings()
  assert.deepEqual(settings, {
    version: 2, active: { light: 'default', dark: 'default' }, pins: [], panel: false, showSwitcher: true,
  })
  assert.notEqual(settings, defaultSettings())
  assert.notEqual(settings.active, defaultSettings().active)
  assert.notEqual(settings.pins, defaultSettings().pins)
  settings.active.light = 'mine'
  settings.pins.push('p.before')
  settings.panel = true
  settings.showSwitcher = false
  assert.deepEqual(defaultSettings(), {
    version: 2, active: { light: 'default', dark: 'default' }, pins: [], panel: false, showSwitcher: true,
  })
  assert.deepEqual(validateStyle(defaultStyle('light')), { version: 2, id: 'default', name: '青笺', mode: 'light', values: {} })
})

test('validateStyle rejects malformed documents with clear errors', () => {
  for (const bad of [null, undefined, 1, 'style', [], true]) assert.throws(() => validateStyle(bad), /style/)
  assert.throws(() => validateStyle({ ...rawStyle(), version: 1 }), /version/)
  assert.throws(() => validateStyle({ ...rawStyle(), version: '2' }), /version/)
  assert.throws(() => validateStyle({ ...rawStyle(), version: undefined }), /version/)
  assert.throws(() => validateStyle({ ...rawStyle(), mode: 'sepia' }), /mode/)
  assert.throws(() => validateStyle({ ...rawStyle(), mode: undefined }), /mode/)
  for (const id of ['', 'Default', 'DEFAULT', '1abc', '-abc', 'a_b', 'a.b', 'a b', 'äbc', 'a/b', 'a'.repeat(65), 5, null]) {
    assert.throws(() => validateStyle({ ...rawStyle(), id }), /id/, String(id))
  }
  for (const id of ['a', 'a-b-c', 'a'.repeat(64), 'default', 'legacy-v1', 'x-1']) {
    assert.equal(validateStyle({ ...rawStyle(), id }).id, id)
  }
  for (const name of [5, null, '', '   ', 'x'.repeat(81), 'a\nb', 'a\tb', 'a\u0000b']) {
    assert.throws(() => validateStyle({ ...rawStyle(), name }), /name/, JSON.stringify(name))
  }
  assert.equal(validateStyle({ ...rawStyle(), name: '  ok  ' }).name, 'ok')
  assert.equal(validateStyle({ ...rawStyle(), name: 'x'.repeat(80) }).name.length, 80)
  for (const values of ['x', [], 5, null, true]) {
    assert.throws(() => validateStyle({ ...rawStyle(), values }), /values/, String(values))
  }
  assert.deepEqual(validateStyle({ version: 2, id: 'mine', name: 'x', mode: 'dark' }).values, {})
  const extra = validateStyle({ ...rawStyle({ 'p.before': 0 }), extra: 'drop me', active: 'x' })
  assert.deepEqual(Object.keys(extra).sort(), ['id', 'mode', 'name', 'values', 'version'])
  assert.deepEqual(extra.values, { 'p.before': 0 })
})

test('validateStyle keeps valid overrides of every type and normalizes them', () => {
  const input = {
    'base.size': 22, 'base.lineHeight': 1.9, 'base.responsive': false, 'base.fullWidth': false,
    'base.width': 50, 'base.fonts': false, 'base.preview': false, 'base.a2ui': false,
    'p.size': 1.1, 'p.px': 18.5, 'p.lineHeight': 1.9, 'p.weight': '700', 'p.indent': 2,
    'p.before': 0, 'p.after': 2.4, 'p.align': 'justify', 'p.color': '#AABBCC',
    'p.zhFont': ' 霞鹜文楷 ', 'p.latinFont': 'Source Han Serif CN VF',
    'quote.borderColor': '#1A4D8F', 'quote.color': '#abc',
    'h1.lineHeight': 1.234, 'h1.weight': '300', 'h2.size': 2.5, 'h3.size': 2.06, 'h6.after': 0,
    'table.zhFont': 'Source Han Serif SC', 'table.latinFont': 'Georgia', 'table.size': 1.04,
    'table.before': 0, 'table.after': 1.2, 'table.stripe': false,
    'th.zhFont': 'KaiTi', 'th.latinFont': 'Georgia', 'th.size': 1.2, 'th.px': 19, 'th.lineHeight': 1.4,
    'th.weight': '800', 'th.paddingX': 8, 'th.paddingY': 4, 'th.color': '#222', 'th.background': '#FFFFFF',
    'td.zhFont': 'Noto Serif SC', 'td.size': 0.8, 'td.lineHeight': 1.7, 'td.weight': '600',
    'td.paddingX': 16, 'td.paddingY': 10, 'td.color': '#123',
    'tableCode.size': 0.8, 'inlineCode.background': '#11223344', 'inlineCode.size': 0.92,
    'codeBlock.size': 0.8, 'codeBlock.padding': 24, 'codeBlock.color': '#000', 'codeBlock.background': '#111111',
    'inlineMath.zhFont': 'KaiTi', 'blockMath.size': 1.2, 'blockMath.align': 'start', 'blockMath.before': 0.5,
    'hr.style': 'dashed', 'hr.thickness': 3, 'hr.color': '#f00', 'hr.before': 0,
    'link.underline': true, 'link.color': '#1565C0', 'strong.color': '#222', 'em.latinFont': 'Georgia',
    'image.maxWidth': 80, 'image.gap': 0, 'image.radius': 8, 'image.before': 1.5, 'image.after': 0,
    'user.size': 1, 'user.px': 17, 'thinking.color': '#333', 'thinking.lineHeight': 1.6,
    'a2ui.accent': '#E5594D', 'a2ui.titleFont': '思源黑体', 'a2ui.lineHeight': 1.7,
  }
  const values = cleaned(input)
  assert.deepEqual(values, {
    'base.size': 22, 'base.lineHeight': 1.9, 'base.responsive': false, 'base.fullWidth': false,
    'base.width': 50, 'base.fonts': false, 'base.preview': false, 'base.a2ui': false,
    'p.size': 1.1, 'p.px': 18.5, 'p.lineHeight': 1.9, 'p.weight': '700', 'p.indent': 2,
    'p.before': 0, 'p.after': 2.4, 'p.align': 'justify', 'p.color': '#aabbcc',
    'p.zhFont': '霞鹜文楷', 'p.latinFont': 'Source Han Serif CN VF',
    'quote.color': '#abc', 'quote.borderColor': '#1a4d8f',
    'h1.lineHeight': 1.235, 'h1.weight': '300', 'h2.size': 2.5, 'h3.size': 2.06,
    'table.zhFont': 'Source Han Serif SC', 'table.latinFont': 'Georgia', 'table.size': 1.04,
    'table.before': 0, 'table.after': 1.2, 'table.stripe': false,
    'th.zhFont': 'KaiTi', 'th.latinFont': 'Georgia', 'th.size': 1.2, 'th.px': 19, 'th.lineHeight': 1.4,
    'th.weight': '800', 'th.paddingX': 8, 'th.paddingY': 4, 'th.color': '#222', 'th.background': '#ffffff',
    'td.zhFont': 'Noto Serif SC', 'td.size': 0.8, 'td.lineHeight': 1.7, 'td.weight': '600',
    'td.paddingX': 16, 'td.paddingY': 10, 'td.color': '#123',
    'tableCode.size': 0.8, 'inlineCode.size': 0.92, 'inlineCode.background': '#11223344',
    'codeBlock.size': 0.8, 'codeBlock.padding': 24, 'codeBlock.color': '#000', 'codeBlock.background': '#111111',
    'inlineMath.zhFont': 'KaiTi', 'blockMath.size': 1.2, 'blockMath.align': 'start', 'blockMath.before': 0.5,
    'hr.thickness': 3, 'hr.style': 'dashed', 'hr.color': '#f00', 'hr.before': 0,
    'link.color': '#1565c0', 'link.underline': true, 'strong.color': '#222', 'em.latinFont': 'Georgia',
    'image.maxWidth': 80, 'image.radius': 8, 'image.gap': 0, 'image.before': 1.5, 'image.after': 0,
    'user.size': 1, 'user.px': 17, 'thinking.lineHeight': 1.6, 'thinking.color': '#333',
    'a2ui.lineHeight': 1.7, 'a2ui.accent': '#e5594d', 'a2ui.titleFont': '思源黑体',
  })
  // 'h6.after': 0 equals its default and is therefore not stored as an override.
  // Canonical key order follows the blocks declaration, not the input object.
  const ordered = validateStyle(rawStyle({
    'a2ui.accent': '#e5594d', 'base.size': 22, 'p.before': 0, 'h1.size': 2.2, 'link.underline': true,
  }))
  assert.deepEqual(Object.keys(ordered.values), ['base.size', 'p.before', 'h1.size', 'link.underline', 'a2ui.accent'])
})

test('validateStyle drops unknown paths, invalid values and values equal to defaults', () => {
  const dropped = cleaned({
    'base.size': 18, 'base.fullWidth': true, 'base.fonts': 'no', 'base.responsive': 1, 'base.width': '50',
    'p.size': 1, 'p.px': 0, 'p.lineHeight': null, 'p.before': '1em', 'p.color': 'red',
    'p.zhFont': 'Arial; color:red', 'p.latinFont': 'Arial, sans-serif', 'p.align': 'center',
    'p.color2': '#fff', 'quote': '#fff', 'nope.size': 3,
    'h1.size': NaN, 'h2.size': Infinity, 'h3.size': undefined, 'h4.size': true,
    'codeBlock.background': 'url(https://example.test/x)', 'inlineCode.color': 'expression(1)',
    'link.underline': 'false', 'hr.style': 'double', 'table.stripe': 0,
    'hr.thickness': 2.4, 'p.px.extra': 3,
    // New fields: values equal to their new defaults, wrong types/options or unknown paths.
    'link.underline': false, 'image.radius': 12, 'image.before': 0.8, 'image.after': 0.8,
    'table.before': 0.8, 'table.after': 0.8, 'table.weight': '700', 'table.padding': 8,
    'p.weight': 'auto', 'p.weight.bad': '700', 'p.indent': -2, 'p.indent': 0,
    'blockMath.align': 'center', 'codeBlock.padding': '16px', 'th.paddingZ': 5,
    'th.zhFont': '', 'th.zhFont.bad': 'Arial', 'td.latinFont': '', 'image.radius.extra': 0,
  })
  assert.deepEqual(dropped, {})
  // Invalid select options / types are dropped one by one.
  assert.deepEqual(cleaned({
    'p.weight': '450', 'h1.weight': 700, 'h2.weight': 'bold', 'th.weight': 'auto', 'td.weight': null,
    'p.indent': '2em', 'blockMath.align': 'justify', 'blockMath.align': 'left', 'blockMath.align': '',
    'codeBlock.padding': 16, 'codeBlock.padding': NaN, 'codeBlock.padding': '24', 'image.before': '1em',
  }), {})
  // th/td font values are validated like other fonts; invalid or empty ones never override table fonts.
  assert.deepEqual(cleaned({
    'table.zhFont': '思源宋体', 'th.zhFont': 'Bad;Font', 'th.latinFont': 'Bad,Stack', 'td.zhFont': '', 'td.latinFont': '   ',
  }), { 'table.zhFont': '思源宋体' })
  // JSON.parse really creates an own "__proto__" key; nothing may leak into objects.
  const polluted = JSON.parse('{"version":2,"id":"mine","name":"x","mode":"light","values":{"__proto__":{"polluted":true},"constructor.size":1,"p.size":1.2}}')
  const result = validateStyle(polluted)
  assert.deepEqual(result.values, { 'p.size': 1.2 })
  assert.equal({}.polluted, undefined)
  assert.equal(Object.getPrototypeOf(result.values), Object.prototype)
  // Frozen input is never mutated.
  const frozen = Object.freeze({ ...rawStyle(Object.freeze({ 'p.before': 0 })), values: Object.freeze({ 'p.before': 0, 'p.color': '#ABC' }) })
  assert.deepEqual(validateStyle(frozen).values, { 'p.before': 0, 'p.color': '#abc' })
})

test('number fields clamp and snap to their step grid', () => {
  assert.equal(snap('base.size', 17.41), 17.5)
  assert.equal(snap('base.size', 17.24), 17)
  assert.equal(snap('base.size', 30), 26)
  assert.equal(snap('base.size', 10), 14)
  assert.equal(snap('base.lineHeight', 1), 1.35)
  assert.equal(snap('base.lineHeight', 5), 2.2)
  assert.equal(snap('base.lineHeight', 1.681), undefined)
  assert.equal(snap('base.lineHeight', 1.686), 1.69)
  assert.equal(snap('base.width', -20), 32)
  assert.equal(snap('base.width', 42.7), undefined)
  assert.equal(snap('base.width', 41.7), 42)
  assert.equal(snap('base.width', 100), 68)
  assert.equal(snap('h2.lineHeight', 1.234), 1.235)
  assert.equal(snap('h1.size', 2.056), 2.06)
  assert.equal(snap('h1.size', 9), 4)
  assert.equal(snap('h1.size', 0.01), 0.5)
  assert.equal(snap('table.size', 9), 2)
  assert.equal(snap('table.size', 0.1), 0.5)
  assert.equal(snap('codeBlock.size', 1.234), 1.23)
  assert.equal(snap('inlineCode.size', 0.1), 0.4)
  assert.equal(snap('p.before', -3), 0)
  assert.ok(Object.is(snap('p.before', -3), 0))
  assert.equal(snap('p.after', 99), 4)
  assert.equal(snap('p.after', 0.83), 0.85)
  assert.equal(snap('image.maxWidth', 5), 20)
  assert.equal(snap('image.maxWidth', 80), 80)
  assert.equal(snap('image.radius', 99), 32)
  assert.equal(snap('image.gap', 99), 3)
  assert.equal(snap('hr.thickness', 0), 1)
  assert.equal(snap('hr.thickness', 2.6), 3)
  assert.equal(snap('hr.thickness', 2), undefined)
  assert.equal(snap('p.px', -5), undefined)
  assert.equal(snap('p.px', 0.2), undefined)
  assert.equal(snap('p.px', 0.3), 0.5)
  assert.equal(snap('p.px', 500), 120)
  assert.equal(snap('inlineCode.size', 0.9), undefined)
  assert.equal(snap('p.size', 1), undefined)
})

test('new block controls clamp and snap to their own grids', () => {
  // p.indent: 0-8 em, step .1; default 0 is preserved and therefore not stored.
  assert.equal(snap('p.indent', 2.04), 2)
  assert.equal(snap('p.indent', 2.06), 2.1)
  assert.equal(snap('p.indent', -1), undefined)
  assert.equal(snap('p.indent', 99), 8)
  // table/image before-after: 0-4 em, step .05; 0 is a real override for nonzero defaults.
  assert.equal(snap('table.before', 1.23), 1.25)
  assert.equal(snap('table.after', -1), 0)
  assert.equal(snap('table.before', 0.8), undefined)
  assert.equal(snap('table.after', 0.8), undefined)
  assert.equal(snap('image.before', -0.5), 0)
  assert.equal(snap('image.after', 9), 4)
  assert.equal(snap('image.before', 0.8), undefined)
  // image.radius default 12px (host radius); explicit 0 gives square corners.
  assert.equal(snap('image.radius', -3), 0)
  assert.equal(snap('image.radius', 12), undefined)
  assert.equal(snap('image.radius', 12.4), undefined)
  assert.equal(snap('image.radius', 12.6), 13)
  assert.equal(snap('image.radius', 99), 32)
  // codeBlock.padding: 0-64 px, step 1; default 16.
  assert.equal(snap('codeBlock.padding', 24.4), 24)
  assert.equal(snap('codeBlock.padding', 24.6), 25)
  assert.equal(snap('codeBlock.padding', -3), 0)
  assert.equal(snap('codeBlock.padding', 16), undefined)
  assert.equal(snap('codeBlock.padding', 100), 64)
  // th/td inherited numbers: default null, so any cleaned number is an explicit override.
  assert.equal(snap('th.size', 9), 2.5)
  assert.equal(snap('th.size', 0.1), 0.5)
  assert.equal(snap('td.size', 1.234), 1.23)
  assert.equal(snap('th.px', -5), 0)
  assert.ok(Object.is(snap('th.px', -5), 0))
  assert.equal(snap('th.px', 0.3), 0.5)
  assert.equal(snap('td.px', 500), 120)
  assert.equal(snap('th.lineHeight', 1.234), 1.235)
  assert.equal(snap('td.lineHeight', 0.2), 1)
  // th/td cell padding: px, step 1, defaults 13/6.
  assert.equal(snap('th.paddingX', 13.4), undefined)
  assert.equal(snap('th.paddingX', 13.6), 14)
  assert.equal(snap('th.paddingX', -2), 0)
  assert.equal(snap('th.paddingX', 999), 48)
  assert.equal(snap('td.paddingX', 13), undefined)
  assert.equal(snap('td.paddingY', 6), undefined)
  assert.equal(snap('td.paddingY', 6.6), 7)
  assert.equal(snap('td.paddingY', -1), 0)
  assert.equal(snap('td.paddingY', 100), 48)
})

test('font values are single safe local family names; colors are hex or auto', () => {
  const fonts = cleaned({
    'p.zhFont': '  霞鹜文楷   文楷 ', 'p.latinFont': '  LXGW   WenKai  ',
    'h1.zhFont': "O'Reilly Sans", 'h1.latinFont': 'Source Han Serif CN VF',
    'h2.zhFont': '思源黑体 (CN)', 'h2.latinFont': 'Font_+1.2@x&y',
    'h3.zhFont': 'x'.repeat(128), 'h4.zhFont': 'a'.repeat(129), 'h5.zhFont': 'Arial;color:red',
    'h5.latinFont': 'Arial"Bold', 'h6.zhFont': '-Arial', 'h6.latinFont': 'Arial\\Bold',
    'quote.zhFont': '字体{}', 'th.zhFont': '123Font', 'td.zhFont': '微软雅黑',
    'table.zhFont': '思源宋体', 'table.latinFont': 'Georgia',
    'inlineCode.font': 'JetBrains Mono', 'codeBlock.font': 'Maple Mono NL NFMono CN',
    'p.color': '#ABC', 'quote.color': '#aBcDeF', 'quote.borderColor': '#11223344',
    'hr.color': ' #f00 ', 'link.color': '#12345', 'strong.color': 'rgb(0,0,0)', 'em.color': 'red',
    'inlineCode.background': 'expression(1)', 'codeBlock.background': '#gggggg',
    'th.background': '#FFFFFF', 'td.color': '#1234567', 'p.after': '',
  })
  assert.deepEqual(fonts, {
    'p.latinFont': 'LXGW WenKai', 'p.zhFont': '霞鹜文楷 文楷', 'p.color': '#abc',
    'quote.borderColor': '#11223344', 'quote.color': '#abcdef',
    'h1.latinFont': 'Source Han Serif CN VF', 'h1.zhFont': "O'Reilly Sans",
    'h2.latinFont': 'Font_+1.2@x&y', 'h2.zhFont': '思源黑体 (CN)',
    'h3.zhFont': 'x'.repeat(128),
    'table.zhFont': '思源宋体', 'table.latinFont': 'Georgia',
    'th.background': '#ffffff', 'th.zhFont': '123Font', 'td.zhFont': '微软雅黑',
    'inlineCode.font': 'JetBrains Mono', 'codeBlock.font': 'Maple Mono NL NFMono CN',
    'hr.color': '#f00',
  })
  // Empty string is the documented "auto / follow theme" value; storing it is a no-op.
  assert.equal(cleaned({ 'p.color': '', 'p.zhFont': '', 'link.color': '   ' })['p.color'], undefined)
  // '' on inherited th/td fonts means "follow table", never an empty override.
  assert.deepEqual(cleaned({ 'table.zhFont': '', 'th.zhFont': '', 'td.latinFont': '  ' }), {})
})

test('effectiveValue resolves overrides, inheritance, zero and auto without falsy bugs', () => {
  const base = defaultStyle('light')
  assert.equal(effectiveValue(base, 'base.size'), 18)
  assert.equal(effectiveValue(base, 'base.lineHeight'), 1.68)
  assert.equal(effectiveValue(base, 'base.responsive'), true)
  assert.equal(effectiveValue(base, 'base.fullWidth'), true)
  assert.equal(effectiveValue(base, 'base.width'), 43)
  assert.equal(effectiveValue(base, 'base.fonts'), true)
  assert.equal(effectiveValue(base, 'base.preview'), true)
  assert.equal(effectiveValue(base, 'base.a2ui'), true)
  assert.equal(effectiveValue(base, 'p.size'), 1)
  assert.equal(effectiveValue(base, 'p.px'), 0)
  assert.equal(effectiveValue(base, 'p.lineHeight'), 1.68)
  assert.equal(effectiveValue(base, 'p.before'), 0.8)
  assert.equal(effectiveValue(base, 'p.align'), 'start')
  assert.equal(effectiveValue(base, 'p.color'), '')
  assert.equal(effectiveValue(base, 'p.zhFont'), '')
  assert.equal(effectiveValue(base, 'h1.size'), 2.05)
  assert.equal(effectiveValue(base, 'h1.lineHeight'), 1.2)
  assert.equal(effectiveValue(base, 'h2.lineHeight'), 1.225)
  assert.equal(effectiveValue(base, 'h3.lineHeight'), 1.43)
  assert.equal(effectiveValue(base, 'h6.after'), 0)
  assert.equal(effectiveValue(base, 'table.size'), 0.92)
  assert.equal(effectiveValue(base, 'table.lineHeight'), 1.55)
  assert.equal(effectiveValue(base, 'table.stripe'), true)
  assert.equal(effectiveValue(base, 'inlineCode.size'), 0.9)
  assert.equal(effectiveValue(base, 'tableCode.size'), 0.96)
  assert.equal(effectiveValue(base, 'codeBlock.size'), 0.85)
  assert.equal(effectiveValue(base, 'codeBlock.before'), 0.75)
  assert.equal(effectiveValue(base, 'codeBlock.padding'), 16)
  assert.equal(effectiveValue(base, 'link.underline'), false)
  assert.equal(effectiveValue(base, 'image.maxWidth'), 100)
  assert.equal(effectiveValue(base, 'image.gap'), 0.4)
  assert.equal(effectiveValue(base, 'image.radius'), 12)
  assert.equal(effectiveValue(base, 'image.before'), 0.8)
  assert.equal(effectiveValue(base, 'image.after'), 0.8)
  assert.equal(effectiveValue(base, 'user.size'), 0.92)
  assert.equal(effectiveValue(base, 'thinking.size'), 0.85)
  assert.equal(effectiveValue(base, 'hr.thickness'), 2)
  assert.equal(effectiveValue(base, 'hr.style'), 'solid')
  assert.equal(effectiveValue(base, 'a2ui.lineHeight'), 1.55)
  assert.equal(effectiveValue(base, 'table.before'), 0.8)
  assert.equal(effectiveValue(base, 'table.after'), 0.8)
  assert.equal(effectiveValue(base, 'table.zhFont'), '')
  assert.equal(effectiveValue(base, 'table.latinFont'), '')
  assert.equal(effectiveValue(base, 'p.weight'), 'auto')
  assert.equal(effectiveValue(base, 'p.indent'), 0)
  assert.equal(effectiveValue(base, 'h1.weight'), 'auto')
  assert.equal(effectiveValue(base, 'blockMath.align'), 'center')

  // Prose line heights follow base.lineHeight; explicit block values win; other blocks stay put.
  const larger = validateStyle(rawStyle({ 'base.lineHeight': 1.9 }))
  for (const path of ['p.lineHeight', 'quote.lineHeight', 'list.lineHeight', 'li.lineHeight']) {
    assert.equal(effectiveValue(larger, path), 1.9, path)
  }
  for (const [path, expected] of [['h1.lineHeight', 1.2], ['h2.lineHeight', 1.225], ['table.lineHeight', 1.55], ['user.lineHeight', 1.55], ['codeBlock.lineHeight', 1.5]]) {
    assert.equal(effectiveValue(larger, path), expected, path)
  }
  const mixed = validateStyle(rawStyle({ 'base.lineHeight': 1.9, 'p.lineHeight': 1.6, 'h1.lineHeight': 1.3, 'p.size': 1.2 }))
  assert.equal(effectiveValue(mixed, 'p.lineHeight'), 1.6)
  assert.equal(effectiveValue(mixed, 'quote.lineHeight'), 1.9)
  assert.equal(effectiveValue(mixed, 'h1.lineHeight'), 1.3)
  assert.equal(effectiveValue(mixed, 'p.size'), 1.2)
  // An override equal to the inherited number is still a real, stored override (default is null).
  const pinned = validateStyle(rawStyle({ 'p.lineHeight': 1.68 }))
  assert.deepEqual(pinned.values, { 'p.lineHeight': 1.68 })
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'base.lineHeight': 2, 'p.lineHeight': 1.68 })), 'p.lineHeight'), 1.68)

  // Zero is a value: explicit zero margins survive, absent ones inherit 0.8em.
  const zero = validateStyle(rawStyle({ 'p.before': 0, 'p.after': 0, 'image.gap': 0, 'h6.after': 0, 'p.px': 0, 'li.before': 0 }))
  assert.ok(has(zero.values, 'p.before'))
  assert.ok(has(zero.values, 'p.after'))
  assert.ok(has(zero.values, 'image.gap'))
  assert.ok(!has(zero.values, 'li.before'))
  assert.ok(!has(zero.values, 'h6.after'))
  assert.ok(!has(zero.values, 'p.px'))
  assert.equal(effectiveValue(zero, 'p.before'), 0)
  assert.equal(effectiveValue(zero, 'p.after'), 0)
  assert.equal(effectiveValue(zero, 'image.gap'), 0)
  assert.equal(effectiveValue(zero, 'p.lineHeight'), 1.68)
  assert.equal(effectiveValue(zero, 'quote.lineHeight'), 1.68)
  assert.equal(effectiveValue(zero, 'li.before'), 0)

  // effectiveValue cleans untrusted overrides and never throws on bad stored values.
  assert.equal(effectiveValue({ values: { 'p.before': 'x' } }, 'p.before'), 0.8)
  assert.equal(effectiveValue({ values: { 'p.before': -2 } }, 'p.before'), 0)
  assert.equal(effectiveValue({ values: { 'p.before': 0 } }, 'p.before'), 0)
  assert.equal(effectiveValue({ values: { 'p.size': 99 } }, 'p.size'), 2.5)
  assert.equal(effectiveValue({ values: { 'p.align': 'evil' } }, 'p.align'), 'start')
  assert.equal(effectiveValue({ values: { 'p.align': 'justify' } }, 'p.align'), 'justify')
  assert.equal(effectiveValue({ values: { 'p.color': '#AABBCC' } }, 'p.color'), '#aabbcc')
  assert.equal(effectiveValue({ values: { 'p.color': 'red' } }, 'p.color'), '')
  assert.equal(effectiveValue({ values: { 'p.lineHeight': 1.6 } }, 'p.lineHeight'), 1.6)
  assert.equal(effectiveValue({ values: { 'base.lineHeight': 1.9 } }, 'quote.lineHeight'), 1.9)
  assert.equal(effectiveValue({ values: { 'base.lineHeight': 0.5 } }, 'quote.lineHeight'), 1.35)
  assert.equal(effectiveValue({ values: { 'base.lineHeight': 'x' } }, 'quote.lineHeight'), 1.68)
  assert.equal(effectiveValue({ values: { 'p.px': 0 } }, 'p.px'), 0)
  assert.equal(effectiveValue(undefined, 'p.before'), 0.8)
  assert.equal(effectiveValue(base, 'link.underline'), false)
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'link.underline': true })), 'link.underline'), true)
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'link.underline': false })), 'link.underline'), false)
  assert.equal(effectiveValue({ values: { 'link.underline': true } }, 'link.underline'), true)
  for (const path of ['p.nope', 'nope.size', 'p', '', 'p.before.extra', 'constructor.size', '__proto__.x']) {
    assert.throws(() => effectiveValue(base, path), /unknown field path/, path)
  }
})

test('new block fields resolve table inheritance, weights, alignment and spacing without stacking', () => {
  const base = defaultStyle('light')
  for (const path of ['th.size', 'td.size']) assert.equal(effectiveValue(base, path), 0.92, path)
  for (const path of ['th.px', 'td.px']) assert.equal(effectiveValue(base, path), 0, path)
  for (const path of ['th.lineHeight', 'td.lineHeight']) assert.equal(effectiveValue(base, path), 1.55, path)
  for (const path of ['th.zhFont', 'td.zhFont', 'th.latinFont', 'td.latinFont']) assert.equal(effectiveValue(base, path), '', path)
  for (const path of ['th.paddingX', 'td.paddingX']) assert.equal(effectiveValue(base, path), 13, path)
  for (const path of ['th.paddingY', 'td.paddingY']) assert.equal(effectiveValue(base, path), 6, path)
  for (const path of ['p.weight', 'h1.weight', 'h2.weight', 'h3.weight', 'h4.weight', 'h5.weight', 'h6.weight', 'th.weight', 'td.weight']) {
    assert.equal(effectiveValue(base, path), 'auto', path)
  }
  assert.equal(effectiveValue(base, 'th.color'), '')
  assert.equal(effectiveValue(base, 'th.background'), '')
  assert.equal(effectiveValue(base, 'td.color'), '')

  // table.* drives th/td defaults through effectiveValue; the inherited value is final, never multiplied.
  const tableOnly = validateStyle(rawStyle({
    'table.size': 1.1, 'table.px': 15, 'table.lineHeight': 1.8,
    'table.zhFont': 'Source Han Serif SC', 'table.latinFont': 'Georgia',
    'table.before': 1.2, 'table.after': 0,
  }))
  for (const cell of ['th', 'td']) {
    assert.equal(effectiveValue(tableOnly, `${cell}.size`), 1.1)
    assert.equal(effectiveValue(tableOnly, `${cell}.px`), 15)
    assert.equal(effectiveValue(tableOnly, `${cell}.lineHeight`), 1.8)
    assert.equal(effectiveValue(tableOnly, `${cell}.zhFont`), 'Source Han Serif SC')
    assert.equal(effectiveValue(tableOnly, `${cell}.latinFont`), 'Georgia')
  }
  assert.equal(effectiveValue(tableOnly, 'table.size'), 1.1)
  assert.equal(effectiveValue(tableOnly, 'table.before'), 1.2)
  assert.equal(effectiveValue(tableOnly, 'table.after'), 0)
  assert.ok(has(tableOnly.values, 'table.after'))

  // th and td override independently; overriding one cell never changes table or the sibling cell.
  const mixed = validateStyle(rawStyle({
    'table.size': 1.1, 'table.px': 15, 'table.lineHeight': 1.8,
    'table.zhFont': 'TableFont', 'table.latinFont': 'LatinTable',
    'th.size': 1.3, 'th.px': 20, 'th.lineHeight': 1.4, 'th.zhFont': 'HeaderFont', 'th.weight': '800',
    'td.size': 0.85, 'td.lineHeight': 1.7, 'td.weight': '600',
  }))
  assert.equal(effectiveValue(mixed, 'th.size'), 1.3)
  assert.equal(effectiveValue(mixed, 'th.px'), 20)
  assert.equal(effectiveValue(mixed, 'th.lineHeight'), 1.4)
  assert.equal(effectiveValue(mixed, 'th.zhFont'), 'HeaderFont')
  assert.equal(effectiveValue(mixed, 'th.latinFont'), 'LatinTable')
  assert.equal(effectiveValue(mixed, 'td.size'), 0.85)
  assert.equal(effectiveValue(mixed, 'td.px'), 15)
  assert.equal(effectiveValue(mixed, 'td.lineHeight'), 1.7)
  assert.equal(effectiveValue(mixed, 'td.zhFont'), 'TableFont')
  assert.equal(effectiveValue(mixed, 'td.latinFont'), 'LatinTable')
  assert.equal(effectiveValue(mixed, 'table.size'), 1.1)
  assert.equal(effectiveValue(mixed, 'table.px'), 15)
  assert.equal(effectiveValue(mixed, 'table.zhFont'), 'TableFont')
  // An explicit zero pins the multiplier/auto path even while table.px is nonzero.
  const pinnedZero = validateStyle(rawStyle({ 'table.px': 15, 'td.px': 0, 'td.size': 1 }))
  assert.ok(has(pinnedZero.values, 'td.px'))
  assert.equal(effectiveValue(pinnedZero, 'td.px'), 0)
  assert.equal(effectiveValue(pinnedZero, 'th.px'), 15)
  assert.equal(effectiveValue(pinnedZero, 'td.size'), 1)
  // '' in an inherited font override falls back to table (or the role default when table is '').
  const emptyFont = validateStyle(rawStyle({ 'table.zhFont': 'TableFont', 'th.zhFont': '', 'td.latinFont': '' }))
  assert.ok(!has(emptyFont.values, 'th.zhFont'))
  assert.equal(effectiveValue(emptyFont, 'th.zhFont'), 'TableFont')
  assert.equal(effectiveValue(emptyFont, 'td.zhFont'), 'TableFont')
  assert.equal(effectiveValue({ values: { 'table.zhFont': 'TableFont', 'th.zhFont': '' } }, 'th.zhFont'), 'TableFont')
  assert.equal(effectiveValue({ values: { 'th.size': 'big' } }, 'th.size'), 0.92)
  assert.equal(effectiveValue({ values: { 'th.size': -99 } }, 'th.size'), 0.5)
  assert.equal(effectiveValue({ values: { 'td.px': -99 } }, 'td.px'), 0)
  assert.equal(effectiveValue({ values: { 'table.size': 9, 'th.size': 'x' } }, 'th.size'), 2)

  // Weights are string selects; 'auto' means the original per-role weight and is never stored.
  assert.deepEqual(cleaned({ 'p.weight': 'auto', 'h1.weight': 'auto', 'th.weight': 'auto', 'td.weight': 'auto' }), {})
  const weighted = validateStyle(rawStyle({
    'p.weight': '500', 'h1.weight': '300', 'h2.weight': '700', 'h3.weight': '100',
    'h4.weight': '900', 'h5.weight': '800', 'h6.weight': '600', 'th.weight': '400', 'td.weight': '200',
  }))
  assert.deepEqual(weighted.values, {
    'p.weight': '500', 'h1.weight': '300', 'h2.weight': '700', 'h3.weight': '100',
    'h4.weight': '900', 'h5.weight': '800', 'h6.weight': '600', 'th.weight': '400', 'td.weight': '200',
  })
  for (const [path, value] of Object.entries(weighted.values)) assert.equal(effectiveValue(weighted, path), value, path)
  for (const value of ['100', '200', '300', '400', '500', '600', '700', '800', '900']) {
    const field = blocks.find(block => block.id === 'h1').fields.find(item => item.key === 'weight')
    assert.ok(field.options.some(option => option.value === value), value)
  }
  const weightField = blocks.find(block => block.id === 'p').fields.find(item => item.key === 'weight')
  assert.equal(weightField.type, 'select')
  assert.equal(weightField.default, 'auto')
  assert.ok(!weightField.options.some(option => option.value === '50'))

  // p.indent, blockMath.align, image before/after, codeBlock.padding.
  assert.equal(effectiveValue(base, 'blockMath.align'), 'center')
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'p.indent': 2 })), 'p.indent'), 2)
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'blockMath.align': 'start' })), 'blockMath.align'), 'start')
  assert.equal(effectiveValue(validateStyle(rawStyle({ 'blockMath.align': 'end' })), 'blockMath.align'), 'end')
  assert.equal(effectiveValue({ values: { 'blockMath.align': 'justify' } }, 'blockMath.align'), 'center')
  const spaced = validateStyle(rawStyle({ 'image.before': 1.5, 'image.after': 0, 'codeBlock.padding': 0, 'table.before': 0 }))
  assert.equal(effectiveValue(spaced, 'image.before'), 1.5)
  assert.equal(effectiveValue(spaced, 'image.after'), 0)
  assert.equal(effectiveValue(spaced, 'codeBlock.padding'), 0)
  assert.equal(effectiveValue(spaced, 'table.before'), 0)
  assert.ok(has(spaced.values, 'image.after'))
  assert.ok(has(spaced.values, 'codeBlock.padding'))
  assert.equal(effectiveValue({ values: { 'th.weight': '450' } }, 'th.weight'), 'auto')
})

test('validateSettings returns a fresh, normalized settings object', () => {
  assert.deepEqual(validateSettings(defaultSettings()), defaultSettings())
  assert.deepEqual(validateSettings({ version: 2 }), defaultSettings())
  assert.deepEqual(validateSettings({ version: 2, active: { light: 'mine' } }), {
    version: 2, active: { light: 'mine', dark: 'default' }, pins: [], panel: false, showSwitcher: true,
  })
  const input = {
    version: 2, active: { light: 'mine', dark: 'other-2' }, pins: ['p.before', 'base.size', 'p.before', 'nope.x', 5, null, 'p.color', '__proto__', 'base.fullWidth'],
    panel: true, showSwitcher: false, extra: 'drop me',
  }
  const result = validateSettings(input)
  assert.deepEqual(result, {
    version: 2, active: { light: 'mine', dark: 'other-2' },
    pins: ['p.before', 'base.size', 'p.color', 'base.fullWidth'], panel: true, showSwitcher: false,
  })
  assert.deepEqual(Object.keys(result), ['version', 'active', 'pins', 'panel', 'showSwitcher'])
  assert.notEqual(result, input)
  assert.notEqual(result.active, input.active)
  assert.notEqual(result.pins, input.pins)
  result.pins.push('x.y')
  result.active.light = 'changed'
  assert.deepEqual(defaultSettings().pins, [])
  assert.equal(validateSettings({ version: 2, pins: [] }).pins.length, 0)
})

test('validateSettings throws on structural errors', () => {
  for (const bad of [null, undefined, 1, 'settings', [], true]) assert.throws(() => validateSettings(bad), /settings/)
  assert.throws(() => validateSettings({ version: 1 }), /version/)
  assert.throws(() => validateSettings({ version: '2' }), /version/)
  for (const active of [null, [], 'default', 5, true]) assert.throws(() => validateSettings({ version: 2, active }), /active/)
  for (const active of [{ light: 'Bad' }, { light: '' }, { dark: '1abc' }, { dark: 'a_b' }, { light: 'x'.repeat(65) }, { light: 5 }, { dark: null }, { light: 'default-x-undefined?' }]) {
    assert.throws(() => validateSettings({ version: 2, active }), /active\./, JSON.stringify(active))
  }
  assert.throws(() => validateSettings({ version: 2, pins: 'p.before' }), /pins/)
  assert.throws(() => validateSettings({ version: 2, pins: {} }), /pins/)
  assert.throws(() => validateSettings({ version: 2, pins: null }), /pins/)
  for (const panel of ['true', 1, null, []]) assert.throws(() => validateSettings({ version: 2, panel }), /panel/)
  for (const showSwitcher of ['false', 0, null, []]) assert.throws(() => validateSettings({ version: 2, showSwitcher }), /showSwitcher/)
  assert.deepEqual(validateSettings({ version: 2, pins: ['unknown.path', 5] }).pins, [])
  // Only 'light' and 'dark' are read from active; unknown mode keys are ignored.
  assert.deepEqual(validateSettings({ version: 2, active: { light: 'mine', sepia: 'Bad' } }).active, { light: 'mine', dark: 'default' })
})

test('migrateV1 maps legacy preferences to a storable user style without touching the source', () => {
  for (const empty of [null, undefined, '', '   ', 'not json', '[]', '"text"', '42', [], {}, { foo: 1 }, { version: 2, id: 'mine', name: 'x', mode: 'light', values: {} }]) {
    assert.equal(migrateV1(empty, 'light'), null, JSON.stringify(empty))
  }
  assert.throws(() => migrateV1({ size: 18 }, 'sepia'), /mode/)
  assert.throws(() => migrateV1(null), /mode/)

  // One v1 key present: missing v1 keys fall back to v1 defaults. v1's fullWidth
  // default was false, which is an override against v2's fullWidth=true default.
  const legacyDefaults = migrateV1({ size: 18 }, 'dark')
  assert.deepEqual(legacyDefaults, {
    version: 2, id: 'legacy-v1', name: '第一版设置', mode: 'dark', values: { 'base.fullWidth': false },
  })
  assert.deepEqual(migrateV1(' {"size":18} ', 'dark'), legacyDefaults)
  assert.equal(migrateV1({ size: 18 }, 'light').mode, 'light')

  const raw = {
    size: 16.5, responsive: false, lineHeight: 1.8, width: 52,
    fullWidth: false, fonts: false, a2ui: false, preview: false,
  }
  const snapshot = JSON.stringify(raw)
  const migrated = migrateV1(JSON.stringify(raw), 'dark')
  assert.deepEqual(migrated, {
    version: 2, id: 'legacy-v1', name: '第一版设置', mode: 'dark',
    values: {
      'base.size': 16.5, 'base.lineHeight': 1.8, 'base.responsive': false, 'base.fullWidth': false,
      'base.width': 52, 'base.fonts': false, 'base.preview': false, 'base.a2ui': false,
    },
  })
  assert.equal(JSON.stringify(raw), snapshot)
  assert.deepEqual(migrateV1(raw, 'dark'), migrated)
  assert.notEqual(migrateV1(raw, 'dark').values, migrateV1(raw, 'dark').values || {})
  assert.deepEqual(validateStyle(migrated), migrated)
  assert.notEqual(migrated.id, 'default')
  assert.equal(effectiveValue(migrated, 'base.size'), 16.5)
  assert.equal(effectiveValue(migrated, 'base.fullWidth'), false)
  assert.equal(effectiveValue(migrated, 'base.width'), 52)
  assert.equal(effectiveValue(migrated, 'p.lineHeight'), 1.8)
  assert.equal(effectiveValue(migrated, 'h1.lineHeight'), 1.2)

  // A v1 user who had already enabled full width keeps v2's default and stores no override.
  assert.deepEqual(migrateV1({ size: 22, fullWidth: true }, 'light').values, { 'base.size': 22 })
  assert.deepEqual(migrateV1({ fullWidth: true, responsive: true }, 'light').values, {})

  // Clamping/snapping follows v1 normalize: size 14-26 step .5, lineHeight 1.35-2.2 step .01, width 32-68 step 1.
  const clamped = migrateV1({
    size: 28, responsive: 'no', lineHeight: 1, width: -20,
    fullWidth: false, fonts: 1, a2ui: null, preview: false,
  }, 'light')
  assert.deepEqual(clamped.values, {
    'base.size': 26, 'base.lineHeight': 1.35, 'base.fullWidth': false, 'base.width': 32, 'base.preview': false,
  })
  assert.deepEqual(migrateV1({ size: 17.41, lineHeight: 1.681, width: 42.7 }, 'light').values, {
    'base.size': 17.5, 'base.fullWidth': false,
  })
  assert.deepEqual(migrateV1({ size: 13, lineHeight: 1.686, width: 99 }, 'light').values, {
    'base.size': 14, 'base.lineHeight': 1.69, 'base.fullWidth': false, 'base.width': 68,
  })
  assert.deepEqual(migrateV1({ size: NaN, lineHeight: Infinity, width: '50' }, 'light').values, {
    'base.fullWidth': false,
  })
})
