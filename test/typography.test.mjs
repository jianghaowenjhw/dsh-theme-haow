// Typography engine and CSS contract tests for Haow v0.2.
// Pure string assertions: no browser, no DOM, no storage, no profile access.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stylesheet } from '../src/typography.js'
import { blocks, defaultStyle, effectiveValue, validateStyle } from '../src/schema.js'

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const sheets = Object.fromEntries(['reading', 'settings', 'editor', 'a2ui'].map(name => [name, read(`src/${name}.css`)]))
const NATIVE_MONO = 'var(--ds-font-family-code, var(--dsw-font-family-mono, monospace))'

const lightStyle = () => validateStyle(defaultStyle('light'))
const darkStyle = () => validateStyle(defaultStyle('dark'))
const make = (values, mode = 'light') => validateStyle({ ...defaultStyle(mode), values })
const render = (values, mode = 'light') => stylesheet(make(values, mode), sheets)

// Split the generated custom-property block out of a stylesheet.
function collect(sheet) {
  const match = sheet.match(/\nhtml body \{\n([\s\S]*?)\n\}\n/)
  assert.ok(match, 'the generated custom-property block exists')
  const vars = {}
  for (const line of match[1].split('\n')) {
    const m = line.match(/^\s*(--haow-[A-Za-z0-9-]+): (.*);$/)
    if (m) vars[m[1]] = m[2]
  }
  return { vars, block: match[0], lines: match[1].split('\n'), outside: sheet.replace(match[0], '') }
}
const val = (sheet, name) => collect(sheet).vars[`--haow-${name}`]

// A deterministic valid value different from the field's default. Inherited
// (null-default) numbers take the maximum, which always differs from the
// inherited default in the shared schema.
function alternative(field) {
  switch (field.type) {
    case 'boolean': return !field.default
    case 'font': return 'Test Font'
    case 'color': return '#123456'
    case 'select': return field.options.find(option => option.value !== field.default).value
    case 'number': {
      if (field.default === null) return field.max
      return field.default === field.max ? field.min : field.max
    }
    default: throw new Error(`unexpected field type ${field.type}`)
  }
}

test('default sheet renders the first-edition look for both modes with safe, complete output', () => {
  for (const mode of ['light', 'dark']) {
    const sheet = stylesheet(validateStyle(defaultStyle(mode)), sheets)
    assert.doesNotMatch(sheet, /undefined|NaN|\[object Object\]|__PROSE__/)
    assert.ok(sheet.length > 50_000)
    assert.equal(sheet, stylesheet(validateStyle(defaultStyle(mode)), sheets), 'render is deterministic')
    // CSS order: prose + variables, then settings, editor, A2UI enhancement.
    const at = [collect(sheet).block.length, sheets.settings, sheets.editor, sheets.a2ui].map(part => typeof part === 'number' ? part : sheet.indexOf(part))
    assert.ok(at.every(i => i > 0))
    assert.ok(sheet.indexOf('@font-face') < sheet.indexOf(sheets.settings))
    // No external resources or CSS imports anywhere in the returned sheet.
    assert.doesNotMatch(sheet, /url\(|@import\b|https?:\/\//)
    assert.ok(sheet.includes('local('))
    // Reading scope is unchanged; the sample is always live.
    assert.ok(sheet.includes('.haow-settings .haow-sample > article'))
    assert.ok(sheet.includes('[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"]) .GRA1Wq_markdown:not([data-markdown-variant], [data-turn-process-inline] *)'))
    assert.ok(sheet.includes('[data-document-markdown] > .GRA1Wq_markdown'))
    for (const hook of ['.md-code-block', '[data-code-block-content]', '[data-code-block-banner]', '.katex-display',
      '.katex .cjk_fallback', '.md-table-wide', '[data-message-bubble]', "[data-markdown-variant='compact']",
      '--a2ui-font-family-title', '.haow-editor', '.haow-quick']) assert.ok(sheet.includes(hook), hook)
  }
})

test('default effective values preserve the first edition and the new defaults', () => {
  const c = collect(render({}))
  const defaults = {
    'size': 'calc(var(--haow-base) * 0.9)', 'leading': '1.68', 'width': '43em', 'measure': 'none',
    'font-p': 'var(--haow-latin), var(--haow-zh-body)',
    'font-quote': 'var(--haow-latin), var(--haow-zh-body)',
    'font-list': 'var(--haow-latin), var(--haow-zh-body)',
    'font-li': 'var(--haow-latin), var(--haow-zh-body)',
    'font-h1': 'var(--haow-latin), var(--haow-zh-song)',
    'font-h2': 'var(--haow-latin), var(--haow-zh-hei)',
    'font-h3': 'var(--haow-latin), var(--haow-zh-kai)',
    'font-h4': 'var(--haow-latin), var(--haow-zh-body)',
    'font-h5': 'var(--haow-latin), var(--haow-zh-body)',
    'font-h6': 'var(--haow-latin), var(--haow-zh-body)',
    'font-th': 'var(--haow-latin), var(--haow-zh-hei)',
    'font-td': 'var(--haow-latin), var(--haow-zh-body)',
    'font-strong': 'inherit',
    'font-em': 'var(--haow-latin), var(--haow-zh-kai)',
    'font-inlineCode': 'var(--haow-mono)', 'font-tableCode': 'var(--haow-mono)', 'font-codeBlock': 'var(--haow-mono)',
    'font-user': 'var(--haow-latin), var(--haow-zh-body)',
    'font-thinking': 'var(--haow-latin), var(--haow-zh-body)',
    'p-size': 'calc(var(--haow-size) * 1)', 'p-leading': '1.68', 'p-before': '0.8', 'p-after': '0.8',
    'p-align': 'start', 'p-color': 'var(--dsw-alias-label-primary)', 'p-weight': 'var(--haow-weight)', 'p-indent': '0em',
    'quote-size': 'calc(var(--haow-size) * 1)', 'quote-leading': '1.68', 'quote-before': '0.8', 'quote-after': '0.8',
    'quote-color': 'var(--dsw-alias-label-secondary)', 'quote-border': 'var(--haow-quote)', 'note-border': 'var(--haow-note)',
    'list-size': 'calc(var(--haow-size) * 1)', 'list-leading': '1.68', 'list-before': '0.8', 'list-after': '0.8',
    'li-size': 'calc(1em * 1)', 'li-leading': '1.68', 'li-before': '0', 'li-after': '0',
    'h1-size': 'calc(var(--haow-size) * 2.05)', 'h1-leading': '1.2', 'h1-weight': '900',
    'h1-before': '1.25', 'h1-after': '1.2', 'h1-color': 'var(--dsw-alias-label-primary)',
    'h2-size': 'calc(var(--haow-size) * 1.75)', 'h2-leading': '1.225', 'h2-weight': '700',
    'h3-size': 'calc(var(--haow-size) * 1.5)', 'h3-leading': '1.43', 'h3-weight': '700',
    'h4-size': 'calc(var(--haow-size) * 1.25)', 'h4-leading': '1.4', 'h4-weight': '700',
    'h5-size': 'calc(var(--haow-size) * 1)', 'h5-weight': '700', 'h6-weight': '700', 'h6-after': '0',
    'table-border': 'var(--dsw-alias-border-l2)', 'table-stripe': 'var(--dsw-alias-markdown-inline-code)',
    'table-before': '0.8', 'table-after': '0.8',
    'th-size': 'calc(var(--haow-size) * 0.92)', 'th-leading': '1.55', 'th-weight': '700',
    'th-padding': '6px 13px', 'th-color': 'var(--dsw-alias-label-primary)', 'th-bg': 'var(--dsw-alias-markdown-inline-code)',
    'td-size': 'calc(var(--haow-size) * 0.92)', 'td-leading': '1.55', 'td-weight': 'var(--haow-weight)',
    'td-padding': '6px 13px', 'td-color': 'var(--dsw-alias-label-primary)',
    'inlineCode-size': '0.9em', 'inlineCode-leading': '1.5', 'inlineCode-color': 'var(--dsw-alias-label-primary)',
    'inlineCode-bg': 'var(--dsw-alias-markdown-inline-code)',
    'tableCode-size': '0.96em', 'tableCode-leading': '1.5', 'tableCode-bg': 'var(--dsw-alias-markdown-inline-code)',
    'codeBlock-size': 'calc(var(--haow-size) * 0.85)', 'codeBlock-leading': '1.5', 'codeBlock-before': '0.75',
    'codeBlock-after': '0.75', 'codeBlock-padding': '16px', 'codeBlock-color': 'var(--dsw-alias-label-primary)',
    'codeBlock-bg': 'var(--dsw-alias-markdown-code-block)', 'codeBlock-border': 'var(--dsw-alias-border-l2)',
    // KaTeX's own 1.21em base is carried into the multiplier so size=1 keeps
    // the first-edition formula scale instead of shrinking it.
    'inlineMath-size': 'calc(1em * 1.21)', 'inlineMath-color': 'inherit',
    'blockMath-size': 'calc(var(--haow-size) * 1.21)', 'blockMath-before': '0.1', 'blockMath-after': '0.1',
    'blockMath-align': 'center', 'blockMath-color': 'inherit',
    'hr-thickness': '2px', 'hr-style': 'solid', 'hr-color': 'var(--dsw-alias-link)', 'hr-before': '0.8', 'hr-after': '0.8',
    'link-color': 'var(--dsw-alias-link)', 'link-decoration': 'none',
    'strong-color': 'inherit', 'em-color': 'inherit',
    'image-max-width': '100%', 'image-radius': '12px', 'image-gap': '0.4em', 'image-before': '0.8', 'image-after': '0.8',
    'user-size': 'calc(var(--haow-size) * 0.92)', 'user-leading': '1.55',
    'thinking-size': 'calc(var(--haow-size) * 0.85)', 'thinking-leading': '1.55',
    'thinking-color': 'var(--dsw-alias-label-secondary)',
    'a2ui-title-font': 'var(--haow-hei)', 'a2ui-body-font': 'var(--haow-body)', 'a2ui-code-font': 'var(--haow-mono)',
    'a2ui-leading': '1.55', 'a2ui-accent': 'var(--dsw-alias-state-business-primary)',
    'a2ui-brand': 'var(--dsw-alias-brand-primary)',
    'math-inlineMath-zh': 'var(--haow-zh-body)', 'math-inlineMath-latin': 'inherit',
    'math-blockMath-zh': 'var(--haow-zh-body)', 'math-blockMath-latin': 'inherit',
  }
  for (const [name, expected] of Object.entries(defaults)) assert.equal(c.vars[`--haow-${name}`], expected, name)
  assert.equal(c.vars['--haow-math-serif'], 'var(--haow-body)')
  assert.ok(effectiveValue(make({}), 'p.lineHeight') === 1.68)
})

test('every field in the shared schema changes the generated stylesheet', () => {
  const baseline = render({})
  let checked = 0
  for (const block of blocks) {
    for (const field of block.fields) {
      const path = `${block.id}.${field.key}`
      const value = alternative(field)
      // Raw values go through the exported validator just like stored styles.
      const style = validateStyle({ ...defaultStyle('light'), values: { [path]: value } })
      assert.equal(effectiveValue(style, path), value, `${path} accepted ${JSON.stringify(value)}`)
      const sheet = stylesheet(style, sheets)
      assert.notEqual(sheet, baseline, `${path}=${JSON.stringify(value)} must visibly change the stylesheet`)
      assert.doesNotMatch(sheet, /undefined|NaN|\[object Object\]|__PROSE__/, path)
      checked += 1
    }
  }
  assert.ok(checked > 100, `checked ${checked} fields`)
})

test('zero, inheritance and cell overrides never fall back to a default', () => {
  const base = collect(render({}))
  assert.equal(base.vars['--haow-p-leading'], '1.68')
  // base.lineHeight flows into the four inherited prose blocks only.
  const late = collect(render({ 'base.lineHeight': 2 }))
  for (const name of ['leading', 'p-leading', 'quote-leading', 'list-leading', 'li-leading']) {
    assert.equal(late.vars[`--haow-${name}`], '2', name)
  }
  assert.equal(late.vars['--haow-h1-leading'], '1.2')
  assert.equal(late.vars['--haow-td-leading'], '1.55')
  // Explicit paragraph line height wins over the inherited value.
  const pOwn = collect(render({ 'base.lineHeight': 2, 'p.lineHeight': 1.5 }))
  assert.equal(pOwn.vars['--haow-p-leading'], '1.5')
  assert.equal(pOwn.vars['--haow-quote-leading'], '2')
  // An untouched list item follows its list; an explicit one is independent.
  assert.equal(val(render({ 'list.lineHeight': 1.9 }), 'li-leading'), '1.9')
  const liOwn = collect(render({ 'list.lineHeight': 1.9, 'li.lineHeight': 1.4 }))
  assert.equal(liOwn.vars['--haow-li-leading'], '1.4')
  assert.equal(liOwn.vars['--haow-list-leading'], '1.9')

  // Explicit zero for every before/after field is emitted verbatim.
  for (const block of blocks) {
    for (const key of ['before', 'after']) {
      const field = block.fields.find(f => f.key === key)
      if (!field || field.type !== 'number') continue
      const zero = collect(render({ [`${block.id}.${key}`]: 0 }))
      assert.equal(zero.vars[`--haow-${block.id}-${key}`], '0', `${block.id}.${key}=0`)
      assert.equal(effectiveValue(make({ [`${block.id}.${key}`]: 0 }), `${block.id}.${key}`), 0)
    }
  }
  assert.equal(val(render({ 'p.before': 0, 'p.after': 0 }), 'p-before'), '0')

  // p.indent: default zero, non-zero becomes an em indent of the paragraph's own size.
  assert.equal(base.vars['--haow-p-indent'], '0em')
  assert.equal(val(render({ 'p.indent': 0.1 }), 'p-indent'), '0.1em')
  assert.equal(val(render({ 'p.indent': 2 }), 'p-indent'), '2em')

  // table.* flows into th and td once; a cell override only changes that kind.
  const tableAll = collect(render({ 'table.size': 1.2, 'table.lineHeight': 1.8, 'table.zhFont': 'Test Sans', 'table.latinFont': 'Test Serif' }))
  for (const id of ['th', 'td']) {
    assert.equal(tableAll.vars[`--haow-${id}-size`], 'calc(var(--haow-size) * 1.2)', id)
    assert.equal(tableAll.vars[`--haow-${id}-leading`], '1.8', id)
    assert.equal(tableAll.vars[`--haow-${id}-padding`], '6px 13px', id)
  }
  assert.equal(tableAll.vars['--haow-font-th'], '"Test Serif", var(--haow-latin), "Test Sans", var(--haow-zh-hei)')
  assert.equal(tableAll.vars['--haow-font-td'], '"Test Serif", var(--haow-latin), "Test Sans", var(--haow-zh-body)')
  const thOnly = collect(render({ 'table.size': 1.2, 'table.zhFont': 'Test Sans', 'th.size': 0.6, 'th.zhFont': 'Test Kai', 'th.paddingX': 20, 'th.paddingY': 2 }))
  assert.equal(thOnly.vars['--haow-th-size'], 'calc(var(--haow-size) * 0.6)')
  assert.equal(thOnly.vars['--haow-td-size'], 'calc(var(--haow-size) * 1.2)')
  assert.equal(thOnly.vars['--haow-font-th'], 'var(--haow-latin), "Test Kai", var(--haow-zh-hei)')
  assert.equal(thOnly.vars['--haow-font-td'], 'var(--haow-latin), "Test Sans", var(--haow-zh-body)')
  assert.equal(thOnly.vars['--haow-th-padding'], '2px 20px')
  assert.equal(thOnly.vars['--haow-td-padding'], '6px 13px')

  // table.px is inherited as a fixed size; explicit th.px:0 returns only th to multiplier mode.
  const px = collect(render({ 'table.px': 20 }))
  assert.equal(px.vars['--haow-th-size'], '20px')
  assert.equal(px.vars['--haow-td-size'], '20px')
  const thZero = collect(render({ 'table.px': 20, 'th.px': 0, 'td.lineHeight': 2 }))
  assert.equal(thZero.vars['--haow-th-size'], 'calc(var(--haow-size) * 0.92)')
  assert.equal(thZero.vars['--haow-td-size'], '20px')
  assert.equal(thZero.vars['--haow-th-leading'], '1.55')
  assert.equal(thZero.vars['--haow-td-leading'], '2')

  // Weight: 'auto' keeps the original per-block weight; numeric choices pass through.
  assert.equal(base.vars['--haow-h1-weight'], '900')
  assert.equal(base.vars['--haow-p-weight'], 'var(--haow-weight)')
  assert.equal(base.vars['--haow-th-weight'], '700')
  assert.equal(base.vars['--haow-td-weight'], 'var(--haow-weight)')
  const weighted = collect(render({ 'p.weight': '300', 'h1.weight': '500', 'h2.weight': '800', 'th.weight': '600', 'td.weight': '100' }))
  assert.equal(weighted.vars['--haow-p-weight'], '300')
  assert.equal(weighted.vars['--haow-h1-weight'], '500')
  assert.equal(weighted.vars['--haow-h2-weight'], '800')
  assert.equal(weighted.vars['--haow-th-weight'], '600')
  assert.equal(weighted.vars['--haow-td-weight'], '100')

  // Fixed px beats the multiplier; zero px keeps the multiplier.
  assert.equal(val(render({ 'p.size': 1.5 }), 'p-size'), 'calc(var(--haow-size) * 1.5)')
  assert.equal(val(render({ 'p.px': 17.5 }), 'p-size'), '17.5px')
  assert.equal(val(render({ 'inlineCode.px': 12 }), 'inlineCode-size'), '12px')
  assert.equal(val(render({ 'inlineCode.size': 1.1 }), 'inlineCode-size'), '1.1em')
  assert.equal(val(render({ 'tableCode.px': 12 }), 'tableCode-size'), '12px')
  assert.equal(val(render({ 'inlineMath.size': 1.4 }), 'inlineMath-size'), 'calc(1em * 1.694)')
  assert.equal(val(render({ 'blockMath.size': 1.2 }), 'blockMath-size'), 'calc(var(--haow-size) * 1.452)')
  assert.equal(val(render({ 'inlineMath.px': 24 }), 'inlineMath-size'), '24px')
  assert.equal(val(render({ 'blockMath.px': 24 }), 'blockMath-size'), '24px')

  // Selects: block math alignment, rule style, table stripe.
  assert.equal(val(render({ 'blockMath.align': 'start' }), 'blockMath-align'), 'start')
  assert.equal(val(render({ 'blockMath.align': 'end' }), 'blockMath-align'), 'end')
  assert.equal(val(render({ 'hr.style': 'dashed', 'hr.thickness': 3 }), 'hr-style'), 'dashed')
  assert.equal(val(render({ 'hr.style': 'dotted' }), 'hr-style'), 'dotted')
  assert.equal(val(render({ 'table.stripe': false }), 'table-stripe'), 'transparent')
})

test('Chinese and Latin font slots are independent; base.fonts=false restores host fonts', () => {
  const base = collect(render({}))
  assert.equal(base.vars['--haow-font-p'], 'var(--haow-latin), var(--haow-zh-body)')
  // zh-only keeps the Latin slot.
  const zhOnly = collect(render({ 'p.zhFont': 'LXGW WenKai' }))
  assert.equal(zhOnly.vars['--haow-font-p'], 'var(--haow-latin), "LXGW WenKai", var(--haow-zh-body)')
  // latin-only keeps the Chinese slot and places the override first.
  const latinOnly = collect(render({ 'p.latinFont': 'Georgia' }))
  assert.equal(latinOnly.vars['--haow-font-p'], '"Georgia", var(--haow-latin), var(--haow-zh-body)')
  const both = collect(render({ 'p.zhFont': 'LXGW WenKai', 'p.latinFont': 'Georgia' }))
  assert.equal(both.vars['--haow-font-p'], '"Georgia", var(--haow-latin), "LXGW WenKai", var(--haow-zh-body)')

  // List-level typography cascades into items unless the item overrides it.
  const listFont = collect(render({ 'list.zhFont': 'List Kai', 'list.latinFont': 'Cormorant' }))
  assert.equal(listFont.vars['--haow-font-list'], '"Cormorant", var(--haow-latin), "List Kai", var(--haow-zh-body)')
  assert.equal(listFont.vars['--haow-font-li'], '"Cormorant", var(--haow-latin), "List Kai", var(--haow-zh-body)')
  const itemFont = collect(render({ 'list.zhFont': 'List Kai', 'list.latinFont': 'Cormorant', 'li.latinFont': 'Georgia' }))
  assert.equal(itemFont.vars['--haow-font-li'], '"Georgia", var(--haow-latin), "List Kai", var(--haow-zh-body)')
  assert.equal(itemFont.vars['--haow-font-list'], '"Cormorant", var(--haow-latin), "List Kai", var(--haow-zh-body)')
  assert.equal(val(render({ 'li.zhFont': 'Item Song' }), 'font-list'), 'var(--haow-latin), var(--haow-zh-body)')

  // Strong inherits by default; any filled slot activates its composed stack.
  assert.equal(base.vars['--haow-font-strong'], 'inherit')
  assert.equal(val(render({ 'strong.zhFont': 'KaiTi' }), 'font-strong'), 'var(--haow-latin), "KaiTi", var(--haow-zh-body)')
  assert.equal(val(render({ 'strong.latinFont': 'Georgia' }), 'font-strong'), '"Georgia", var(--haow-latin), var(--haow-zh-body)')
  // Emphasis defaults to the Kai pairing and keeps it as fallback after an override.
  assert.equal(base.vars['--haow-font-em'], 'var(--haow-latin), var(--haow-zh-kai)')
  assert.equal(val(render({ 'em.zhFont': 'FangSong' }), 'font-em'), 'var(--haow-latin), "FangSong", var(--haow-zh-kai)')

  // Code roles.
  assert.equal(val(render({ 'inlineCode.font': 'JetBrains Mono' }), 'font-inlineCode'), '"JetBrains Mono", var(--haow-mono)')
  assert.equal(val(render({ 'tableCode.font': 'Cascadia Code' }), 'font-tableCode'), '"Cascadia Code", var(--haow-mono)')
  assert.equal(val(render({ 'codeBlock.font': 'JetBrains Mono' }), 'font-codeBlock'), '"JetBrains Mono", var(--haow-mono)')
  // A font name allowed by schema validation is still safely quoted.
  assert.equal(val(render({ 'p.zhFont': "Foo's Font & (Test)" }), 'font-p'), 'var(--haow-latin), "Foo\'s Font & (Test)", var(--haow-zh-body)')

  // Math annotations: separate slots; math glyph stacks stay untouched.
  const math = collect(render({ 'inlineMath.zhFont': 'KaiTi', 'inlineMath.latinFont': 'Georgia', 'blockMath.zhFont': 'Songti SC', 'blockMath.latinFont': 'Cambria' }))
  assert.equal(math.vars['--haow-math-inlineMath-zh'], '"KaiTi", var(--haow-zh-body)')
  assert.equal(math.vars['--haow-math-inlineMath-latin'], '"Georgia", var(--haow-latin), var(--haow-zh-body)')
  assert.equal(math.vars['--haow-math-blockMath-zh'], '"Songti SC", var(--haow-zh-body)')
  assert.equal(math.vars['--haow-math-blockMath-latin'], '"Cambria", var(--haow-latin), var(--haow-zh-body)')
  assert.equal(math.vars['--haow-math-serif'], 'var(--haow-body)')

  // A2UI card roles.
  const card = collect(render({ 'a2ui.titleFont': 'Noto Sans SC', 'a2ui.bodyFont': 'Noto Serif SC', 'a2ui.codeFont': 'JetBrains Mono' }))
  assert.equal(card.vars['--haow-a2ui-title-font'], '"Noto Sans SC", var(--haow-hei)')
  assert.equal(card.vars['--haow-a2ui-body-font'], '"Noto Serif SC", var(--haow-body)')
  assert.equal(card.vars['--haow-a2ui-code-font'], '"JetBrains Mono", var(--haow-mono)')

  // Global switch: every slot returns to DSH fonts and all overrides are inert.
  const off = collect(render({ 'base.fonts': false, 'p.zhFont': 'LXGW WenKai', 'p.latinFont': 'Georgia', 'strong.zhFont': 'Georgia',
    'codeBlock.font': 'JetBrains Mono', 'th.zhFont': 'Test Sans', 'a2ui.titleFont': 'Arial', 'inlineMath.latinFont': 'Georgia' }))
  for (const name of ['font-p', 'font-quote', 'font-list', 'font-li', 'font-h1', 'font-h2', 'font-h3', 'font-h4', 'font-h5', 'font-h6',
    'font-th', 'font-td', 'font-user', 'font-thinking', 'font-em', 'a2ui-title-font', 'a2ui-body-font',
    'math-inlineMath-zh', 'math-blockMath-zh', 'math-serif']) {
    assert.equal(off.vars[`--haow-${name}`], 'var(--dsw-font-family)', name)
  }
  for (const name of ['font-inlineCode', 'font-tableCode', 'font-codeBlock', 'a2ui-code-font']) {
    assert.equal(off.vars[`--haow-${name}`], NATIVE_MONO, name)
  }
  assert.equal(off.vars['--haow-font-strong'], 'inherit')
  assert.equal(off.vars['--haow-math-inlineMath-latin'], 'inherit')
  assert.equal(off.vars['--haow-math-blockMath-latin'], 'inherit')
  for (const name of ['Georgia', 'Arial', 'Test Sans', 'JetBrains Mono']) assert.ok(!off.block.includes(`"${name}"`), name)
})

test('color overrides only reach color properties; defaults keep theme tokens', () => {
  const base = collect(render({}))
  assert.equal(base.vars['--haow-p-color'], 'var(--dsw-alias-label-primary)')
  assert.equal(base.vars['--haow-quote-color'], 'var(--dsw-alias-label-secondary)')
  assert.equal(base.vars['--haow-quote-border'], 'var(--haow-quote)')
  assert.equal(base.vars['--haow-note-border'], 'var(--haow-note)')
  assert.equal(base.vars['--haow-link-color'], 'var(--dsw-alias-link)')
  assert.equal(base.vars['--haow-link-decoration'], 'none')
  assert.equal(base.vars['--haow-strong-color'], 'inherit')
  assert.equal(base.vars['--haow-em-color'], 'inherit')
  assert.equal(base.vars['--haow-hr-color'], 'var(--dsw-alias-link)')
  assert.equal(base.vars['--haow-th-color'], 'var(--dsw-alias-label-primary)')
  assert.equal(base.vars['--haow-th-bg'], 'var(--dsw-alias-markdown-inline-code)')
  assert.equal(base.vars['--haow-td-color'], 'var(--dsw-alias-label-primary)')
  assert.equal(base.vars['--haow-thinking-color'], 'var(--dsw-alias-label-secondary)')
  assert.equal(base.vars['--haow-a2ui-accent'], 'var(--dsw-alias-state-business-primary)')
  assert.equal(base.vars['--haow-a2ui-brand'], 'var(--dsw-alias-brand-primary)')

  const colors = {
    'p.color': ['p-color', '#123456'], 'quote.color': ['quote-color', '#223456'], 'quote.borderColor': ['quote-border', '#323456'],
    'link.color': ['link-color', '#423456'], 'strong.color': ['strong-color', '#523456'], 'em.color': ['em-color', '#623456'],
    'hr.color': ['hr-color', '#723456'], 'table.borderColor': ['table-border', '#823456'], 'th.color': ['th-color', '#923456'],
    'th.background': ['th-bg', '#a23456'], 'td.color': ['td-color', '#b23456'], 'inlineCode.color': ['inlineCode-color', '#c23456'],
    'inlineCode.background': ['inlineCode-bg', '#d23456'], 'tableCode.color': ['tableCode-color', '#e23456'],
    'tableCode.background': ['tableCode-bg', '#f23456'], 'codeBlock.color': ['codeBlock-color', '#123457'],
    'codeBlock.background': ['codeBlock-bg', '#123458'], 'codeBlock.borderColor': ['codeBlock-border', '#123459'],
    'inlineMath.color': ['inlineMath-color', '#223457'], 'blockMath.color': ['blockMath-color', '#223458'],
    'thinking.color': ['thinking-color', '#223459'], 'a2ui.accent': ['a2ui-accent', '#323457'],
  }
  const values = Object.fromEntries(Object.entries(colors).map(([path, [, hex]]) => [path, hex]))
  values['link.underline'] = true
  values['a2ui.lineHeight'] = 1.8
  const c = collect(render(values))
  for (const [path, [name, hex]] of Object.entries(colors)) {
    assert.equal(c.vars[`--haow-${name}`], hex, path)
    if (name === 'quote-border') assert.equal(c.vars['--haow-note-border'], hex)
    if (name === 'a2ui-accent') assert.equal(c.vars['--haow-a2ui-brand'], hex)
  }
  assert.equal(c.vars['--haow-link-decoration'], 'underline')
  assert.equal(c.vars['--haow-a2ui-leading'], '1.8')
  // Hex overrides appear only on color-like custom properties.
  const hexes = new Set(Object.values(colors).map(([, hex]) => hex))
  for (const line of c.lines) {
    for (const hex of hexes) {
      if (!line.includes(hex)) continue
      const name = line.match(/^\s*--haow-([A-Za-z0-9-]+):/)?.[1] ?? ''
      assert.match(name, /color|bg|border|stripe|accent|brand/, `${hex} leaked into --haow-${name}`)
    }
  }
  // Striped rows can be removed without touching header/code backgrounds.
  assert.equal(val(render({ 'table.stripe': false, 'th.background': '#010203' }), 'table-stripe'), 'transparent')
  assert.equal(val(render({ 'table.stripe': false, 'th.background': '#010203' }), 'th-bg'), '#010203')
})

test('hostile or malformed stored values are neutralised before reaching CSS', () => {
  const raw = {
    version: 2, id: 'raw', name: 'Raw', mode: 'light',
    values: {
      'p.zhFont': 'x";}</style><script>alert(1)</script>',
      'p.latinFont': 'url(https://evil.example/a.css)',
      'p.color': '#123456; background: url(https://evil.example)',
      'p.before': -50,
      'p.indent': 100,
      'p.weight': '450',
      'p.align': 'center',
      'codeBlock.background': 'red',
      'codeBlock.padding': Infinity,
      'hr.style': 'solid;} body{display:none',
      'hr.thickness': 99999,
      'link.underline': 'true',
      'table.stripe': 0,
      'base.size': NaN,
      'blockMath.align': 'justify',
      'a2ui.accent': 'rgb(255 0 0)',
      'image.maxWidth': '100%;} body{color:red',
    },
  }
  const sheet = stylesheet(raw, sheets)
  assert.doesNotMatch(sheet, /undefined|NaN|\[object Object\]|__PROSE__/)
  for (const evil of ['<script', '</style', 'evil.example', 'display:none', 'background: url', 'rgb(255 0 0)', 'body{color:red', 'solid;}']) {
    assert.ok(!sheet.includes(evil), evil)
  }
  const c = collect(sheet)
  assert.equal(c.vars['--haow-font-p'], 'var(--haow-latin), var(--haow-zh-body)')
  assert.equal(c.vars['--haow-p-color'], 'var(--dsw-alias-label-primary)')
  assert.equal(c.vars['--haow-hr-color'], 'var(--dsw-alias-link)')
  assert.equal(c.vars['--haow-hr-style'], 'solid')
  assert.equal(c.vars['--haow-link-decoration'], 'none')
  assert.equal(c.vars['--haow-blockMath-align'], 'center')
  assert.equal(c.vars['--haow-table-stripe'], 'var(--dsw-alias-markdown-inline-code)')
  // Numbers clamp on the schema's own range grid, still safe CSS lengths.
  assert.equal(c.vars['--haow-p-before'], '0')
  assert.equal(c.vars['--haow-p-indent'], '8em')
  assert.equal(c.vars['--haow-hr-thickness'], '8px')
  assert.equal(c.vars['--haow-codeBlock-padding'], '16px')
  assert.equal(c.vars['--haow-p-weight'], 'var(--haow-weight)')
  assert.equal(c.vars['--haow-p-align'], 'start')
  assert.equal(c.vars['--haow-codeBlock-bg'], 'var(--dsw-alias-markdown-code-block)')
  assert.equal(c.vars['--haow-image-max-width'], '100%')
})

test('base switches control scope, width, responsive size and included sheets', () => {
  const sheet = render({})
  const roots = text => text.match(/^body :is\((.+)\) \{$/m)?.[1] ?? ''
  assert.ok(roots(sheet).includes('.haow-settings .haow-sample > article'))
  assert.ok(roots(sheet).includes('[data-document-markdown] > .GRA1Wq_markdown'))
  assert.ok(roots(sheet).includes('[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"]) .GRA1Wq_markdown:not([data-markdown-variant], [data-turn-process-inline] *)'))
  assert.ok(!roots(sheet).includes('__PROSE__'))

  const noPreview = render({ 'base.preview': false })
  assert.ok(!noPreview.includes('[data-document-markdown]'))
  assert.ok(roots(noPreview).includes('.haow-settings .haow-sample > article'))

  const noA2ui = render({ 'base.a2ui': false })
  assert.ok(!noA2ui.includes('--a2ui-font-family-title') && !noA2ui.includes('--a2ui-accent:') && !noA2ui.includes('& .a2ui-card > section'))
  assert.ok(noA2ui.includes(sheets.settings) && noA2ui.includes(sheets.editor))
  assert.ok(sheet.includes('--a2ui-font-family-title') && sheet.includes(sheets.a2ui))

  assert.equal(val(sheet, 'size'), 'calc(var(--haow-base) * 0.9)')
  assert.equal(val(render({ 'base.responsive': false, 'base.size': 17.5 }), 'size'), '17.5px')
  assert.equal(val(render({ 'base.size': 22 }), 'size'), 'calc(var(--haow-base) * 1.1)')
  // New installs follow the DSH column; the cap only applies when requested.
  assert.equal(val(sheet, 'measure'), 'none')
  assert.equal(val(sheet, 'width'), '43em')
  const capped = collect(render({ 'base.fullWidth': false, 'base.width': 52 }))
  assert.equal(capped.vars['--haow-width'], '52em')
  assert.equal(capped.vars['--haow-measure'], 'var(--haow-width)')
  assert.equal(val(render({ 'base.fullWidth': false }), 'measure'), 'var(--haow-width)')
  // Changing width is visible in the generated variables even while uncapped.
  assert.notEqual(val(render({ 'base.width': 60 }), 'width'), val(sheet, 'width'))

  // Composite contract: reading + settings + editor, and A2UI only when enabled.
  const synthetic = stylesheet(lightStyle(), { reading: '__PROSE__{--x:1}', settings: '/*settings*/', editor: '/*editor*/', a2ui: '/*a2ui*/' })
  assert.ok(synthetic.includes('{--x:1}') && synthetic.includes('body :is(') && !synthetic.includes('__PROSE__'))
  assert.ok(synthetic.indexOf('/*settings*/') < synthetic.indexOf('/*editor*/') && synthetic.indexOf('/*editor*/') < synthetic.indexOf('/*a2ui*/'))
  const noEditor = stylesheet(lightStyle(), { reading: '/*reading*/', settings: '', editor: undefined, a2ui: '/*a2ui*/' })
  assert.ok(noEditor.includes('/*a2ui*/') && !noEditor.includes('undefined'))
  assert.doesNotThrow(() => stylesheet(lightStyle(), undefined))
  assert.equal(stylesheet(lightStyle(), { a2ui: '/*a2ui*/' }).includes('/*a2ui*/'), true)
})

test('day and night are rendered independently from the supplied single-mode style', () => {
  const light = stylesheet(make({ 'p.color': '#112233', 'base.size': 20 }, 'light'), sheets)
  const dark = stylesheet(make({ 'p.color': '#aabbcc', 'base.size': 22 }, 'dark'), sheets)
  assert.equal(val(light, 'p-color'), '#112233')
  assert.equal(val(dark, 'p-color'), '#aabbcc')
  assert.ok(!light.includes('#aabbcc'))
  assert.ok(!dark.includes('#112233'))
  assert.equal(val(light, 'size'), 'calc(var(--haow-base) * 1)')
  assert.equal(val(dark, 'size'), 'calc(var(--haow-base) * 1.1)')
  // Both originals rely on theme tokens, so both default sheets stay token-driven.
  const lightDefault = stylesheet(lightStyle(), sheets)
  const darkDefault = stylesheet(darkStyle(), sheets)
  assert.equal(val(lightDefault, 'p-color'), val(darkDefault, 'p-color'))
  assert.ok(!lightDefault.includes('--dsw-alias-bg-base:') || sheets.reading.includes('--dsw-alias-bg-base'))
})

test('reading and a2ui sheets actually consume every generated variable through safe selectors', () => {
  const { vars, block, lines, outside } = collect(render({}))
  assert.ok(Object.keys(vars).length > 100)
  for (const name of Object.keys(vars)) {
    const others = outside + '\n' + lines.filter(line => !line.trim().startsWith(`${name}:`)).join('\n')
    assert.match(others, new RegExp(`var\\(${name}[,)\\s]`), `${name} is generated but never consumed by a rule or another variable`)
  }
  const reading = sheets.reading
  const a2ui = sheets.a2ui
  // No external CSS resources in the theme-authored sources or generated block.
  for (const source of [reading, a2ui, block]) {
    assert.doesNotMatch(source, /url\(|@import\b|https?:\/\//)
  }
  for (const needle of ['--haow-font-p', '--haow-p-size', '--haow-p-leading', '--haow-p-weight', '--haow-p-indent', '--haow-p-before',
    '--haow-p-after', '--haow-p-align', '--haow-p-color', '--haow-font-quote', '--haow-quote-before', '--haow-quote-after',
    '--haow-quote-border', '--haow-note-border', '--haow-font-list', '--haow-list-size', '--haow-li-size', '--haow-li-leading',
    '--haow-li-before', '--haow-li-after', '--haow-font-li', '--haow-font-h1', '--haow-h1-weight', '--haow-h1-color', '--haow-h6-after',
    '--haow-font-th', '--haow-th-size', '--haow-th-leading', '--haow-th-weight', '--haow-th-padding', '--haow-th-color', '--haow-th-bg',
    '--haow-font-td', '--haow-td-size', '--haow-td-leading', '--haow-td-weight', '--haow-td-padding', '--haow-td-color',
    '--haow-table-border', '--haow-table-stripe', '--haow-table-before', '--haow-table-after',
    '--haow-font-inlineCode', '--haow-inlineCode-size', '--haow-inlineCode-leading', '--haow-inlineCode-bg', '--haow-inlineCode-color',
    '--haow-font-tableCode', '--haow-tableCode-size', '--haow-tableCode-leading', '--haow-tableCode-bg', '--haow-tableCode-color',
    '--haow-font-codeBlock', '--haow-codeBlock-size', '--haow-codeBlock-leading', '--haow-codeBlock-before', '--haow-codeBlock-after',
    '--haow-codeBlock-padding', '--haow-codeBlock-color', '--haow-codeBlock-bg', '--haow-codeBlock-border',
    '--haow-inlineMath-size', '--haow-inlineMath-color', '--haow-math-inlineMath-zh', '--haow-math-inlineMath-latin',
    '--haow-blockMath-size', '--haow-blockMath-before', '--haow-blockMath-after', '--haow-blockMath-color', '--haow-blockMath-align',
    '--haow-math-blockMath-zh', '--haow-math-blockMath-latin', '--haow-math-serif',
    '--haow-hr-thickness', '--haow-hr-style', '--haow-hr-color', '--haow-hr-before', '--haow-hr-after',
    '--haow-link-color', '--haow-link-decoration', '--haow-strong-color', '--haow-em-color', '--haow-font-strong', '--haow-font-em',
    '--haow-image-max-width', '--haow-image-radius', '--haow-image-gap', '--haow-image-before', '--haow-image-after',
    '--haow-font-user', '--haow-user-size', '--haow-user-leading', '--haow-font-thinking', '--haow-thinking-size',
    '--haow-thinking-leading', '--haow-thinking-color', '--haow-weight', '--haow-leading', '--haow-width', '--haow-measure']) {
    assert.ok(reading.includes(`var(${needle}`), `${needle} must be consumed in reading.css`)
  }
  for (const needle of ['--haow-a2ui-title-font', '--haow-a2ui-body-font', '--haow-a2ui-code-font', '--haow-a2ui-leading',
    '--haow-a2ui-accent', '--haow-a2ui-brand']) {
    assert.ok(a2ui.includes(`var(${needle}`), `${needle} must be consumed in a2ui.css`)
  }
  // A2UI accent maps to all three host accent variables; controls stay native.
  assert.ok(a2ui.includes('--a2ui-accent: var(--haow-a2ui-accent'))
  assert.ok(a2ui.includes('--a2ui-brand: var(--haow-a2ui-brand'))
  assert.ok(a2ui.includes('--a2ui-color-primary: var(--haow-a2ui-brand'))
  assert.ok(a2ui.includes("& .a2ui-text:not(button *, [role='button'] *, label *) > :is(p,section)"))
  assert.ok(a2ui.includes('& :is(button, input, select, textarea) { font-family: var(--dsw-font-family) }'))
  assert.ok(a2ui.includes('line-height: var(--haow-a2ui-leading'))
  // Reading scope: only theme variables, @font-face and the two outer chat hooks live outside the prose root.
  assert.equal(reading.split('__PROSE__').length, 2)
  assert.ok(reading.includes('body [data-message-bubble]'))
  assert.ok(reading.includes("body [data-chat-flow-kind='assistant-step'] [data-markdown-variant='compact']"))
  // Spacing: body-em margins, adjacent collapse (no summed before + after), first/last reset.
  assert.ok(reading.includes('margin-block: calc(var(--haow-size) * var(--haow-p-before, .8)) calc(var(--haow-size) * var(--haow-p-after, .8))'))
  assert.ok(reading.includes('margin-block: calc(var(--haow-size) * var(--haow-h1-before, 1.25)) calc(var(--haow-size) * var(--haow-h1-after, 1.2))'))
  assert.ok(reading.includes('margin-block: calc(var(--haow-size) * var(--haow-image-before, .8)) calc(var(--haow-size) * var(--haow-image-after, .8))'))
  assert.doesNotMatch(reading, /var\(--haow-[A-Za-z0-9-]+-(?:before|after)[^;\n]*\+\s*var\(--haow-/)
  assert.ok(reading.includes('& > :first-child { margin-top: 0 !important }'))
  assert.ok(reading.includes('& > :last-child { margin-bottom: 0 !important }'))
  assert.ok(reading.includes('& blockquote > :first-child { margin-top: 0 !important }'))
  // Real delegated fences use GRA1Wq_fenceSeat; plain .fenceSeat remains for the sample.
  assert.ok(reading.includes('& :is(.fenceSeat, .GRA1Wq_fenceSeat) { margin-block: 0 }'))
  // Tables: margins on the wrapper or bare root table, never inner tables; metrics only on cells.
  assert.ok(reading.includes('& :where(div):has(> table:not(.a2ui-surface *))'))
  assert.ok(reading.includes('& > table:not(.a2ui-surface *)'))
  const tableSection = reading.slice(reading.indexOf('& table:not(.a2ui-surface *) {'), reading.indexOf('/* A bare <table>'))
  assert.ok(tableSection.includes('var(--haow-th-size'))
  assert.ok(tableSection.includes('var(--haow-td-size'))
  assert.ok(tableSection.includes('font-weight: var(--haow-th-weight'))
  assert.ok(tableSection.includes('padding: var(--haow-th-padding'))
  assert.ok(tableSection.includes('padding: var(--haow-td-padding'))
  assert.ok(!/font-size:\s*var\(--haow-table/.test(tableSection))
  assert.ok(!/line-height:\s*var\(--haow-table/.test(tableSection))
  assert.ok(reading.includes('& th {\n      font-family: var(--haow-font-th'))
  assert.ok(reading.includes('& td {\n      font-family: var(--haow-font-td'))
  // Code: copy banner keeps host UI font; diff fences are excluded from the padding override.
  // Real CodeCard toolbar headers keep their own layout; only the sample gets a themed banner.
  assert.ok(reading.includes('& [data-code-block-banner] { font-family: var(--dsw-font-family) }'))
  assert.ok(!reading.includes('& [data-code-block-banner] {\n      padding'))
  assert.ok(reading.includes('.haow-settings .haow-sample > article .md-code-block > [data-code-block-banner] {'))
  // The live sample has no host .block CSS: the theme repeats the host's block surface.
  assert.ok(reading.includes('background: var(--dsl-code-block-background);'))
  assert.ok(reading.includes('border-radius: var(--dsl-code-block-border-radius);'))
  assert.ok(reading.includes("& .md-code-block:not([class*='diffFence']):not(:has([class*='diffLine'])) [data-code-block-content] > pre"))
  assert.ok(reading.includes('padding: var(--haow-codeBlock-padding, 16px)'))
  assert.ok(!reading.includes('diffAdd') && !reading.includes('diffDel'))
  assert.ok(reading.includes('--shiki-token-constant: var(--haow-number)'))
  // Math: annotations only, never math glyph font families.
  assert.ok(reading.includes('& .katex .cjk_fallback { font-family: var(--haow-math-inlineMath-zh'))
  assert.ok(reading.includes('& .katex :is(.mord.text, .text) { font-family: var(--haow-math-inlineMath-latin'))
  assert.ok(reading.includes('& .katex-display .cjk_fallback { font-family: var(--haow-math-blockMath-zh'))
  assert.ok(reading.includes('& .katex-display :is(.mord.text, .text) { font-family: var(--haow-math-blockMath-latin'))
  const katexRule = reading.match(/& \.katex \{([^}]*)\}/)?.[1] ?? ''
  assert.ok(katexRule.includes('font-size: var(--haow-inlineMath-size'))
  assert.ok(!katexRule.includes('font-family'))
  const displayRule = reading.match(/& \.katex-display \{([^}]*)\}/)?.[1] ?? ''
  assert.ok(displayRule.includes('text-align: var(--haow-blockMath-align'))
  assert.ok(displayRule.includes('overflow-x: auto'))
  assert.ok(!displayRule.includes('font-family'))
  assert.ok(reading.includes('& .katex-display > .katex {'))
  // Images: compiled GRA1Wq_ names plus plain sample names, constrained to img/button.
  const flat = reading.replace(/\s+/g, ' ')
  assert.ok(flat.includes('& img:is(.image, .GRA1Wq_image) { max-width: var(--haow-image-max-width, 100%); border-radius: var(--haow-image-radius, 12px); }'))
  assert.ok(flat.includes('& button:is(.imageButton, .GRA1Wq_imageButton) img:is(.image, .GRA1Wq_image) { max-width: min(var(--haow-image-max-width, 100%), 640px); }'))
  assert.ok(!reading.includes('& .imageButton .image'))
  assert.ok(flat.includes('& p:has(> :is( img:is(.image, .GRA1Wq_image), button:is(.imageButton, .GRA1Wq_imageButton) )):not(:has(> :not(:is( img:is(.image, .GRA1Wq_image), button:is(.imageButton, .GRA1Wq_imageButton) )))) {'))
  assert.ok(reading.includes('--dsl-markdown-image-half-gap: var(--haow-image-gap, .4em)'))
  // Link decoration keeps hover behaviour from the host when underlines are off.
  assert.ok(reading.includes('& a:not(:hover, :focus) { text-decoration: var(--haow-link-decoration, none) }'))
  // Strong inherits inside headings; heading code keeps heading size.
  assert.ok(reading.includes('& :is(h1, h2, h3, h4, h5, h6) strong { font-weight: inherit }'))
  assert.ok(reading.includes('& :is(h1, h2, h3, h4, h5, h6) code:not(.a2ui-surface *) { font-size: inherit !important }'))
})

test('real DSH compiled Markdown class names are targeted alongside the plain sample names', () => {
  const reading = sheets.reading
  const flat = reading.replace(/\s+/g, ' ')
  // Verified against the installed DSH bundle:
  //   MarkdownText.module.css -> GRA1Wq_* (markdown, compact, fenceSeat, image, imageButton, tableScroll, tableFill)
  //   CodeBlock.module.css    -> AhNOcG_* (diffFence, diffLine, card)
  const compiled = {
    markdown: 'GRA1Wq_markdown', fenceSeat: 'GRA1Wq_fenceSeat', image: 'GRA1Wq_image',
    imageButton: 'GRA1Wq_imageButton', tableScroll: 'GRA1Wq_tableScroll', tableFill: 'GRA1Wq_tableFill',
  }
  // The prose roots (generated by typography.js, injected into __PROSE__) already used the compiled module class;
  // reasoning keeps using the stable data attribute.
  const baseSheet = render({})
  assert.ok(baseSheet.includes(`.${compiled.markdown}:not([data-markdown-variant], [data-turn-process-inline] *)`))
  assert.ok(baseSheet.includes(`[data-document-markdown] > .${compiled.markdown}`))
  assert.ok(reading.includes("[data-markdown-variant='compact']"))

  // Fence wrapper: the compiled name and the plain sample name both own outer code/math spacing.
  assert.ok(reading.includes(`& :is(.fenceSeat, .${compiled.fenceSeat}) { margin-block: 0 }`))
  assert.ok(reading.includes(`& :is(.fenceSeat, .${compiled.fenceSeat}):has(.md-code-block) {`))
  assert.ok(reading.includes(`& :is(.fenceSeat, .${compiled.fenceSeat}):has(.katex-display) {`))
  assert.ok(reading.includes(`& :is(.fenceSeat, .${compiled.fenceSeat}) :is(.md-code-block, .katex-display) { margin-block: 0 }`))
  const wrapperStart = reading.indexOf(`& :is(.fenceSeat, .${compiled.fenceSeat}) { margin-block: 0 }`)
  const wrapperEnd = reading.indexOf('/* ----- formulas', wrapperStart)
  const wrapperBlock = reading.slice(wrapperStart, wrapperEnd)
  // Wrapper owns codeBlock.* and blockMath.*; it is not left on the host's fixed 16px/11px margins.
  assert.ok(wrapperBlock.includes('var(--haow-codeBlock-before, .75)'))
  assert.ok(wrapperBlock.includes('var(--haow-codeBlock-after, .75)'))
  assert.ok(wrapperBlock.includes('var(--haow-blockMath-before, .1)'))
  assert.ok(wrapperBlock.includes('var(--haow-blockMath-after, .1)'))
  assert.ok(flat.includes(`:has(.katex-display) { margin-block: calc(var(--haow-size) * var(--haow-blockMath-before, .1)) calc(var(--haow-size) * var(--haow-blockMath-after, .1)); }`))
  assert.ok(wrapperBlock.includes('margin-block: 0 }'))
  // The wrapper is a direct child of the prose root, so the existing root edge resets cover it.
  assert.ok(reading.includes('& > :first-child { margin-top: 0 !important }'))
  assert.ok(reading.includes('& > :last-child { margin-bottom: 0 !important }'))
  assert.ok(!reading.includes('& > .fenceSeat:first-child'))
  // No stale plain-only class selector remains for any compiled Markdown module name.
  assert.doesNotMatch(reading, /& \.(?:image|imageButton|fenceSeat)(?=[\s.{:])/)

  // Images: both compiled names on constrained <img>/<button> elements plus the plain sample names.
  assert.ok(flat.includes(`& img:is(.image, .${compiled.image}) { max-width: var(--haow-image-max-width, 100%); border-radius: var(--haow-image-radius, 12px); }`))
  assert.ok(flat.includes(`& button:is(.imageButton, .${compiled.imageButton}) img:is(.image, .${compiled.image}) { max-width: min(var(--haow-image-max-width, 100%), 640px); }`))
  assert.ok(!reading.includes('& .imageButton .image'))
  // Photo paragraphs allow only img/button image carriers as element children (text nodes are invisible to CSS).
  assert.ok(flat.includes(`& p:has(> :is( img:is(.image, .${compiled.image}), button:is(.imageButton, .${compiled.imageButton}) )):not(:has(> :not(:is( img:is(.image, .${compiled.image}), button:is(.imageButton, .${compiled.imageButton}) )))) {`))
  assert.ok((reading.match(/img:is\(\.image, \.GRA1Wq_image\)/g) || []).length >= 4)
  // Nested :has() is invalid CSS: the image paragraph guards must not put :has() inside :has().
  assert.ok(!reading.includes('a:has('))
  const photoRule = flat.match(/& p:has\(> :is\([^{]+/) || ['']
  assert.equal((photoRule[0].match(/:has\(/g) || []).length, 2, 'photo rule uses only the outer :has and the guarded :not(:has)')

  // Tables: DSH's compiled wrapper is still a div, so the semantic wrapper rule covers GRA1Wq_tableScroll/tableFill.
  assert.ok(reading.includes('& :where(div):has(> table:not(.a2ui-surface *))'))
  assert.ok(reading.includes('& > table:not(.a2ui-surface *)'))
  assert.ok(!reading.includes(`.${compiled.tableScroll}`) && !reading.includes(`.${compiled.tableFill}`))

  // CodeBlock's CSS-module prefix is AhNOcG_: substring guards match the compiled diff classes.
  assert.ok(reading.includes("[class*='diffFence']"))
  assert.ok(reading.includes("[class*='diffLine']"))
  assert.ok('AhNOcG_diffFence'.includes('diffFence') && 'AhNOcG_diffLine'.includes('diffLine'))

  // The rendered sheet keeps those real selectors and carries live spacing variables into them.
  const sheet = render({ 'image.before': 1.2, 'image.after': 0.3, 'codeBlock.before': 1.5, 'codeBlock.after': 1.1, 'blockMath.before': 0.4, 'blockMath.after': 0.6 })
  assert.ok(sheet.includes('img:is(.image, .GRA1Wq_image)'))
  assert.ok(sheet.includes(':is(.fenceSeat, .GRA1Wq_fenceSeat):has(.katex-display)'))
  assert.doesNotMatch(sheet, /undefined|NaN|\[object Object\]|__PROSE__/)
})
