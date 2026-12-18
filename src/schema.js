// Haow v0.2 configuration model. This module is the single source of truth for
// every editable reading property: block ids, field metadata, defaults, value
// cleaning and v1 migration. Pure ESM with no imports and no browser/Node
// globals, so both the client editor and host storage validate the same way.
//
// Conventions
// - Field path: `${block.id}.${field.key}`. Ids and keys are alphanumeric.
// - style.values stores overrides only; absence means "inherit the default".
// - font value: '' means the theme's original Haow stack for that slot,
//   otherwise one local font family name. color value: '' means the original
//   light/dark theme color, otherwise a lowercase hex color (#rgb/#rrggbb/#rrggbbaa).
// - default null + inherit means "follow another field's effective value":
//   prose lineHeight follows base.lineHeight; th/td size, px, lineHeight and
//   fonts follow table.size, table.px, table.lineHeight and table fonts.
//   th/td font overrides follow table fonts, so the inherited value is used
//   once rather than multiplied. '' is always the font/color "auto" value.
// - px fields default to 0: 0 uses the block's size multiplier, >0 fixes px.
// - before/after are em of the body size, not of the block's own font size.

const schemaUserIdPattern = /^[a-z][a-z0-9-]{0,63}$/
const schemaFontPattern = /^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} _.\-+@()'&]*$/u
const schemaColorPattern = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/

const schemaNumber = (key, zh, en, def, min, max, step, unit, inherit) => {
  const field = { key, zh, en, type: 'number', default: def, min, max, step, unit }
  if (inherit) field.inherit = inherit
  return field
}
const schemaBoolean = (key, zh, en, def) => ({ key, zh, en, type: 'boolean', default: def })
const schemaSelect = (key, zh, en, def, options) => ({ key, zh, en, type: 'select', default: def, options })
const schemaFont = (key, zh, en) => ({ key, zh, en, type: 'font', default: '' })
const schemaColor = (key, zh, en) => ({ key, zh, en, type: 'color', default: '' })
const schemaInheritFont = (key, zh, en, inherit) => ({ key, zh, en, type: 'font', default: null, inherit })

const schemaZhFont = (zh = '中文字体', en = 'Chinese font') => schemaFont('zhFont', zh, en)
const schemaLatinFont = (zh = '西文字体', en = 'Latin font') => schemaFont('latinFont', zh, en)
const schemaCodeFont = (zh = '代码字体', en = 'Code font') => schemaFont('font', zh, en)
const schemaTextColor = () => schemaColor('color', '文字颜色', 'Text color')
const schemaBackground = () => schemaColor('background', '背景色', 'Background color')
const schemaSizeField = (def, min = 0.5, max = 2.5) =>
  schemaNumber('size', '字号倍数', 'Size multiplier', def, min, max, 0.01, '×')
const schemaPxField = () => schemaNumber('px', '固定字号', 'Fixed size', 0, 0, 120, 0.5, 'px')
const schemaLeadingField = (def) => schemaNumber('lineHeight', '行高', 'Line height', def, 1, 3.5, 0.005, '×')
const schemaLeadingInherit = () =>
  schemaNumber('lineHeight', '行高', 'Line height', null, 1, 3.5, 0.005, '×', 'base.lineHeight')
const schemaBeforeField = (def) => schemaNumber('before', '段前间距', 'Space before', def, 0, 4, 0.05, 'em')
const schemaAfterField = (def) => schemaNumber('after', '段后间距', 'Space after', def, 0, 4, 0.05, 'em')
const schemaWeightField = () => schemaSelect('weight', '字重', 'Font weight', 'auto', [
  { value: 'auto', zh: '继承原版', en: 'Original weight' },
  { value: '100', zh: '100 · 极细', en: '100 · Thin' },
  { value: '200', zh: '200 · 特细', en: '200 · Extra Light' },
  { value: '300', zh: '300 · 细体', en: '300 · Light' },
  { value: '400', zh: '400 · 常规', en: '400 · Regular' },
  { value: '500', zh: '500 · 中等', en: '500 · Medium' },
  { value: '600', zh: '600 · 半粗', en: '600 · Semi Bold' },
  { value: '700', zh: '700 · 粗体', en: '700 · Bold' },
  { value: '800', zh: '800 · 特粗', en: '800 · Extra Bold' },
  { value: '900', zh: '900 · 黑', en: '900 · Black' },
])

// h1..h6 share one shape. Every heading has its own size multiplier, fixed-px
// escape hatch, line height, spacing (body em) and color override.
const schemaHeadingFields = (size, lineHeight, after) => [
  schemaZhFont(),
  schemaLatinFont(),
  schemaSizeField(size, 0.5, 4),
  schemaPxField(),
  schemaLeadingField(lineHeight),
  schemaWeightField(),
  schemaBeforeField(1.25),
  schemaAfterField(after),
  schemaTextColor(),
]

export const blocks = [
  {
    id: 'base',
    zh: '基础与总开关',
    en: 'Base & switches',
    fields: [
      schemaNumber('size', '基准字号', 'Base size', 18, 14, 26, 0.5, 'px'),
      schemaNumber('lineHeight', '正文行高', 'Body line height', 1.68, 1.35, 2.2, 0.01, '×'),
      schemaBoolean('responsive', '按视口和屏幕密度调整字号', 'Scale with viewport and pixel density', true),
      schemaBoolean('fullWidth', '使用全部可用宽度（跟随 DSH）', 'Use full available width (follow DSH)', true),
      schemaNumber('width', '版心上限', 'Measure cap', 43, 32, 68, 1, 'em'),
      schemaBoolean('fonts', '使用 Haow 字体搭配', 'Use Haow font pairing', true),
      schemaBoolean('preview', '同步到 Markdown 预览', 'Apply to Markdown previews', true),
      schemaBoolean('a2ui', '增强 A2UI 卡片样式', 'Enhance A2UI cards', true),
    ],
  },
  {
    id: 'p',
    zh: '正文段落',
    en: 'Paragraphs',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(1),
      schemaPxField(),
      schemaLeadingInherit(),
      schemaWeightField(),
      schemaNumber('indent', '首行缩进', 'First-line indent', 0, 0, 8, 0.1, 'em'),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
      schemaSelect('align', '对齐方式', 'Alignment', 'start', [
        { value: 'start', zh: '跟随书写方向', en: 'Start' },
        { value: 'justify', zh: '两端对齐', en: 'Justify' },
      ]),
      schemaTextColor(),
    ],
  },
  {
    id: 'quote',
    zh: '引用块',
    en: 'Blockquotes',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(1),
      schemaPxField(),
      schemaLeadingInherit(),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
      schemaColor('color', '引用文字颜色', 'Quote text color'),
      schemaColor('borderColor', '引用边线颜色', 'Quote border color'),
    ],
  },
  {
    id: 'list',
    zh: '列表',
    en: 'Lists',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(1),
      schemaPxField(),
      schemaLeadingInherit(),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
    ],
  },
  {
    id: 'li',
    zh: '列表项',
    en: 'List items',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(1),
      schemaPxField(),
      schemaLeadingInherit(),
      schemaBeforeField(0),
      schemaAfterField(0),
    ],
  },
  { id: 'h1', zh: '一级标题', en: 'Heading 1', fields: schemaHeadingFields(2.05, 1.2, 1.2) },
  { id: 'h2', zh: '二级标题', en: 'Heading 2', fields: schemaHeadingFields(1.75, 1.225, 1.2) },
  { id: 'h3', zh: '三级标题', en: 'Heading 3', fields: schemaHeadingFields(1.5, 1.43, 1.2) },
  { id: 'h4', zh: '四级标题', en: 'Heading 4', fields: schemaHeadingFields(1.25, 1.4, 1.2) },
  { id: 'h5', zh: '五级标题', en: 'Heading 5', fields: schemaHeadingFields(1, 1.4, 1.2) },
  { id: 'h6', zh: '六级标题', en: 'Heading 6', fields: schemaHeadingFields(1, 1.4, 0) },
  {
    id: 'table',
    zh: '表格',
    en: 'Tables',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(0.92, 0.5, 2),
      schemaPxField(),
      schemaLeadingField(1.55),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
      schemaColor('borderColor', '边框颜色', 'Border color'),
      schemaBoolean('stripe', '斑马纹行背景', 'Zebra row backgrounds', true),
    ],
  },
  {
    id: 'th',
    zh: '表头',
    en: 'Table headers',
    fields: [
      schemaInheritFont('zhFont', '中文字体', 'Chinese font', 'table.zhFont'),
      schemaInheritFont('latinFont', '西文字体', 'Latin font', 'table.latinFont'),
      schemaNumber('size', '字号倍数', 'Size multiplier', null, 0.5, 2.5, 0.01, '×', 'table.size'),
      schemaNumber('px', '固定字号', 'Fixed size', null, 0, 120, 0.5, 'px', 'table.px'),
      schemaNumber('lineHeight', '行高', 'Line height', null, 1, 3.5, 0.005, '×', 'table.lineHeight'),
      schemaWeightField(),
      schemaNumber('paddingX', '左右内边距', 'Horizontal padding', 13, 0, 48, 1, 'px'),
      schemaNumber('paddingY', '上下内边距', 'Vertical padding', 6, 0, 48, 1, 'px'),
      schemaTextColor(),
      schemaColor('background', '表头背景色', 'Header background'),
    ],
  },
  {
    id: 'td',
    zh: '表体',
    en: 'Table cells',
    fields: [
      schemaInheritFont('zhFont', '中文字体', 'Chinese font', 'table.zhFont'),
      schemaInheritFont('latinFont', '西文字体', 'Latin font', 'table.latinFont'),
      schemaNumber('size', '字号倍数', 'Size multiplier', null, 0.5, 2.5, 0.01, '×', 'table.size'),
      schemaNumber('px', '固定字号', 'Fixed size', null, 0, 120, 0.5, 'px', 'table.px'),
      schemaNumber('lineHeight', '行高', 'Line height', null, 1, 3.5, 0.005, '×', 'table.lineHeight'),
      schemaWeightField(),
      schemaNumber('paddingX', '左右内边距', 'Horizontal padding', 13, 0, 48, 1, 'px'),
      schemaNumber('paddingY', '上下内边距', 'Vertical padding', 6, 0, 48, 1, 'px'),
      schemaTextColor(),
    ],
  },
  {
    id: 'tableCode',
    zh: '表内代码',
    en: 'Inline code in tables',
    fields: [
      schemaCodeFont(),
      schemaSizeField(0.96, 0.4, 2),
      schemaPxField(),
      schemaLeadingField(1.5),
      schemaTextColor(),
      schemaBackground(),
    ],
  },
  {
    id: 'inlineCode',
    zh: '行内代码',
    en: 'Inline code',
    fields: [
      schemaCodeFont(),
      schemaSizeField(0.9, 0.4, 2),
      schemaPxField(),
      schemaLeadingField(1.5),
      schemaTextColor(),
      schemaBackground(),
    ],
  },
  {
    id: 'codeBlock',
    zh: '代码块',
    en: 'Code blocks',
    fields: [
      schemaCodeFont(),
      schemaSizeField(0.85, 0.4, 2),
      schemaPxField(),
      schemaLeadingField(1.5),
      schemaBeforeField(0.75),
      schemaAfterField(0.75),
      schemaNumber('padding', '内容内边距', 'Content padding', 16, 0, 64, 1, 'px'),
      schemaColor('color', '代码文字颜色', 'Code text color'),
      schemaBackground(),
      schemaColor('borderColor', '边框颜色', 'Border color'),
    ],
  },
  {
    id: 'inlineMath',
    zh: '行内公式',
    en: 'Inline formulas',
    fields: [
      schemaZhFont('中文说明字体', 'Chinese annotation font'),
      schemaLatinFont('英文说明字体', 'Latin annotation font'),
      schemaSizeField(1),
      schemaPxField(),
      schemaColor('color', '公式颜色', 'Formula color'),
    ],
  },
  {
    id: 'blockMath',
    zh: '块级公式',
    en: 'Display formulas',
    fields: [
      schemaZhFont('中文说明字体', 'Chinese annotation font'),
      schemaLatinFont('英文说明字体', 'Latin annotation font'),
      schemaSizeField(1),
      schemaPxField(),
      schemaSelect('align', '对齐方式', 'Alignment', 'center', [
        { value: 'start', zh: '左对齐', en: 'Left' },
        { value: 'center', zh: '居中', en: 'Center' },
        { value: 'end', zh: '右对齐', en: 'Right' },
      ]),
      schemaBeforeField(0.1),
      schemaAfterField(0.1),
      schemaColor('color', '公式颜色', 'Formula color'),
    ],
  },
  {
    id: 'hr',
    zh: '分隔线',
    en: 'Dividers',
    fields: [
      schemaNumber('thickness', '粗细', 'Thickness', 2, 1, 8, 1, 'px'),
      schemaSelect('style', '线型', 'Line style', 'solid', [
        { value: 'solid', zh: '实线', en: 'Solid' },
        { value: 'dashed', zh: '虚线', en: 'Dashed' },
        { value: 'dotted', zh: '点线', en: 'Dotted' },
      ]),
      schemaColor('color', '线条颜色', 'Line color'),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
    ],
  },
  {
    id: 'link',
    zh: '链接',
    en: 'Links',
    fields: [
      schemaColor('color', '链接颜色', 'Link color'),
      schemaBoolean('underline', '显示下划线', 'Underline links', false),
    ],
  },
  {
    id: 'strong',
    zh: '加粗强调',
    en: 'Bold text',
    fields: [schemaZhFont(), schemaLatinFont(), schemaTextColor()],
  },
  {
    id: 'em',
    zh: '斜体强调',
    en: 'Italic emphasis',
    fields: [schemaZhFont(), schemaLatinFont(), schemaTextColor()],
  },
  {
    id: 'image',
    zh: '图片',
    en: 'Images',
    fields: [
      schemaNumber('maxWidth', '最大宽度', 'Max width', 100, 20, 100, 1, '%'),
      schemaNumber('radius', '圆角', 'Corner radius', 12, 0, 32, 1, 'px'),
      schemaNumber('gap', '图片间距', 'Image spacing', 0.4, 0, 3, 0.05, 'em'),
      schemaBeforeField(0.8),
      schemaAfterField(0.8),
    ],
  },
  {
    id: 'user',
    zh: '用户消息',
    en: 'User messages',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(0.92, 0.5, 2),
      schemaPxField(),
      schemaLeadingField(1.55),
    ],
  },
  {
    id: 'thinking',
    zh: '思考过程',
    en: 'Reasoning',
    fields: [
      schemaZhFont(),
      schemaLatinFont(),
      schemaSizeField(0.85, 0.5, 2),
      schemaPxField(),
      schemaLeadingField(1.55),
      schemaTextColor(),
    ],
  },
  {
    id: 'a2ui',
    zh: 'A2UI 卡片',
    en: 'A2UI cards',
    fields: [
      schemaFont('titleFont', '卡片标题字体', 'Card title font'),
      schemaFont('bodyFont', '卡片正文字体', 'Card body font'),
      schemaFont('codeFont', '卡片代码字体', 'Card code font'),
      schemaLeadingField(1.55),
      schemaColor('accent', '强调色', 'Accent color'),
    ],
  },
]

// path -> field definition, in blocks order. Internal (not exported).
const schemaFieldIndex = new Map()
for (const block of blocks) {
  for (const field of block.fields) schemaFieldIndex.set(`${block.id}.${field.key}`, field)
}

function schemaDecimals(step) {
  const text = String(step)
  const dot = text.indexOf('.')
  return dot === -1 ? 0 : text.length - dot - 1
}

function schemaCleanNumber(field, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const { min, max, step } = field
  let result = Math.min(max, Math.max(min, value))
  if (typeof step === 'number' && step > 0) {
    const factor = 10 ** schemaDecimals(step)
    const steps = Math.round((result - min) / step)
    result = Math.round((min + steps * step) * factor) / factor
    result = Math.min(max, Math.max(min, result))
    result = Math.round(result * factor) / factor
  }
  return result === 0 ? 0 : result
}

function schemaCleanFont(value) {
  if (typeof value !== 'string') return undefined
  const name = value.trim().replace(/\s+/g, ' ')
  if (name === '') return ''
  if (name.length > 128) return undefined
  if (!schemaFontPattern.test(name)) return undefined
  return name
}

function schemaCleanColor(value) {
  if (typeof value !== 'string') return undefined
  const color = value.trim().toLowerCase()
  if (color === '') return ''
  return schemaColorPattern.test(color) ? color : undefined
}

function schemaCleanValue(field, value) {
  switch (field.type) {
    case 'number': return schemaCleanNumber(field, value)
    case 'boolean': return typeof value === 'boolean' ? value : undefined
    case 'select': return field.options.some(option => option.value === value) ? value : undefined
    case 'font': return schemaCleanFont(value)
    case 'color': return schemaCleanColor(value)
    default: return undefined
  }
}

function schemaIsPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function defaultStyle(mode) {
  if (mode !== 'light' && mode !== 'dark') throw new Error('Haow style: mode must be "light" or "dark"')
  return {
    version: 2,
    id: 'default',
    name: mode === 'light' ? '青笺' : '松烟',
    mode,
    values: {},
  }
}

export function defaultSettings() {
  return {
    version: 2,
    active: { light: 'default', dark: 'default' },
    pins: [],
    panel: false,
    showSwitcher: true,
  }
}

// Structural errors throw; individual field values are cleaned leniently
// (unknown paths and invalid values are dropped, numbers clamp and snap to
// their step grid). Values equal to the field default are not stored.
export function validateStyle(raw) {
  if (!schemaIsPlainObject(raw)) throw new Error('Haow style: expected an object')
  if (raw.version !== 2) throw new Error('Haow style: version must be 2')
  if (raw.mode !== 'light' && raw.mode !== 'dark') throw new Error('Haow style: mode must be "light" or "dark"')
  if (typeof raw.id !== 'string' || !schemaUserIdPattern.test(raw.id)) {
    throw new Error('Haow style: id must start with a lowercase letter, use only lowercase letters, digits and hyphens, and be at most 64 characters')
  }
  if (typeof raw.name !== 'string') throw new Error('Haow style: name must be a string')
  const name = raw.name.trim()
  if (name.length < 1 || name.length > 80) throw new Error('Haow style: name must be 1-80 characters')
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new Error('Haow style: name must not contain control characters')
  if (raw.values !== undefined && !schemaIsPlainObject(raw.values)) throw new Error('Haow style: values must be an object')
  const input = raw.values ?? {}
  const values = {}
  for (const [path, field] of schemaFieldIndex) {
    if (!Object.prototype.hasOwnProperty.call(input, path)) continue
    const cleaned = schemaCleanValue(field, input[path])
    if (cleaned === undefined) continue
    // '' is the font/color "auto" value. On inherited font fields it means
    // "follow the parent" and is not stored as an override.
    if (field.default === null && cleaned === '') continue
    if (cleaned === field.default) continue
    values[path] = cleaned
  }
  return { version: 2, id: raw.id, name, mode: raw.mode, values }
}

export function validateSettings(raw) {
  if (!schemaIsPlainObject(raw)) throw new Error('Haow settings: expected an object')
  if (raw.version !== 2) throw new Error('Haow settings: version must be 2')
  if (raw.active !== undefined && !schemaIsPlainObject(raw.active)) throw new Error('Haow settings: active must be an object')
  const activeInput = raw.active ?? {}
  const active = {}
  for (const mode of ['light', 'dark']) {
    const id = activeInput[mode]
    if (id === undefined) { active[mode] = 'default'; continue }
    if (typeof id !== 'string' || !schemaUserIdPattern.test(id)) {
      throw new Error(`Haow settings: active.${mode} must be a valid style id`)
    }
    active[mode] = id
  }
  if (raw.pins !== undefined && !Array.isArray(raw.pins)) throw new Error('Haow settings: pins must be an array')
  const pins = []
  const seen = new Set()
  for (const item of raw.pins ?? []) {
    if (typeof item !== 'string' || seen.has(item) || !schemaFieldIndex.has(item)) continue
    seen.add(item)
    pins.push(item)
  }
  let panel = false
  if (raw.panel !== undefined) {
    if (typeof raw.panel !== 'boolean') throw new Error('Haow settings: panel must be a boolean')
    panel = raw.panel
  }
  let showSwitcher = true
  if (raw.showSwitcher !== undefined) {
    if (typeof raw.showSwitcher !== 'boolean') throw new Error('Haow settings: showSwitcher must be a boolean')
    showSwitcher = raw.showSwitcher
  }
  return { version: 2, active, pins, panel, showSwitcher }
}

export function effectiveValue(style, path) {
  const field = schemaFieldIndex.get(path)
  if (!field) throw new Error(`Haow: unknown field path "${String(path)}"`)
  const values = schemaIsPlainObject(style) ? style.values : undefined
  if (schemaIsPlainObject(values) && Object.prototype.hasOwnProperty.call(values, path)) {
    const cleaned = schemaCleanValue(field, values[path])
    if (cleaned !== undefined && !(field.default === null && cleaned === '')) return cleaned
  }
  if (field.default === null && field.inherit) return effectiveValue(style, field.inherit)
  return field.default
}

// v1 stored {size,responsive,lineHeight,width,fullWidth,fonts,a2ui,preview} as
// one JSON blob. Returns null unless a usable v1 object with a known key is
// supplied. v1's fullWidth default was false, so migrated v1 users keep the old
// 43em cap as an explicit override; brand-new v2 users follow DSH width.
export function migrateV1(raw, mode) {
  if (mode !== 'light' && mode !== 'dark') throw new Error('Haow style: mode must be "light" or "dark"')
  let input = raw
  if (typeof input === 'string') {
    const text = input.trim()
    if (!text) return null
    try { input = JSON.parse(text) } catch { return null }
  }
  if (!schemaIsPlainObject(input)) return null
  const v1Keys = ['size', 'responsive', 'lineHeight', 'width', 'fullWidth', 'fonts', 'a2ui', 'preview']
  if (!v1Keys.some(key => Object.prototype.hasOwnProperty.call(input, key))) return null
  const values = {}
  for (const [v1Key, path, fallback] of [
    ['size', 'base.size', 18],
    ['lineHeight', 'base.lineHeight', 1.68],
    ['width', 'base.width', 43],
  ]) {
    const field = schemaFieldIndex.get(path)
    const source = typeof input[v1Key] === 'number' && Number.isFinite(input[v1Key]) ? input[v1Key] : fallback
    const cleaned = schemaCleanNumber(field, source)
    if (cleaned !== undefined) values[path] = cleaned
  }
  for (const [v1Key, path, fallback] of [
    ['responsive', 'base.responsive', true],
    ['fullWidth', 'base.fullWidth', false],
    ['fonts', 'base.fonts', true],
    ['a2ui', 'base.a2ui', true],
    ['preview', 'base.preview', true],
  ]) {
    values[path] = typeof input[v1Key] === 'boolean' ? input[v1Key] : fallback
  }
  return validateStyle({ version: 2, id: 'legacy-v1', name: '第一版设置', mode, values })
}
