// Haow v0.2 typography engine. Turns one validated single-mode style into CSS.
//
// Pure string generation: no DOM, no storage, no network, no module-level
// browser globals. Effective values come from schema.effectiveValue(), which
// cleans every value and keeps explicit zero/false distinct from inheritance.
// This module never interpolates a user-supplied CSS fragment: numbers are
// finite schema numbers, colors are schema-validated hex, font families are
// schema-validated names re-quoted with JSON.stringify, selects are whitelisted.
import { effectiveValue } from './schema.js'

const tpFontPattern = /^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} _.\-+@()'&]*$/u
const tpColorPattern = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/
const tpNativeMono = 'var(--ds-font-family-code, var(--dsw-font-family-mono, monospace))'
const tpNativeText = 'var(--dsw-font-family)'

const tpText = (style, path) => {
  const value = effectiveValue(style, path)
  return typeof value === 'string' ? value : ''
}
const tpNumber = (style, path) => {
  const value = effectiveValue(style, path)
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
const tpBool = (style, path) => effectiveValue(style, path) === true
const tpFont = (style, path) => {
  const value = tpText(style, path)
  return tpFontPattern.test(value) ? value : ''
}
const tpColor = (style, path, fallback) => {
  const value = tpText(style, path).trim().toLowerCase()
  return tpColorPattern.test(value) ? value : fallback
}
const tpSelect = (style, path, options, fallback) => {
  const value = tpText(style, path)
  return options.includes(value) ? value : fallback
}
const tpWeightValues = ['auto', '100', '200', '300', '400', '500', '600', '700', '800', '900']
// 'auto' keeps the first edition's original weight for that block; a numeric
// choice becomes the CSS font-weight directly.
const tpWeight = (style, path, autoValue) => {
  const value = tpSelect(style, path, tpWeightValues, 'auto')
  return value === 'auto' ? autoValue : value
}
const tpHas = (style, path) => Boolean(style && typeof style.values === 'object' && style.values !== null
  && Object.prototype.hasOwnProperty.call(style.values, path))

// ----- font-family stacks -------------------------------------------------
// A '' slot keeps the first edition's Haow stack for that role. A local family
// override is placed in front of that role's stack, so missing glyphs still
// fall back to the original pairing. base.fonts=false switches every slot,
// including overrides and A2UI, to the host font.

const tpZhStack = (override, fallbackVar) =>
  override ? `${JSON.stringify(override)}, var(${fallbackVar})` : `var(${fallbackVar})`
const tpLatinStack = override =>
  override ? `${JSON.stringify(override)}, var(--haow-latin)` : 'var(--haow-latin)'

function tpPairFont(zhOverride, zhVar, latinOverride, haoFonts) {
  if (!haoFonts) return tpNativeText
  return `${tpLatinStack(latinOverride)}, ${tpZhStack(zhOverride, zhVar)}`
}

function tpMonoFont(override, haoFonts) {
  if (!haoFonts) return tpNativeMono
  return override ? `${JSON.stringify(override)}, var(--haow-mono)` : 'var(--haow-mono)'
}

// ----- lengths ------------------------------------------------------------

// Block-level size: fixed px wins over a multiple of the resolved body size.
function tpBlockLength(style, id) {
  const px = tpNumber(style, `${id}.px`)
  if (px > 0) return `${px}px`
  return `calc(var(--haow-size) * ${tpNumber(style, `${id}.size`)})`
}

// Inline code / table code scale with the text around them (em); px fixes them.
function tpRelativeLength(style, id) {
  const px = tpNumber(style, `${id}.px`)
  if (px > 0) return `${px}px`
  return `${tpNumber(style, `${id}.size`)}em`
}

// Inline math and list items live inside surrounding text: default size 1 must
// inherit that surrounding size, so express the multiplier against 1em.
function tpEmLength(style, id) {
  const px = tpNumber(style, `${id}.px`)
  if (px > 0) return `${px}px`
  return `calc(1em * ${tpNumber(style, `${id}.size`)})`
}

// KaTeX typesets at 1.21em by default. A formula size of 1 must reproduce that
// first-edition rendering instead of shrinking math by replacing KaTeX's own
// font-size, so multiplier values carry KaTeX's 1.21 base factor. A fixed px
// choice is emitted as-is on the formula container.
const tpKATEX_BASE = 1.21
function tpMathLength(style, id) {
  const px = tpNumber(style, `${id}.px`)
  if (px > 0) return `${px}px`
  const scale = Math.round(tpNumber(style, `${id}.size`) * tpKATEX_BASE * 1e6) / 1e6
  return id === 'inlineMath' ? `calc(1em * ${scale})` : `calc(var(--haow-size) * ${scale})`
}

// The shared prose roots (kept identical to the first edition's scope).
const tpRoots = [
  '[data-chat-flow-kind="assistant-step"]:not([data-chat-group-part="reasoning"]) .GRA1Wq_markdown:not([data-markdown-variant], [data-turn-process-inline] *)',
  '.haow-settings .haow-sample > article',
]

/**
 * Build the stylesheet for one validated style in its own mode.
 * @param {object} style validated single-mode style ({version:2,id,name,mode,values}).
 * @param {{reading?:string,settings?:string,a2ui?:string,editor?:string}} css raw source sheets.
 * @returns {string} complete CSS for the active mode: reading typography, live
 *   sample, settings panel, editor and (when enabled) A2UI enhancement.
 */
export function stylesheet(style, css = {}) {
  const source = css && typeof css === 'object' ? css : {}
  const sheets = {
    reading: typeof source.reading === 'string' ? source.reading : '',
    settings: typeof source.settings === 'string' ? source.settings : '',
    a2ui: typeof source.a2ui === 'string' ? source.a2ui : '',
    editor: typeof source.editor === 'string' ? source.editor : '',
  }
  const vars = []
  const set = (name, value) => { vars.push(`  --haow-${name}: ${value};`) }

  const haoFonts = tpBool(style, 'base.fonts')
  const responsive = tpBool(style, 'base.responsive')
  const fullWidth = tpBool(style, 'base.fullWidth')
  const preview = tpBool(style, 'base.preview')
  const enhanced = tpBool(style, 'base.a2ui')

  // ----- base scale & measure -----
  const baseSize = tpNumber(style, 'base.size')
  const ratio = Math.round((baseSize / 20) * 1e6) / 1e6
  set('size', responsive ? `calc(var(--haow-base) * ${ratio})` : `${baseSize}px`)
  set('leading', tpNumber(style, 'base.lineHeight'))
  const width = tpNumber(style, 'base.width')
  set('width', `${width}em`)
  // Full width follows DSH's own column. A cap only applies when requested.
  set('measure', fullWidth ? 'none' : 'var(--haow-width)')

  // ----- fonts -----
  const roleFonts = [
    ['p', '--haow-zh-body'],
    ['quote', '--haow-zh-body'],
    ['list', '--haow-zh-body'],
    ['h1', '--haow-zh-song'],
    ['h2', '--haow-zh-hei'],
    ['h3', '--haow-zh-kai'],
    ['h4', '--haow-zh-body'],
    ['h5', '--haow-zh-body'],
    ['h6', '--haow-zh-body'],
    ['th', '--haow-zh-hei'],
    ['td', '--haow-zh-body'],
    ['user', '--haow-zh-body'],
    ['thinking', '--haow-zh-body'],
  ]
  for (const [id, zhVar] of roleFonts) {
    set(`font-${id}`, tpPairFont(tpFont(style, `${id}.zhFont`), zhVar, tpFont(style, `${id}.latinFont`), haoFonts))
  }
  // Lists cascade into their items: a list-level family applies unless the item
  // overrides it; the item's own family stack stays independently selectable.
  const listZh = tpFont(style, 'list.zhFont')
  const listLatin = tpFont(style, 'list.latinFont')
  set('font-li', tpPairFont(tpFont(style, 'li.zhFont') || listZh, '--haow-zh-body',
    tpFont(style, 'li.latinFont') || listLatin, haoFonts))

  // Strong text keeps the first edition's inheritance unless overridden.
  const strongZh = tpFont(style, 'strong.zhFont')
  const strongLatin = tpFont(style, 'strong.latinFont')
  set('font-strong', !haoFonts || (!strongZh && !strongLatin)
    ? 'inherit'
    : tpPairFont(strongZh, '--haow-zh-body', strongLatin, true))

  // Emphasis keeps the first edition's Kai stack unless overridden.
  set('font-em', tpPairFont(tpFont(style, 'em.zhFont'), '--haow-zh-kai', tpFont(style, 'em.latinFont'), haoFonts))

  // Formulas: the Chinese fallback and the Latin text-mode annotation are
  // separate slots; math symbols themselves keep the KaTeX/MathJax glyphs.
  for (const id of ['inlineMath', 'blockMath']) {
    const zhOverride = tpFont(style, `${id}.zhFont`)
    const latinOverride = tpFont(style, `${id}.latinFont`)
    set(`math-${id}-zh`, haoFonts ? tpZhStack(zhOverride, '--haow-zh-body') : tpNativeText)
    set(`math-${id}-latin`, !haoFonts || !latinOverride
      ? 'inherit'
      : `${JSON.stringify(latinOverride)}, var(--haow-latin), var(--haow-zh-body)`)
  }
  set('math-serif', haoFonts ? 'var(--haow-body)' : tpNativeText)

  for (const id of ['inlineCode', 'tableCode', 'codeBlock']) {
    set(`font-${id}`, tpMonoFont(tpFont(style, `${id}.font`), haoFonts))
  }

  // A2UI card roles keep their own slots; the card body stays on the Haow body
  // pairing by default and the card title on the Hei pairing.
  const a2Title = tpFont(style, 'a2ui.titleFont')
  const a2Body = tpFont(style, 'a2ui.bodyFont')
  const a2Code = tpFont(style, 'a2ui.codeFont')
  set('a2ui-title-font', haoFonts
    ? (a2Title ? `${JSON.stringify(a2Title)}, var(--haow-hei)` : 'var(--haow-hei)')
    : tpNativeText)
  set('a2ui-body-font', haoFonts
    ? (a2Body ? `${JSON.stringify(a2Body)}, var(--haow-body)` : 'var(--haow-body)')
    : tpNativeText)
  set('a2ui-code-font', tpMonoFont(a2Code, haoFonts))
  set('a2ui-leading', tpNumber(style, 'a2ui.lineHeight'))
  const a2Accent = tpColor(style, 'a2ui.accent', '')
  set('a2ui-accent', a2Accent || 'var(--dsw-alias-state-business-primary)')
  set('a2ui-brand', a2Accent || 'var(--dsw-alias-brand-primary)')

  // ----- paragraphs -----
  set('p-size', tpBlockLength(style, 'p'))
  set('p-leading', tpNumber(style, 'p.lineHeight'))
  set('p-before', tpNumber(style, 'p.before'))
  set('p-after', tpNumber(style, 'p.after'))
  set('p-align', tpSelect(style, 'p.align', ['start', 'justify'], 'start'))
  set('p-color', tpColor(style, 'p.color', 'var(--dsw-alias-label-primary)'))
  set('p-weight', tpWeight(style, 'p.weight', 'var(--haow-weight)'))
  set('p-indent', `${tpNumber(style, 'p.indent')}em`)

  // ----- blockquotes -----
  set('quote-size', tpBlockLength(style, 'quote'))
  set('quote-leading', tpNumber(style, 'quote.lineHeight'))
  set('quote-before', tpNumber(style, 'quote.before'))
  set('quote-after', tpNumber(style, 'quote.after'))
  set('quote-color', tpColor(style, 'quote.color', 'var(--dsw-alias-label-secondary)'))
  const quoteBorder = tpColor(style, 'quote.borderColor', '')
  set('quote-border', quoteBorder || 'var(--haow-quote)')
  // A note callout keeps its own default accent unless the quote border is set.
  set('note-border', quoteBorder || 'var(--haow-note)')

  // ----- lists & items -----
  set('list-size', tpBlockLength(style, 'list'))
  set('list-leading', tpNumber(style, 'list.lineHeight'))
  set('list-before', tpNumber(style, 'list.before'))
  set('list-after', tpNumber(style, 'list.after'))
  set('li-size', tpEmLength(style, 'li'))
  // The item's own line height wins; an untouched item follows its list, which
  // itself inherits base.lineHeight until edited.
  set('li-leading', tpHas(style, 'li.lineHeight') ? tpNumber(style, 'li.lineHeight') : tpNumber(style, 'list.lineHeight'))
  set('li-before', tpNumber(style, 'li.before'))
  set('li-after', tpNumber(style, 'li.after'))

  // ----- headings -----
  for (const id of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
    set(`${id}-size`, tpBlockLength(style, id))
    set(`${id}-leading`, tpNumber(style, `${id}.lineHeight`))
    set(`${id}-before`, tpNumber(style, `${id}.before`))
    set(`${id}-after`, tpNumber(style, `${id}.after`))
    set(`${id}-color`, tpColor(style, `${id}.color`, 'var(--dsw-alias-label-primary)'))
    set(`${id}-weight`, tpWeight(style, `${id}.weight`, id === 'h1' ? '900' : '700'))
  }

  // ----- tables -----
  // table.size / px / lineHeight / fonts flow into th and td through
  // effectiveValue; only the cells carry font metrics, so nothing is scaled
  // twice. A th/td override changes that cell kind alone.
  set('table-border', tpColor(style, 'table.borderColor', 'var(--dsw-alias-border-l2)'))
  set('table-stripe', tpBool(style, 'table.stripe') ? 'var(--dsw-alias-markdown-inline-code)' : 'transparent')
  set('table-before', tpNumber(style, 'table.before'))
  set('table-after', tpNumber(style, 'table.after'))
  for (const id of ['th', 'td']) {
    set(`${id}-size`, tpBlockLength(style, id))
    set(`${id}-leading`, tpNumber(style, `${id}.lineHeight`))
    set(`${id}-weight`, tpWeight(style, `${id}.weight`, id === 'th' ? '700' : 'var(--haow-weight)'))
    set(`${id}-padding`, `${tpNumber(style, `${id}.paddingY`)}px ${tpNumber(style, `${id}.paddingX`)}px`)
  }
  set('th-color', tpColor(style, 'th.color', 'var(--dsw-alias-label-primary)'))
  set('th-bg', tpColor(style, 'th.background', 'var(--dsw-alias-markdown-inline-code)'))
  set('td-color', tpColor(style, 'td.color', 'var(--dsw-alias-label-primary)'))

  // ----- code -----
  set('inlineCode-size', tpRelativeLength(style, 'inlineCode'))
  set('inlineCode-leading', tpNumber(style, 'inlineCode.lineHeight'))
  set('inlineCode-color', tpColor(style, 'inlineCode.color', 'var(--dsw-alias-label-primary)'))
  set('inlineCode-bg', tpColor(style, 'inlineCode.background', 'var(--dsw-alias-markdown-inline-code)'))

  set('tableCode-size', tpRelativeLength(style, 'tableCode'))
  set('tableCode-leading', tpNumber(style, 'tableCode.lineHeight'))
  set('tableCode-color', tpColor(style, 'tableCode.color', 'var(--dsw-alias-label-primary)'))
  set('tableCode-bg', tpColor(style, 'tableCode.background', 'var(--dsw-alias-markdown-inline-code)'))

  set('codeBlock-size', tpBlockLength(style, 'codeBlock'))
  set('codeBlock-leading', tpNumber(style, 'codeBlock.lineHeight'))
  set('codeBlock-before', tpNumber(style, 'codeBlock.before'))
  set('codeBlock-after', tpNumber(style, 'codeBlock.after'))
  set('codeBlock-padding', `${tpNumber(style, 'codeBlock.padding')}px`)
  set('codeBlock-color', tpColor(style, 'codeBlock.color', 'var(--dsw-alias-label-primary)'))
  set('codeBlock-bg', tpColor(style, 'codeBlock.background', 'var(--dsw-alias-markdown-code-block)'))
  set('codeBlock-border', tpColor(style, 'codeBlock.borderColor', 'var(--dsw-alias-border-l2)'))

  // ----- formulas -----
  set('inlineMath-size', tpMathLength(style, 'inlineMath'))
  set('inlineMath-color', tpColor(style, 'inlineMath.color', 'inherit'))
  set('blockMath-size', tpMathLength(style, 'blockMath'))
  set('blockMath-before', tpNumber(style, 'blockMath.before'))
  set('blockMath-after', tpNumber(style, 'blockMath.after'))
  set('blockMath-align', tpSelect(style, 'blockMath.align', ['start', 'center', 'end'], 'center'))
  set('blockMath-color', tpColor(style, 'blockMath.color', 'inherit'))

  // ----- divider, links, emphasis, images -----
  set('hr-thickness', `${tpNumber(style, 'hr.thickness')}px`)
  set('hr-style', tpSelect(style, 'hr.style', ['solid', 'dashed', 'dotted'], 'solid'))
  set('hr-color', tpColor(style, 'hr.color', 'var(--dsw-alias-link)'))
  set('hr-before', tpNumber(style, 'hr.before'))
  set('hr-after', tpNumber(style, 'hr.after'))

  set('link-color', tpColor(style, 'link.color', 'var(--dsw-alias-link)'))
  set('link-decoration', tpBool(style, 'link.underline') ? 'underline' : 'none')
  set('strong-color', tpColor(style, 'strong.color', 'inherit'))
  set('em-color', tpColor(style, 'em.color', 'inherit'))

  set('image-max-width', `${tpNumber(style, 'image.maxWidth')}%`)
  set('image-radius', `${tpNumber(style, 'image.radius')}px`)
  set('image-gap', `${tpNumber(style, 'image.gap')}em`)
  set('image-before', tpNumber(style, 'image.before'))
  set('image-after', tpNumber(style, 'image.after'))

  // ----- user messages & reasoning (outside the prose roots) -----
  set('user-size', tpBlockLength(style, 'user'))
  set('user-leading', tpNumber(style, 'user.lineHeight'))
  set('thinking-size', tpBlockLength(style, 'thinking'))
  set('thinking-leading', tpNumber(style, 'thinking.lineHeight'))
  set('thinking-color', tpColor(style, 'thinking.color', 'var(--dsw-alias-label-secondary)'))

  const roots = [...tpRoots]
  if (preview) roots.push('[data-document-markdown] > .GRA1Wq_markdown')
  const scope = `body :is(${roots.join(', ')})`
  const prose = sheets.reading.replaceAll('__PROSE__', scope)

  return [
    prose,
    `html body {\n${vars.join('\n')}\n}`,
    sheets.settings,
    sheets.editor,
    enhanced ? sheets.a2ui : '',
  ].filter(Boolean).join('\n')
}
