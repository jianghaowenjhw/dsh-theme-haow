import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blocks, validateStyle, effectiveValue } from '../src/schema.js'
import {
  createEditor, haowEditorText, haowEditorBlockGroups, haowEditorFilterBlocks, haowEditorResolvePins,
  haowEditorScopedLabel, haowEditorParseNumber, haowEditorSnapNumber, haowEditorFormatValue, haowEditorFieldHint,
  haowEditorCleanFont, haowEditorCleanColor, haowEditorColorHex6, haowEditorColorFromPicker,
  haowEditorFontMatches, haowEditorFontFamilies, haowEditorFontInstalled, haowEditorFontAliasesFor,
  haowEditorFontCss, haowEditorFontErrorCode, haowEditorFontErrorText, haowEditorLoadFonts, haowEditorCommonFonts,
} from '../src/editor.js'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const blockOf = id => blocks.find(block => block.id === id)
const fieldOf = path => {
  const [id, key] = path.split('.')
  return blockOf(id).fields.find(field => field.key === key)
}
const styleWith = values => validateStyle({ version: 2, id: 'test-style', name: 'Test', mode: 'light', values })
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

/* ── copy, laziness and static hygiene ─────────────────────────────── */

test('zh and en copy cover the same keys and the factory stays lazy', () => {
  const zh = Object.keys(haowEditorText.zh).sort()
  const en = Object.keys(haowEditorText.en).sort()
  assert.deepEqual(zh, en)
  for (const language of ['zh', 'en']) {
    for (const key of zh) {
      const value = haowEditorText[language][key]
      assert.ok(typeof value === 'function' || (typeof value === 'string' && value.length > 0), `${language}.${key}`)
    }
    for (const key of ['changedBadge', 'paneSummary', 'actual', 'defaultIs', 'inheritFrom', 'inheritedDefault',
      'resetField', 'pinField', 'unpinField', 'numberRange', 'fontFailed', 'fontCount', 'fontLimitShown',
      'fontMissing', 'fontResetInherit']) {
      assert.ok(typeof haowEditorText[language][key]('x', 'y') === 'string')
    }
  }
  // Node has no window/document. Importing the module and building the two
  // component functions must not touch React or any browser global.
  assert.equal(typeof globalThis.window, 'undefined')
  const editor = createEditor({})
  assert.deepEqual(Object.keys(editor).sort(), ['BlockEditor', 'QuickFields'])
  assert.equal(typeof editor.BlockEditor, 'function')
  assert.equal(typeof editor.QuickFields, 'function')
})

test('the editor source has no network, HTML-injection or storage side doors', () => {
  const code = read('src/editor.js')
  const imports = [...code.matchAll(/^import\s+.+?\s+from\s+['"]([^'"]+)['"]/gm)].map(match => match[1])
  assert.deepEqual(imports, ['./schema.js'])
  assert.doesNotMatch(code, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|innerHTML|outerHTML|dangerouslySetInnerHTML)\b/)
  assert.doesNotMatch(code, /https?:\/\/|\beval\s*\(|new\s+Function\b|document\.write\b|@import\b|url\s*\(/)
  assert.match(code, /typeof window !== 'undefined' && typeof window\.queryLocalFonts === 'function'/)
  assert.doesNotMatch(code, /^(?:const|let|var)\s+\w+\s*=.*(?:window\.|document\.)/m, 'no browser access at module top level')
  assert.doesNotMatch(code, /export\s+default\b|export\s+\*\s+from|\bimport\s*\(/, 'only static named exports')
  assert.ok(code.includes('export { createEditor,'))
})

test('every haow class used by the editor is styled inside .haow-editor or .haow-quick', () => {
  const code = read('src/editor.js')
  const css = read('src/editor.css')
  const used = [...new Set(code.match(/haow-[a-z][a-z0-9-]*/g) || [])].sort()
  assert.ok(used.length > 60)
  for (const name of used) {
    assert.match(css, new RegExp(`\\.${name}(?![a-z0-9-])`), `missing CSS rule for .${name}`)
  }
  const cssClasses = [...new Set(css.match(/haow-[a-z][a-z0-9-]*/g) || [])]
  for (const name of cssClasses) {
    if (name.startsWith('haow-ui-')) continue // custom properties only
    assert.ok(used.includes(name), `unused CSS class .${name}`)
  }
  assert.doesNotMatch(css, /@import\b|url\s*\(|https?:\/\//, 'no external resources or CSS imports')
  assert.doesNotMatch(css, /^\s*(?:body|html|:root)\b/m, 'never restyle the host page itself')
  // Every style prelude sits inside one of the two component roots.
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const preludes = [...clean.matchAll(/(?:^|[}{])\s*([^{}@]+?)\s*\{/g)].map(match => match[1].trim()).filter(Boolean)
  assert.ok(preludes.length > 100)
  const scoped = prelude => prelude === '.haow-editor,\n.haow-quick'
    || /^(?:\.haow-editor|\.haow-quick)(?:$|[ ,.:[+]|$)/.test(prelude) && !/^\.haow-(?:editor|quick)-/.test(prelude)
    || prelude.startsWith(':is(.haow-editor, .haow-quick)')
  for (const prelude of preludes) {
    assert.ok(scoped(prelude), `unscoped selector: ${prelude}`)
  }
  assert.match(css, /\.haow-editor,\s*\n\.haow-quick\s*\{/)
  assert.match(css, /@container \(width < 640px\)/)
  assert.match(css, /@container \(width < 300px\)/)
  assert.match(css, /prefers-reduced-motion/)
  assert.match(css, /:focus-visible/)
})

test('markup exposes the expected accessible editing affordances', () => {
  const code = read('src/editor.js')
  for (const marker of ["role: 'combobox'", "role: 'listbox'", "role: 'option'", "role: 'dialog'", "role: 'switch'",
    "'aria-expanded'", "'aria-activedescendant'", "'aria-invalid'", "'aria-pressed'", "'aria-label'",
    "'aria-valuetext'", "type: 'range'", "type: 'number'", "type: 'color'", 'scrollIntoView', 'onMouseEnter']) {
    assert.ok(code.includes(marker), `missing ${marker}`)
  }
  // The font list is only requested when a picker opens, and again on demand.
  assert.match(code, /useEffect\(\(\) => \{\s*\n\s*if \(!open\) return undefined\s*\n\s*haowEditorFontLoad\(false\)/)
  assert.match(code, /onClick: \(\) => haowEditorFontLoad\(true\)/)
  assert.ok(code.includes('setQuery(\'\')') || code.includes("setQuery('')"))
})

/* ── compact pinned rows ───────────────────────────────────────────── */

test('same-named pins from different blocks get distinct bilingual scoped labels', () => {
  assert.equal(haowEditorScopedLabel(blockOf('h1'), fieldOf('h1.size'), 'zh'), '一级标题 · 字号倍数')
  assert.equal(haowEditorScopedLabel(blockOf('h2'), fieldOf('h2.size'), 'zh'), '二级标题 · 字号倍数')
  assert.equal(haowEditorScopedLabel(blockOf('h1'), fieldOf('h1.size'), 'en'), 'Heading 1 · Size multiplier')
  assert.equal(haowEditorScopedLabel(blockOf('h2'), fieldOf('h2.size'), 'en'), 'Heading 2 · Size multiplier')
  assert.equal(haowEditorScopedLabel(blockOf('p'), fieldOf('p.color'), 'zh'), '正文段落 · 文字颜色')
  assert.equal(haowEditorScopedLabel(blockOf('h1'), fieldOf('h1.color'), 'zh'), '一级标题 · 文字颜色')
  assert.notEqual(
    haowEditorScopedLabel(blockOf('th'), fieldOf('th.zhFont'), 'zh'),
    haowEditorScopedLabel(blockOf('td'), fieldOf('td.zhFont'), 'zh'))
  // Fallbacks survive a partial schema entry without producing a dangling separator.
  assert.equal(haowEditorScopedLabel({ zh: '块' }, { zh: '字段' }, 'zh'), '块 · 字段')
  assert.equal(haowEditorScopedLabel(null, { zh: '字段' }, 'zh'), '字段')
  assert.equal(haowEditorScopedLabel({ zh: '块' }, { zh: '' }, 'zh'), '块')
  assert.equal(haowEditorScopedLabel(undefined, undefined, 'zh'), '')

  // A realistic pin list: three headings sharing field names plus two table cells.
  const resolved = haowEditorResolvePins(blocks, ['h1.size', 'h2.size', 'h3.size', 'th.zhFont', 'td.zhFont'])
  for (const code of ['zh', 'en']) {
    const labels = resolved.map(item => haowEditorScopedLabel(item.block, item.field, code))
    assert.equal(new Set(labels).size, labels.length)
    assert.deepEqual(labels.slice(0, 3), code === 'zh'
      ? ['一级标题 · 字号倍数', '二级标题 · 字号倍数', '三级标题 · 字号倍数']
      : ['Heading 1 · Size multiplier', 'Heading 2 · Size multiplier', 'Heading 3 · Size multiplier'])
    assert.ok(labels[3].includes(code === 'zh' ? '表头' : 'Table headers'))
    assert.ok(labels[4].includes(code === 'zh' ? '表体' : 'Table cells'))
  }

  // Every field in every block is uniquely distinguishable in both languages.
  const total = blocks.reduce((count, block) => count + block.fields.length, 0)
  for (const code of ['zh', 'en']) {
    const names = []
    for (const block of blocks) {
      for (const field of block.fields) {
        const scoped = haowEditorScopedLabel(block, field, code)
        assert.ok(scoped.startsWith(`${block[code]} · ${field[code]}`), scoped)
        names.push(scoped)
      }
    }
    assert.equal(names.length, total)
    assert.equal(new Set(names).size, names.length, `duplicate scoped labels (${code})`)
  }
})

test('compact rows render a visible block tag and reuse the scoped name for every control', () => {
  const code = read('src/editor.js')
  const css = read('src/editor.css')
  const flat = code.replace(/\s+/g, ' ')
  // The visible block tag exists only in compact mode, before the plain field label;
  // full settings rows keep their concise field label beside the path code.
  assert.ok(flat.includes("compact ? h('span', { className: 'haow-quick-block' }, blockLabel) : null, h('span', { className: 'haow-editor-label' }, label)"))
  assert.ok(flat.includes('const blockLabel = haowEditorLabel(block, code)'))
  assert.ok(flat.includes('const accessibleLabel = compact ? haowEditorScopedLabel(block, field, code) : label'))
  assert.ok(flat.includes('h(FieldControl, { store, mode, path, field, lang: code, actual, overridden, name: accessibleLabel })'))
  // All five control types take a name and fall back to the plain label.
  for (const signature of [
    'function NumberField({ store, mode, path, field, lang, actual, name })',
    'function SwitchField({ store, mode, path, field, lang, actual, name })',
    'function SelectField({ store, mode, path, field, lang, actual, name })',
    'function ColorField({ store, mode, path, field, lang, actual, overridden, name })',
    'function FontField({ store, mode, path, field, lang, actual, overridden, name })',
  ]) assert.ok(code.includes(signature), signature)
  assert.equal((code.match(/const accessibleName = name \|\| label/g) || []).length, 5)
  for (const marker of [
    "'aria-label': `${accessibleName} · ${t.slider}`",
    "'aria-label': accessibleName, 'aria-invalid': invalid || error ? 'true' : undefined",
    "'aria-label': accessibleName, onChange: event => apply(event.target.checked)",
    "className: 'haow-select', value, 'aria-label': accessibleName",
    "'aria-label': `${accessibleName} · ${t.colorPicker}`",
    "'aria-label': `${accessibleName} · ${t.colorText}`",
    "'aria-label': `${accessibleName} · ${t.fontPanelTitle}: ${family || t.themeFont}`",
  ]) assert.ok(code.includes(marker), marker)
  assert.doesNotMatch(code, /'aria-label': label\b/, 'no control may keep a field-only accessible name')
  // Pin and reset actions are scoped too, so two "Size multiplier" buttons read differently.
  assert.ok(code.includes('const pinAction = pinned ? t.unpinField(accessibleLabel) : t.pinField(accessibleLabel)'))
  assert.ok(code.includes('const resetAction = t.resetField(accessibleLabel)'))
  assert.ok(code.includes("'aria-label': pinAction,"))
  assert.ok(code.includes("'aria-label': resetAction,"))
  // The tag is a visible chip (soft accent background, wrap-safe) and is never hidden;
  // the development path stays hidden only in compact rows.
  assert.match(css, /\.haow-quick \.haow-quick-block \{[^}]*display: inline-flex;[^}]*background: var\(--haow-ui-accent-soft\)/)
  assert.match(css, /\.haow-quick \.haow-quick-block \{[^}]*overflow-wrap: anywhere;/)
  assert.match(css, /\.haow-quick \.haow-quick-block \{[^}]*max-width: 100%;/)
  assert.doesNotMatch(css, /\.haow-quick-block[^{]*\{[^}]*display:\s*none/)
  assert.match(css, /\.haow-quick \.haow-editor-path \{ display: none; \}/)
})

/* ── block grouping and search ─────────────────────────────────────── */

test('sidebar groups cover all 27 schema blocks exactly once in both languages', () => {
  for (const lang of ['zh', 'en']) {
    const groups = haowEditorBlockGroups(blocks, lang)
    assert.deepEqual(groups.map(group => group.id), ['basics', 'prose', 'headings', 'tables', 'code', 'inline', 'chat'])
    const ids = groups.flatMap(group => group.blocks.map(block => block.id))
    assert.equal(ids.length, blocks.length)
    assert.equal(new Set(ids).size, blocks.length)
    assert.deepEqual([...ids].sort(), blocks.map(block => block.id).sort())
    for (const group of groups) assert.ok(typeof group.label === 'string' && group.label.length > 0)
  }
  assert.equal(haowEditorBlockGroups(blocks, 'zh')[2].label, '标题')
  assert.equal(haowEditorBlockGroups(blocks, 'en')[2].label, 'Headings')
  const extra = [{ id: 'future', zh: '未来块', en: 'Future', fields: [] }]
  const withExtra = haowEditorBlockGroups(extra, 'zh')
  assert.equal(withExtra.at(-1).id, 'other')
  assert.deepEqual(withExtra.at(-1).blocks.map(block => block.id), ['future'])
  assert.deepEqual(haowEditorBlockGroups(null, 'zh'), [])
})

test('filtering covers all fields, names in both languages, paths, options and changed-only', () => {
  const totalFields = blocks.reduce((count, block) => count + block.fields.length, 0)
  const all = haowEditorFilterBlocks(blocks, {}, '', false, 'zh')
  assert.equal(all.length, blocks.length)
  assert.equal(all.reduce((count, entry) => count + entry.fields.length, 0), totalFields)

  // Block-name match: a quoted block shows all of its fields.
  const quote = haowEditorFilterBlocks(blocks, {}, '引用', false, 'zh')
  assert.deepEqual(quote.map(entry => entry.block.id), ['quote'])
  assert.equal(quote[0].fields.length, blockOf('quote').fields.length)

  // Field-label match narrows to the matching field inside a matched block.
  const quoteColor = haowEditorFilterBlocks(blocks, {}, '引用文字', false, 'zh')
  assert.deepEqual(quoteColor.map(entry => entry.block.id), ['quote'])
  assert.deepEqual(quoteColor[0].fields.map(field => field.key), ['color'])

  // Chinese label searches work across blocks.
  const leading = haowEditorFilterBlocks(blocks, {}, '行高', false, 'zh')
  const expectedLeading = blocks.filter(block => block.fields.some(field => `${field.zh} ${field.en}`.includes('行高'))).map(block => block.id)
  assert.deepEqual(leading.map(entry => entry.block.id), expectedLeading)
  for (const id of ['base', 'p', 'quote', 'list', 'li', 'h1', 'table', 'a2ui']) assert.ok(leading.some(entry => entry.block.id === id))

  // English keywords, case-insensitive and whitespace-trimmed.
  const fixed = haowEditorFilterBlocks(blocks, {}, '  FIXED   SIZE ', false, 'en')
  const pxCount = blocks.reduce((count, block) => count + block.fields.filter(field => field.key === 'px').length, 0)
  assert.equal(fixed.reduce((count, entry) => count + entry.fields.length, 0), pxCount)
  for (const entry of fixed) assert.deepEqual(entry.fields.map(field => field.key), ['px'])
  assert.ok(!fixed.some(entry => entry.block.id === 'base' || entry.block.id === 'hr' || entry.block.id === 'a2ui'))

  // Path/key and select-option searches.
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, 'justify', false, 'zh').map(entry => entry.block.id), ['p'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, 'p.align', false, 'zh')[0].fields.map(field => field.key), ['align'])
  // "a2ui" also matches base.a2ui (Enhance A2UI cards) by label; both are valid hits.
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, 'a2ui', false, 'zh').map(entry => entry.block.id), ['base', 'a2ui'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, 'titleFont', false, 'zh').map(entry => entry.block.id), ['a2ui'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, 'zzz-not-there', false, 'zh'), [])

  // Changed-only counts explicit 0 / false overrides and ignores stale paths.
  const overrides = { 'p.before': 0, 'base.fullWidth': false, 'quote.lineHeight': 1.9, 'h1.size': 3, 'link.underline': true, 'ghost.value': 1 }
  const changed = haowEditorFilterBlocks(blocks, overrides, '', true, 'zh')
  assert.deepEqual(changed.map(entry => entry.block.id), ['base', 'p', 'quote', 'h1', 'link'])
  assert.deepEqual(changed.map(entry => entry.fields.map(field => field.key)), [['fullWidth'], ['before'], ['lineHeight'], ['size'], ['underline']])
  assert.deepEqual(haowEditorFilterBlocks(blocks, overrides, '行高', true, 'zh').map(entry => entry.block.id), ['quote'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, overrides, 'h1', true, 'zh')[0].fields.map(field => field.key), ['size'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, overrides, 'underline', true, 'zh').map(entry => entry.block.id), ['link'])
  assert.deepEqual(haowEditorFilterBlocks(blocks, {}, '', true, 'zh'), [])
  assert.deepEqual(haowEditorFilterBlocks(blocks, overrides, '', true, 'en')[1].fields.map(field => field.key), ['before'])
})

/* ── pins, values, inherited defaults and units ────────────────────── */

test('pins resolve in order for quick fields and skip stale or duplicate paths', () => {
  const resolved = haowEditorResolvePins(blocks, ['h1.size', 'ghost.x', 'a2ui.titleFont', 'h1.size', 'p.lineHeight', null, 42, 'base.px'])
  assert.deepEqual(resolved.map(item => item.path), ['h1.size', 'a2ui.titleFont', 'p.lineHeight'])
  assert.equal(resolved[0].block.id, 'h1')
  assert.equal(resolved[0].field.key, 'size')
  assert.equal(resolved[1].field.key, 'titleFont')
  assert.equal(resolved[2].field.inherit, 'base.lineHeight')
  assert.deepEqual(haowEditorResolvePins(blocks, []), [])
  assert.deepEqual(haowEditorResolvePins(blocks, undefined), [])
  assert.deepEqual(haowEditorResolvePins(blocks, 'h1.size'), [])
})

test('every field keeps its effective value, inherited default and unit when formatted', () => {
  assert.equal(haowEditorFormatValue(fieldOf('base.size'), 18, 'zh'), '18 px')
  assert.equal(haowEditorFormatValue(fieldOf('base.size'), 17.5, 'en'), '17.5 px')
  assert.equal(haowEditorFormatValue(fieldOf('h1.size'), 2.05, 'zh'), '2.05×')
  assert.equal(haowEditorFormatValue(fieldOf('p.size'), 1, 'zh'), '1×')
  assert.equal(haowEditorFormatValue(fieldOf('p.lineHeight'), 1.68, 'zh'), '1.68×')
  assert.equal(haowEditorFormatValue(fieldOf('p.lineHeight'), 1.685, 'zh'), '1.685×')
  assert.equal(haowEditorFormatValue(fieldOf('p.before'), 0.8, 'zh'), '0.8em')
  assert.equal(haowEditorFormatValue(fieldOf('p.before'), 0, 'zh'), '0em')
  assert.equal(haowEditorFormatValue(fieldOf('image.maxWidth'), 100, 'zh'), '100%')
  assert.equal(haowEditorFormatValue(fieldOf('hr.thickness'), 2, 'zh'), '2 px')
  assert.equal(haowEditorFormatValue(fieldOf('p.px'), 0, 'zh'), '不固定（使用字号倍数）')
  assert.equal(haowEditorFormatValue(fieldOf('p.px'), 0, 'en'), 'Off (use size multiplier)')
  assert.equal(haowEditorFormatValue(fieldOf('p.px'), 13.5, 'zh'), '13.5 px')
  assert.equal(haowEditorFormatValue(fieldOf('p.align'), 'start', 'zh'), '跟随书写方向')
  assert.equal(haowEditorFormatValue(fieldOf('p.align'), 'justify', 'en'), 'Justify')
  // Select option values stay strings (weights, math alignment).
  assert.equal(haowEditorFormatValue(fieldOf('p.weight'), 'auto', 'zh'), '继承原版')
  assert.equal(haowEditorFormatValue(fieldOf('p.weight'), '700', 'en'), '700 · Bold')
  assert.equal(haowEditorFormatValue(fieldOf('th.weight'), '400', 'zh'), '400 · 常规')
  assert.equal(haowEditorFormatValue(fieldOf('blockMath.align'), 'center', 'zh'), '居中')
  assert.equal(haowEditorFormatValue(fieldOf('blockMath.align'), 'end', 'en'), 'Right')
  for (const path of ['p.weight', 'th.weight', 'td.weight']) {
    for (const option of fieldOf(path).options) assert.equal(typeof option.value, 'string')
  }
  // Table cells inherit fixed-size semantics from table.px (null default).
  assert.equal(fieldOf('th.px').default, null)
  assert.equal(fieldOf('th.px').inherit, 'table.px')
  for (const path of ['th.px', 'td.px']) {
    assert.equal(haowEditorFormatValue(fieldOf(path), 0, 'zh'), '不固定（使用字号倍数）')
    assert.equal(haowEditorFormatValue(fieldOf(path), 12, 'zh'), '12 px')
  }
  assert.equal(haowEditorFormatValue(fieldOf('image.radius'), 12, 'zh'), '12 px')
  assert.equal(haowEditorFormatValue(fieldOf('p.indent'), 2, 'zh'), '2em')
  assert.equal(haowEditorFormatValue(fieldOf('link.underline'), true, 'zh'), '已开启')
  assert.equal(haowEditorFormatValue(fieldOf('link.underline'), false, 'zh'), '已关闭')
  assert.equal(haowEditorFormatValue(fieldOf('link.underline'), false, 'en'), 'Off')
  assert.equal(haowEditorFormatValue(fieldOf('p.zhFont'), '', 'zh'), '主题默认字体')
  assert.equal(haowEditorFormatValue(fieldOf('p.zhFont'), '', 'en'), 'Theme default font')
  assert.equal(haowEditorFormatValue(fieldOf('p.zhFont'), 'LXGW WenKai', 'zh'), 'LXGW WenKai')
  assert.equal(haowEditorFormatValue(fieldOf('p.color'), '', 'zh'), '跟随主题原色')
  assert.equal(haowEditorFormatValue(fieldOf('p.color'), '', 'en'), 'Original theme color')
  assert.equal(haowEditorFormatValue(fieldOf('p.color'), '#1a4d8f', 'zh'), '#1a4d8f')
  assert.equal(haowEditorFormatValue(fieldOf('p.lineHeight'), null, 'zh'), '—')
  assert.equal(haowEditorFormatValue(undefined, null, 'zh'), '')
  assert.equal(haowEditorFormatValue(undefined, 'raw', 'zh'), 'raw')
})

test('inherited line height follows the validated base value unless overridden', () => {
  const inherited = fieldOf('p.lineHeight')
  const empty = styleWith({})
  assert.equal(effectiveValue(empty, 'p.lineHeight'), 1.68)
  assert.equal(haowEditorFormatValue(inherited, effectiveValue(empty, 'p.lineHeight'), 'zh'), '1.68×')

  const baseChanged = styleWith({ 'base.lineHeight': 1.9 })
  assert.equal(effectiveValue(baseChanged, 'p.lineHeight'), 1.9)
  assert.equal(haowEditorFormatValue(inherited, effectiveValue(baseChanged, 'p.lineHeight'), 'zh'), '1.9×')
  for (const id of ['p', 'quote', 'list', 'li']) assert.equal(fieldOf(`${id}.lineHeight`).inherit, 'base.lineHeight')

  const overridden = styleWith({ 'base.lineHeight': 1.9, 'p.lineHeight': 1.72 })
  assert.equal(effectiveValue(overridden, 'p.lineHeight'), 1.72)
  // A concrete default is simply replaced, and stale values are ignored.
  assert.equal(effectiveValue(styleWith({ 'h1.size': 3 }), 'h1.size'), 3)
  assert.equal(effectiveValue(styleWith({ 'base.lineHeight': 9 }), 'base.lineHeight'), 2.2)
})

test('table cell fonts and metrics inherit table values until overridden', () => {
  const empty = styleWith({})
  for (const path of ['th.zhFont', 'td.zhFont', 'th.latinFont', 'td.latinFont']) {
    assert.equal(fieldOf(path).default, null)
    assert.equal(effectiveValue(empty, path), '')
    assert.equal(haowEditorFormatValue(fieldOf(path), effectiveValue(empty, path), 'zh'), '主题默认字体')
  }
  const tableStyled = styleWith({ 'table.zhFont': 'LXGW WenKai', 'table.latinFont': 'Georgia', 'table.size': 1.1, 'table.px': 15, 'table.lineHeight': 1.7 })
  assert.equal(effectiveValue(tableStyled, 'th.zhFont'), 'LXGW WenKai')
  assert.equal(effectiveValue(tableStyled, 'td.latinFont'), 'Georgia')
  assert.equal(effectiveValue(tableStyled, 'th.size'), 1.1)
  assert.equal(effectiveValue(tableStyled, 'td.lineHeight'), 1.7)
  assert.equal(effectiveValue(tableStyled, 'th.px'), 15)
  assert.equal(haowEditorFormatValue(fieldOf('td.px'), effectiveValue(tableStyled, 'td.px'), 'zh'), '15 px')
  // 0 above a fixed inherited table.px is a real override: back to multiplier sizing.
  const zeroed = styleWith({ 'table.px': 15, 'th.px': 0 })
  assert.equal(effectiveValue(zeroed, 'th.px'), 0)
  assert.equal(effectiveValue(zeroed, 'td.px'), 15)
  assert.equal(haowEditorFormatValue(fieldOf('th.px'), effectiveValue(zeroed, 'th.px'), 'zh'), '不固定（使用字号倍数）')
  // Explicit cell values win over the table.
  const local = styleWith({ 'table.size': 1.1, 'th.size': 1.3, 'table.zhFont': 'LXGW WenKai', 'th.zhFont': 'Microsoft YaHei' })
  assert.equal(effectiveValue(local, 'th.size'), 1.3)
  assert.equal(effectiveValue(local, 'th.zhFont'), 'Microsoft YaHei')
  // unset table.px means fixed sizing is off for cells as well
  assert.equal(effectiveValue(empty, 'th.px'), 0)
  assert.equal(haowEditorFormatValue(fieldOf('th.px'), effectiveValue(empty, 'th.px'), 'zh'), '不固定（使用字号倍数）')
})

test('unit hints explain px switches, spacing, multipliers, measure and image fields', () => {
  const hint = (path, lang = 'zh') => haowEditorFieldHint(fieldOf(path), lang)
  assert.match(hint('p.px'), /0.*固定字号/)
  assert.match(hint('p.px', 'en'), /multiplier/i)
  assert.equal(hint('p.px'), hint('h1.px'))
  assert.equal(hint('th.px'), hint('p.px'))
  assert.equal(hint('td.px'), hint('p.px'))
  assert.equal(hint('th.px', 'en'), hint('p.px', 'en'))
  assert.match(hint('p.before'), /正文/)
  assert.equal(hint('p.after'), hint('p.before'))
  assert.equal(hint('table.before'), hint('p.before'))
  assert.equal(hint('image.after'), hint('p.after'))
  assert.match(hint('h1.size'), /固定字号/)
  assert.match(hint('th.size'), /固定字号/)
  assert.match(hint('base.width'), /版心/)
  assert.match(hint('base.width', 'en'), /cap|em/i)
  assert.match(hint('image.gap'), /正文/)
  assert.match(hint('p.indent'), /缩进.*正文/)
  assert.match(hint('p.indent', 'en'), /indent/i)
  assert.match(hint('image.maxWidth'), /百分比/)
  assert.equal(hint('base.size'), '')
  assert.equal(hint('base.lineHeight'), '')
  assert.equal(hint('hr.thickness'), '')
  assert.equal(hint('p.align'), '')
  assert.equal(hint('p.color'), '')
  assert.equal(hint('p.zhFont'), '')
})

/* ── numeric entry ─────────────────────────────────────────────────── */

test('number text parsing accepts plain decimals only and rejects unsafe forms', () => {
  const line = fieldOf('p.lineHeight')
  assert.equal(haowEditorParseNumber(line, '1.685'), 1.685)
  assert.equal(haowEditorParseNumber(line, ' 1.25 '), 1.25)
  assert.equal(haowEditorParseNumber(line, '1.'), 1)
  assert.equal(haowEditorParseNumber(line, '.5'), 0.5)
  assert.equal(haowEditorParseNumber(line, '-0.5'), -0.5)
  assert.equal(haowEditorParseNumber(line, '+2'), 2)
  for (const bad of ['', '   ', 'abc', '1e3', '0x10', '10px', 'Infinity', 'NaN', '1,5', '1 2', '--1', null, undefined, 6]) {
    assert.equal(haowEditorParseNumber(line, bad), null, String(bad))
  }
})

test('snap clamps and aligns to the schema step grid exactly like validateStyle', () => {
  assert.equal(haowEditorSnapNumber(fieldOf('p.lineHeight'), 1.685), 1.685)
  assert.equal(haowEditorSnapNumber(fieldOf('p.lineHeight'), 1.6823), 1.68)
  assert.equal(haowEditorSnapNumber(fieldOf('p.lineHeight'), 99), 3.5)
  assert.equal(haowEditorSnapNumber(fieldOf('p.lineHeight'), -2), 1)
  assert.equal(haowEditorSnapNumber(fieldOf('p.px'), 0.2), 0)
  assert.equal(haowEditorSnapNumber(fieldOf('p.px'), 13.26), 13.5)
  assert.equal(haowEditorSnapNumber(fieldOf('p.before'), 0.8), 0.8)
  assert.equal(haowEditorSnapNumber(fieldOf('base.size'), NaN), null)
  assert.equal(haowEditorSnapNumber(fieldOf('base.size'), '18'), null)

  const paths = ['base.size', 'base.lineHeight', 'base.width', 'p.size', 'p.px', 'p.lineHeight', 'p.before',
    'p.indent', 'h1.size', 'h1.lineHeight', 'table.size', 'table.lineHeight', 'table.px',
    'th.zhFont', 'th.size', 'th.px', 'th.lineHeight', 'td.size', 'td.px', 'td.lineHeight',
    'th.paddingX', 'td.paddingY', 'codeBlock.padding', 'image.maxWidth', 'image.radius', 'image.gap',
    'a2ui.lineHeight', 'hr.thickness', 'inlineCode.size', 'link.underline']
  const raws = [-5, 0, 0.123, 1.234, 1.6855, 17.41, 33.333, 99, 120, 4, 2.5, 1.5]
  for (const path of paths) {
    const field = fieldOf(path)
    if (field.type !== 'number') continue
    for (const raw of raws) {
      const snapped = haowEditorSnapNumber(field, raw)
      const validated = styleWith({ [path]: raw })
      const expected = own(validated.values, path) ? validated.values[path] : field.default
      assert.equal(snapped, expected, `${path} @ ${raw}`)
      // A snapped value is always in range and already on the step grid.
      assert.ok(snapped >= field.min && snapped <= field.max, `${path} @ ${raw} range`)
      assert.equal(haowEditorSnapNumber(field, snapped), snapped, `${path} @ ${raw} idempotent`)
    }
  }
  // Zero overrides are legal when the default is not zero.
  assert.equal(haowEditorSnapNumber(fieldOf('p.before'), -0), 0)
  assert.ok(own(styleWith({ 'p.before': 0 }).values, 'p.before'))
  // false is stored when it differs from a true default; true when the default is false.
  assert.equal(fieldOf('base.fullWidth').default, true)
  assert.ok(own(styleWith({ 'base.fullWidth': false }).values, 'base.fullWidth'))
  assert.equal(fieldOf('link.underline').default, false)
  assert.ok(own(styleWith({ 'link.underline': true }).values, 'link.underline'))
})

/* ── fonts ─────────────────────────────────────────────────────────── */

test('font enumeration dedupes, trims and sorts families while keeping aliases searchable', () => {
  const raw = [
    { family: 'Microsoft YaHei', fullName: 'Microsoft YaHei', postscriptName: 'MicrosoftYaHei' },
    { family: 'Microsoft YaHei', style: 'Bold' },
    { family: '  LXGW WenKai  ' }, 'Noto Serif SC', null, { family: '' }, { family: 42 }, { family: 'Zeta' },
    { family: 'Alpha' }, { family: '微软雅黑' },
  ]
  const families = haowEditorFontFamilies(raw)
  assert.deepEqual(families.map(item => item.family), ['Alpha', 'LXGW WenKai', 'Microsoft YaHei', 'Noto Serif SC', 'Zeta', '微软雅黑'])
  const yahei = families.find(item => item.family === 'Microsoft YaHei')
  assert.equal(yahei.fullName, 'Microsoft YaHei')
  assert.equal(yahei.postscriptName, 'MicrosoftYaHei')
  assert.deepEqual(yahei.aliases, ['微软雅黑'])
  assert.deepEqual(families.find(item => item.family === 'LXGW WenKai').aliases, ['霞鹜文楷'])
  assert.ok(families.find(item => item.family === 'Noto Serif SC').aliases.includes('思源宋体'))
  assert.deepEqual(haowEditorFontFamilies(null), [])

  assert.equal(haowEditorFontMatches(yahei, '微软雅黑'), true)
  assert.equal(haowEditorFontMatches(yahei, '微软'), true)
  assert.equal(haowEditorFontMatches(yahei, 'yahei'), true)
  assert.equal(haowEditorFontMatches(yahei, 'MICROSOFT'), true)
  assert.equal(haowEditorFontMatches(yahei, 'microsoftyahei'), true)
  assert.equal(haowEditorFontMatches(yahei, 'MicrosoftYaHei'), true)
  assert.equal(haowEditorFontMatches(yahei, '  wen  '), false)
  assert.equal(haowEditorFontMatches(yahei, 'wenkai'), false)
  assert.equal(haowEditorFontMatches(yahei, '微软雅黑  yahei'), true)
  assert.equal(haowEditorFontMatches(yahei, 'no-such-family'), false)
  assert.equal(haowEditorFontMatches(yahei, ''), true)
  assert.equal(haowEditorFontMatches(yahei, '   '), true)
  assert.equal(haowEditorFontMatches('LXGW WenKai', '霞鹜'), true)
  assert.equal(haowEditorFontMatches('LXGW WenKai', '  wen  '), true)
  assert.equal(haowEditorFontMatches('LXGW WenKai', 'wenkai'), true)
  assert.equal(haowEditorFontMatches('Source Han Sans SC', '思源黑体'), true)
  assert.equal(haowEditorFontMatches(null, 'x'), false)
  assert.deepEqual(haowEditorFontAliasesFor('Noto Sans SC'), ['思源黑体', 'Noto Sans CJK SC'])
  assert.deepEqual(haowEditorFontAliasesFor('微软雅黑'), ['Microsoft YaHei'])
  assert.deepEqual(haowEditorFontAliasesFor(''), [])
})

test('missing fonts are detected through aliases, and the preview CSS cannot escape its quotes', () => {
  const families = haowEditorFontFamilies(['Microsoft YaHei', 'LXGW WenKai', 'Noto Serif SC'])
  assert.equal(haowEditorFontInstalled(families, 'Microsoft YaHei'), true)
  assert.equal(haowEditorFontInstalled(families, '微软雅黑'), true)
  assert.equal(haowEditorFontInstalled(families, '霞鹜文楷'), true)
  assert.equal(haowEditorFontInstalled(families, 'Noto Serif SC'), true)
  assert.equal(haowEditorFontInstalled(families, 'Source Han Serif SC'), false)
  assert.equal(haowEditorFontInstalled(families, '不存在的字体'), false)
  assert.equal(haowEditorFontInstalled(families, ''), false)
  assert.equal(haowEditorFontInstalled(['霞鹜文楷'], 'LXGW WenKai'), true)

  assert.equal(haowEditorFontCss('LXGW WenKai'), '"LXGW WenKai", var(--dsw-font-family)')
  assert.equal(haowEditorFontCss(''), 'var(--dsw-font-family)')
  assert.equal(haowEditorFontCss(null), 'var(--dsw-font-family)')
  const hostile = haowEditorFontCss('"}; body{background:url(x)}; @import "evil')
  assert.equal(hostile.startsWith('"'), true)
  assert.equal(hostile.endsWith('", var(--dsw-font-family)'), true)
  const inner = hostile.slice(1, hostile.indexOf('", var(--dsw-font-family)'))
  assert.ok(inner.length > 0)
  assert.doesNotMatch(inner, /[;{}()"'\\]/, 'no selector, quote, parenthesis or backslash survives inside the quoted name')
  assert.equal((hostile.match(/"/g) || []).length, 2, 'the name is wrapped in exactly one pair of quotes')
})

test('font errors map to localized, actionable messages in both languages', () => {
  assert.equal(haowEditorFontErrorCode({ name: 'NotAllowedError' }), 'denied')
  assert.equal(haowEditorFontErrorCode({ name: 'PermissionDeniedError' }), 'denied')
  assert.equal(haowEditorFontErrorCode({ name: 'SecurityError' }), 'blocked')
  assert.equal(haowEditorFontErrorCode({ name: 'NotSupportedError' }), 'unsupported')
  assert.equal(haowEditorFontErrorCode({ name: 'AbortError' }), 'failed')
  assert.equal(haowEditorFontErrorCode(null), 'failed')
  assert.match(haowEditorFontErrorText('denied', '', 'zh'), /权限/)
  assert.match(haowEditorFontErrorText('denied', '', 'en'), /Permission/)
  assert.match(haowEditorFontErrorText('blocked', '', 'zh'), /策略/)
  assert.match(haowEditorFontErrorText('blocked', '', 'en'), /policy/)
  assert.match(haowEditorFontErrorText('unsupported', '', 'zh'), /无法枚举/)
  assert.match(haowEditorFontErrorText('unsupported', '', 'en'), /cannot list/)
  assert.equal(haowEditorFontErrorText('empty', '', 'zh'), haowEditorText.zh.fontEmpty)
  assert.match(haowEditorFontErrorText('failed', 'AbortError', 'zh'), /AbortError/)
  assert.match(haowEditorFontErrorText('failed', '', 'en'), /^Could not read local fonts\./)
})

test('local font loading handles success, empty lists, missing APIs and permission failures', async () => {
  assert.equal((await haowEditorLoadFonts(null)).status, 'unsupported')
  const ready = await haowEditorLoadFonts(() => Promise.resolve([{ family: 'Zeta' }, { family: 'Alpha' }, { family: 'Zeta' }]))
  assert.equal(ready.status, 'ready')
  assert.equal(ready.code, 'ok')
  assert.deepEqual(ready.families.map(item => item.family), ['Alpha', 'Zeta'])

  const empty = await haowEditorLoadFonts(() => Promise.resolve([]))
  assert.equal(empty.status, 'empty')
  assert.deepEqual(empty.families, [])

  const denied = await haowEditorLoadFonts(() => { const error = new Error('no'); error.name = 'NotAllowedError'; throw error })
  assert.deepEqual({ status: denied.status, code: denied.code, errorName: denied.errorName }, { status: 'failed', code: 'denied', errorName: 'NotAllowedError' })

  const blocked = await haowEditorLoadFonts(() => Promise.reject(Object.assign(new Error('blocked'), { name: 'SecurityError' })))
  assert.deepEqual({ status: blocked.status, code: blocked.code }, { status: 'failed', code: 'blocked' })

  const failed = await haowEditorLoadFonts(() => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })))
  assert.deepEqual({ status: failed.status, code: failed.code, errorName: failed.errorName }, { status: 'failed', code: 'failed', errorName: 'AbortError' })
  assert.equal(failed.families.length, 0)

  // The common-font fallback stays aligned with alias search.
  assert.ok(haowEditorCommonFonts.length >= 8)
  for (const item of haowEditorCommonFonts) {
    assert.ok(typeof item.family === 'string' && item.family.length > 0)
    assert.ok(typeof item.zh === 'string' && item.zh.length > 0)
    assert.equal(haowEditorFontMatches(item, item.family), true)
    assert.equal(haowEditorFontMatches(item, item.zh), true)
    assert.equal(haowEditorCleanFont(item.family), item.family)
  }
})

/* ── font and color input cleaning ─────────────────────────────────── */

test('font and hex cleaning mirror the schema before anything reaches the store', () => {
  assert.equal(haowEditorCleanFont('  LXGW   WenKai '), 'LXGW WenKai')
  assert.equal(haowEditorCleanFont(''), '')
  assert.equal(haowEditorCleanFont('   '), '')
  assert.equal(haowEditorCleanFont('Microsoft YaHei'), 'Microsoft YaHei')
  assert.equal(haowEditorCleanFont('霞鹜文楷'), '霞鹜文楷')
  assert.equal(haowEditorCleanFont("King's Font + (Beta) @2.0"), "King's Font + (Beta) @2.0")
  assert.equal(haowEditorCleanFont('x'.repeat(128)), 'x'.repeat(128))
  for (const bad of ['x'.repeat(129), 'Font;evil', 'Font{x}', 'Font", sans-serif', '.hidden', 'Font\n;x', 'Font/evil', 'Font<tag>', 42, null]) {
    assert.equal(haowEditorCleanFont(bad), null, String(bad))
  }

  assert.equal(haowEditorCleanColor(' #AABBCC '), '#aabbcc')
  assert.equal(haowEditorCleanColor('#abc'), '#abc')
  assert.equal(haowEditorCleanColor('#aabbccdd'), '#aabbccdd')
  assert.equal(haowEditorCleanColor(''), '')
  assert.equal(haowEditorCleanColor('   '), '')
  for (const bad of ['red', '#ab', '#abcd', '#gggggg', 'rgb(0, 0, 0)', 'var(--x)', '#12345', 42, null]) {
    assert.equal(haowEditorCleanColor(bad), null, String(bad))
  }

  assert.equal(haowEditorColorHex6('#abc'), '#aabbcc')
  assert.equal(haowEditorColorHex6('#AABBCC'), '#aabbcc')
  assert.equal(haowEditorColorHex6('#aabbccdd'), '#aabbcc')
  assert.equal(haowEditorColorHex6(''), '#000000')
  assert.equal(haowEditorColorHex6('red'), '#000000')
  assert.equal(haowEditorColorHex6(null), '#000000')

  assert.equal(haowEditorColorFromPicker('#FF0000', '#11223380'), '#ff000080')
  assert.equal(haowEditorColorFromPicker('#ff0000', '#abc'), '#ff0000')
  assert.equal(haowEditorColorFromPicker('#ff0000', ''), '#ff0000')
  assert.equal(haowEditorColorFromPicker('#ABC', ''), '#aabbcc')
  assert.equal(haowEditorColorFromPicker('red', '#abc'), null)
  assert.equal(haowEditorColorFromPicker('', '#abc'), null)

  // Accepted editor inputs are exactly what the schema stores (never dropped
  // silently, which would look like an unexpected reset in the UI).
  for (const font of ['LXGW WenKai', '霞鹜文楷', 'Source Han Serif CN VF', "King's Font", 'x'.repeat(128)]) {
    const cleaned = haowEditorCleanFont(font)
    const style = styleWith({ 'p.zhFont': font })
    assert.equal(own(style.values, 'p.zhFont') ? style.values['p.zhFont'] : '', cleaned === null ? '' : cleaned, font)
    assert.notEqual(cleaned, null)
  }
  for (const color of ['#abc', '#1a4d8f', '#aabbccdd']) {
    assert.equal(styleWith({ 'link.color': color }).values['link.color'], haowEditorCleanColor(color))
  }
})
