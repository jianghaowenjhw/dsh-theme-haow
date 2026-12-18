// Haow v0.2 field editor. createEditor(React) returns two presentational
// components: BlockEditor (search, block picker, precise fields) and
// QuickFields (compact controls for pinned fields in the session side panel).
// All edits go through the shared view store; nothing here writes storage,
// talks to the network, or touches the host theme directly.

import { blocks, effectiveValue } from './schema.js'

/* ── Copy (zh / en) ─────────────────────────────────────────────────── */

const haowEditorText = {
  zh: {
    searchLabel: '搜索内容块或属性',
    searchPlaceholder: '搜索内容块或属性，如「引用」「行高」',
    clearSearch: '清除搜索',
    onlyChanged: '仅看已改动',
    blocksLabel: '内容块',
    fieldsLabel: '属性',
    changedBadge: n => `已改动 ${n} 项`,
    paneSummary: (changed, total) => changed > 0 ? `已改 ${changed} / ${total} 项` : `共 ${total} 项`,
    defaultTag: '默认',
    inheritedTag: '继承',
    changedTag: '已修改',
    actual: value => `实际值 ${value}`,
    defaultIs: value => `默认 ${value}`,
    inheritFrom: path => `继承自 ${path}`,
    inheritedDefault: path => `默认跟随 ${path}`,
    reset: '还原',
    resetField: label => `还原「${label}」为默认`,
    pin: '固定到右栏',
    unpin: '从右栏移除',
    pinField: label => `把「${label}」固定到右栏`,
    unpinField: label => `把「${label}」从右栏移除`,
    noMatchTitle: '没有匹配的属性',
    noMatchHint: '换个关键词，或清除搜索和筛选后再试。',
    noChangedTitle: '还没有改动',
    noChangedHint: '调整任意属性后，改动会显示在这里。',
    clearFilters: '显示全部属性',
    on: '已开启',
    off: '已关闭',
    themeFont: '主题默认字体',
    colorAuto: '跟随主题原色',
    none: '—',
    changeFailed: '这一项没有保存成功，请重试。',
    slider: '拖动调整',
    hintPx: '0 表示关闭固定字号，改用字号倍数；大于 0 时固定为这个像素大小。',
    hintSpacing: '按正文基准字号的 em 计算，不随块内字号放大。',
    hintMeasure: '版心上限按正文 em 计；仅在关闭「使用全部可用宽度」时生效。',
    hintSize: '相对基础字号的倍数；同块设置了固定字号时，以固定字号为准。',
    hintEm: '按正文基准字号的 em 换算。',
    hintIndent: '首行缩进，按正文基准字号的 em 计算。',
    hintPercent: '相对可用宽度的百分比。',
    numberInvalid: '请输入数字。',
    numberRange: (min, max) => `有效范围 ${min}–${max}`,
    colorInvalid: '请输入 #rgb、#rrggbb 或 #rrggbbaa 形式的十六进制颜色。',
    colorPlaceholder: '留空则跟随主题原色',
    colorPicker: '取色器',
    colorText: '十六进制颜色值',
    fontPanelTitle: '选择字体',
    fontSearchLabel: '搜索本机字体',
    fontSearchPlaceholder: '搜索字体家族或中英文别名',
    fontListLabel: '本机字体家族',
    fontLoading: '正在识别本机字体…首次使用可能需要允许读取。',
    fontUnsupported: '当前环境无法枚举本机字体。你仍可在下方手动输入字体家族名，或点选常见字体。',
    fontDenied: '未获读取本机字体的权限。请在站点权限中允许后重新识别，或在下方手动输入字体家族名。',
    fontBlocked: '当前页面策略不允许读取本机字体。请重试，或在下方手动输入字体家族名。',
    fontFailed: name => `读取本机字体失败${name ? `（${name}）` : ''}。可重试，或在下方手动输入字体家族名。`,
    fontEmpty: '没有枚举到本机字体家族。可重新识别，或在下方手动输入字体家族名。',
    fontCount: n => `本机共 ${n} 个字体家族`,
    fontLimitShown: (shown, total) => `显示前 ${shown} 个，共匹配 ${total} 个；继续输入可缩小范围。`,
    fontNoMatch: '没有匹配的字体，可在下方手动输入字体家族名。',
    fontSuggestLabel: '常见字体（点选后填入下方，再点「使用」）',
    fontReload: '重新识别本机字体',
    fontReloading: '识别中…',
    fontManualLabel: '手动输入字体家族名',
    fontManualPlaceholder: '例如 LXGW WenKai 或 Microsoft YaHei',
    fontApply: '使用',
    fontDone: '收起',
    fontPreview: '字体预览',
    fontPreviewText: '中文排版 Aa 123 永字八法',
    fontNote: '只在本机读取字体名称，不上传，也不下载字体。',
    fontMissing: name => `本机字体列表中未找到「${name}」，会按系统回退字体显示。`,
    fontInvalid: "字体家族名只能包含中英文、数字、空格和 _ . - + @ ( ) ' &，且不超过 128 个字符。",
    fontReset: '恢复主题默认字体',
    fontResetInherit: path => `恢复继承（跟随 ${path}）`,
    quickEmptyTitle: '还没有固定字段',
    quickEmptyHint: '在「设置 → HaoW」中点击属性旁的图钉，常用项就会出现在这里。',
    quickListLabel: '已固定的属性',
    fixedOff: '不固定（使用字号倍数）',
  },
  en: {
    searchLabel: 'Search blocks or properties',
    searchPlaceholder: 'Search blocks or properties, e.g. “quote”, “line height”',
    clearSearch: 'Clear search',
    onlyChanged: 'Only changed',
    blocksLabel: 'Blocks',
    fieldsLabel: 'Properties',
    changedBadge: n => `${n} changed`,
    paneSummary: (changed, total) => changed > 0
      ? `${changed} of ${total} changed`
      : `${total} ${total === 1 ? 'property' : 'properties'}`,
    defaultTag: 'Default',
    inheritedTag: 'Inherited',
    changedTag: 'Custom',
    actual: value => `Actual ${value}`,
    defaultIs: value => `Default ${value}`,
    inheritFrom: path => `Inherited from ${path}`,
    inheritedDefault: path => `Default follows ${path}`,
    reset: 'Reset',
    resetField: label => `Reset “${label}” to default`,
    pin: 'Pin to side panel',
    unpin: 'Unpin from side panel',
    pinField: label => `Pin “${label}” to the side panel`,
    unpinField: label => `Unpin “${label}” from the side panel`,
    noMatchTitle: 'No matching properties',
    noMatchHint: 'Try another keyword, or clear the search and filter.',
    noChangedTitle: 'Nothing changed yet',
    noChangedHint: 'Properties you adjust will appear here.',
    clearFilters: 'Show all properties',
    on: 'On',
    off: 'Off',
    themeFont: 'Theme default font',
    colorAuto: 'Original theme color',
    none: '—',
    changeFailed: 'This change was not saved. Please try again.',
    slider: 'drag to adjust',
    hintPx: '0 turns fixed sizing off and uses the size multiplier; above 0 pins the type to that pixel size.',
    hintSpacing: 'Measured in em of the body base size, not the block’s own font size.',
    hintMeasure: 'The cap is in body em; it applies only when full width is off.',
    hintSize: 'A multiple of the base size; a fixed size in the same block takes precedence.',
    hintEm: 'Relative to the body base size.',
    hintIndent: 'First-line indent, in em of the body base size.',
    hintPercent: 'Percentage of the available width.',
    numberInvalid: 'Enter a number.',
    numberRange: (min, max) => `Valid range ${min}–${max}`,
    colorInvalid: 'Enter a hex color as #rgb, #rrggbb or #rrggbbaa.',
    colorPlaceholder: 'Leave empty for the original theme color',
    colorPicker: 'color picker',
    colorText: 'hex color value',
    fontPanelTitle: 'Choose a font',
    fontSearchLabel: 'Search local fonts',
    fontSearchPlaceholder: 'Search families or Chinese and English aliases',
    fontListLabel: 'Local font families',
    fontLoading: 'Reading local fonts… you may be asked to allow access the first time.',
    fontUnsupported: 'This environment cannot list local fonts. You can still type a family name below, or pick a common font.',
    fontDenied: 'Permission to read local fonts was denied. Allow it in site permissions and scan again, or type a family name below.',
    fontBlocked: 'This page policy blocks local font access. Try again, or type a family name below.',
    fontFailed: name => `Could not read local fonts${name ? ` (${name})` : ''}. Try again, or type a family name below.`,
    fontEmpty: 'No local font families were found. Scan again, or type a family name below.',
    fontCount: n => `${n} local ${n === 1 ? 'family' : 'families'}`,
    fontLimitShown: (shown, total) => `Showing ${shown} of ${total} matches; keep typing to narrow the list.`,
    fontNoMatch: 'No fonts match. You can type a family name below.',
    fontSuggestLabel: 'Common fonts (click to fill the field below, then Apply)',
    fontReload: 'Scan local fonts again',
    fontReloading: 'Scanning…',
    fontManualLabel: 'Or type a font family manually',
    fontManualPlaceholder: 'e.g. LXGW WenKai or Microsoft YaHei',
    fontApply: 'Apply',
    fontDone: 'Done',
    fontPreview: 'Font preview',
    fontPreviewText: 'Typography Aa 123 · 永字八法',
    fontNote: 'Font names are read on this device only. Nothing is uploaded or downloaded.',
    fontMissing: name => `“${name}” was not found in the local font list; the system fallback will be used.`,
    fontInvalid: "A family name may contain letters, numbers, spaces and _ . - + @ ( ) ' & only, up to 128 characters.",
    fontReset: 'Restore theme default font',
    fontResetInherit: path => `Restore inheritance (follows ${path})`,
    quickEmptyTitle: 'No pinned properties yet',
    quickEmptyHint: 'Pin a property from Settings → HaoW and it will appear here.',
    quickListLabel: 'Pinned properties',
    fixedOff: 'Off (use size multiplier)',
  },
}

/* ── Small pure helpers ─────────────────────────────────────────────── */

function haowEditorPickLang(lang) {
  return typeof lang === 'string' && lang.toLowerCase().startsWith('en') ? 'en' : 'zh'
}

function haowEditorLabel(item, lang) {
  if (!item || typeof item !== 'object') return ''
  const code = haowEditorPickLang(lang)
  const primary = item[code]
  if (typeof primary === 'string' && primary) return primary
  const other = item[code === 'zh' ? 'en' : 'zh']
  return typeof other === 'string' ? other : ''
}

// Compact pinned rows repeat field names such as "Size multiplier" across
// blocks, so their visible tag and accessible control names carry the block.
function haowEditorScopedLabel(block, field, lang) {
  const blockLabel = haowEditorLabel(block, lang)
  const fieldLabel = haowEditorLabel(field, lang)
  if (!blockLabel) return fieldLabel
  if (!fieldLabel) return blockLabel
  return `${blockLabel} · ${fieldLabel}`
}

function haowEditorOverridden(style, path) {
  const values = style && typeof style === 'object' ? style.values : undefined
  return Boolean(values && typeof values === 'object' && Object.prototype.hasOwnProperty.call(values, path))
}

function haowEditorEffective(style, path, field) {
  try {
    const value = effectiveValue(style, path)
    return value === undefined ? field.default : value
  } catch (error) {
    return field ? field.default : undefined
  }
}

function haowEditorChangedCount(block, values) {
  let count = 0
  if (!block || !Array.isArray(block.fields) || !values || typeof values !== 'object') return 0
  for (const field of block.fields) {
    if (Object.prototype.hasOwnProperty.call(values, `${block.id}.${field.key}`)) count += 1
  }
  return count
}

// Sidebar grouping only; it never changes the schema or stored order.
const HAOW_EDITOR_GROUP_DEFS = [
  { id: 'basics', zh: '基础', en: 'Basics', blocks: ['base'] },
  { id: 'prose', zh: '正文', en: 'Prose', blocks: ['p', 'quote', 'list', 'li'] },
  { id: 'headings', zh: '标题', en: 'Headings', blocks: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] },
  { id: 'tables', zh: '表格', en: 'Tables', blocks: ['table', 'th', 'td', 'tableCode'] },
  { id: 'code', zh: '代码与公式', en: 'Code & math', blocks: ['inlineCode', 'codeBlock', 'inlineMath', 'blockMath'] },
  { id: 'inline', zh: '行内与元素', en: 'Inline & media', blocks: ['hr', 'link', 'strong', 'em', 'image'] },
  { id: 'chat', zh: '会话界面', en: 'Chat UI', blocks: ['user', 'thinking', 'a2ui'] },
]

function haowEditorBlockGroups(blockList, lang) {
  const list = Array.isArray(blockList) ? blockList.filter(block => block && typeof block.id === 'string') : []
  const byId = new Map(list.map(block => [block.id, block]))
  const assigned = new Set()
  const groups = []
  for (const def of HAOW_EDITOR_GROUP_DEFS) {
    const members = []
    for (const id of def.blocks) {
      const block = byId.get(id)
      if (!block || assigned.has(block.id)) continue
      assigned.add(block.id)
      members.push(block)
    }
    if (members.length > 0) groups.push({ id: def.id, label: haowEditorLabel(def, lang), blocks: members })
  }
  const rest = list.filter(block => !assigned.has(block.id))
  if (rest.length > 0) groups.push({ id: 'other', label: haowEditorPickLang(lang) === 'zh' ? '其他' : 'Other', blocks: rest })
  return groups
}

/* ── Search, pin and value helpers (pure, unit-tested) ──────────────── */

// `values` may be style.values (overrides only). Search matches block names,
// field labels (zh + en), paths, keys and select option labels.
function haowEditorFilterBlocks(blockList, values, query, onlyChanged, lang) {
  const list = Array.isArray(blockList) ? blockList : []
  const overrides = values && typeof values === 'object' ? values : {}
  const terms = String(query == null ? '' : query).toLowerCase().split(/\s+/).filter(Boolean)
  const result = []
  for (const block of list) {
    if (!block || !Array.isArray(block.fields) || typeof block.id !== 'string') continue
    const blockText = `${block.id} ${block.zh || ''} ${block.en || ''}`.toLowerCase()
    const blockMatches = terms.length > 0 && terms.every(term => blockText.includes(term))
    const fields = []
    for (const field of block.fields) {
      const path = `${block.id}.${field.key}`
      if (onlyChanged && !Object.prototype.hasOwnProperty.call(overrides, path)) continue
      if (terms.length > 0 && !blockMatches) {
        const options = Array.isArray(field.options)
          ? field.options.map(option => `${option.value || ''} ${option.zh || ''} ${option.en || ''}`).join(' ')
          : ''
        const haystack = `${blockText} ${path} ${field.key || ''} ${field.zh || ''} ${field.en || ''} ${options}`.toLowerCase()
        if (!terms.every(term => haystack.includes(term))) continue
      }
      fields.push(field)
    }
    if (fields.length > 0) result.push({ block, fields })
  }
  return result
}

// Resolves snap.settings.pins to field definitions in pin order, skipping
// unknown paths and duplicates so stale settings can never break the panel.
function haowEditorResolvePins(blockList, pins) {
  const index = new Map()
  for (const block of Array.isArray(blockList) ? blockList : []) {
    if (!block || !Array.isArray(block.fields) || typeof block.id !== 'string') continue
    for (const field of block.fields) index.set(`${block.id}.${field.key}`, { path: `${block.id}.${field.key}`, block, field })
  }
  const result = []
  const seen = new Set()
  for (const path of Array.isArray(pins) ? pins : []) {
    if (typeof path !== 'string' || seen.has(path)) continue
    const item = index.get(path)
    if (!item) continue
    seen.add(path)
    result.push(item)
  }
  return result
}

function haowEditorFormatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const rounded = Number(value.toFixed(3))
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

// Fields literally named "px" (fixed font size) mean: 0 uses the size
// multiplier, >0 pins pixels. Table cells inherit table.px (null default).
function haowEditorIsPxSwitch(field) {
  return Boolean(field && field.type === 'number' && field.key === 'px' && field.unit === 'px'
    && (field.default === 0 || (field.default === null && typeof field.inherit === 'string')))
}

function haowEditorFormatValue(field, value, lang) {
  const code = haowEditorPickLang(lang)
  const t = haowEditorText[code]
  if (!field) return value == null ? '' : String(value)
  switch (field.type) {
    case 'boolean':
      return value === true ? t.on : t.off
    case 'select': {
      const option = Array.isArray(field.options) ? field.options.find(item => item.value === value) : null
      return option ? haowEditorLabel(option, code) : (value == null ? t.none : String(value))
    }
    case 'font':
      return typeof value === 'string' && value.trim() ? value.trim() : t.themeFont
    case 'color':
      return typeof value === 'string' && value.trim() ? value.trim() : t.colorAuto
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return t.none
      if (haowEditorIsPxSwitch(field)) return value === 0 ? t.fixedOff : `${haowEditorFormatNumber(value)} px`
      if (field.unit === 'px') return `${haowEditorFormatNumber(value)} px`
      return `${haowEditorFormatNumber(value)}${field.unit || ''}`
    }
    default:
      return value == null ? '' : String(value)
  }
}

function haowEditorFieldHint(field, lang) {
  if (!field || field.type !== 'number') return ''
  const t = haowEditorText[haowEditorPickLang(lang)]
  if (haowEditorIsPxSwitch(field)) return t.hintPx
  if (field.key === 'before' || field.key === 'after') return t.hintSpacing
  if (field.key === 'size' && field.unit === '×') return t.hintSize
  if (field.key === 'width' && field.unit === 'em') return t.hintMeasure
  if (field.key === 'gap' && field.unit === 'em') return t.hintEm
  if (field.key === 'indent' && field.unit === 'em') return t.hintIndent
  if (field.key === 'maxWidth' && field.unit === '%') return t.hintPercent
  return ''
}

function haowEditorParseNumber(field, text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

function haowEditorInRange(field, value) {
  if (!Number.isFinite(value)) return false
  if (typeof field.min === 'number' && value < field.min) return false
  if (typeof field.max === 'number' && value > field.max) return false
  return true
}

function haowEditorDecimals(step) {
  const text = String(step)
  const dot = text.indexOf('.')
  return dot === -1 ? 0 : text.length - dot - 1
}

// Same clamp + step grid as schemaCleanNumber so the preview never rounds
// differently from the stored value.
function haowEditorSnapNumber(field, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const min = typeof field.min === 'number' ? field.min : -Infinity
  const max = typeof field.max === 'number' ? field.max : Infinity
  const origin = typeof field.min === 'number' ? field.min : 0
  let result = Math.min(max, Math.max(min, value))
  if (typeof field.step === 'number' && field.step > 0) {
    const factor = 10 ** haowEditorDecimals(field.step)
    const steps = Math.round((result - origin) / field.step)
    result = Math.round((origin + steps * field.step) * factor) / factor
    result = Math.min(max, Math.max(min, result))
    result = Math.round(result * factor) / factor
  }
  return result === 0 ? 0 : result
}

/* ── Font helpers ───────────────────────────────────────────────────── */

// One entry per canonical family. A family matches if any of its localized
// names is typed, whichever name the browser reports in queryLocalFonts().
const HAOW_EDITOR_FONT_ALIASES = [
  ['Microsoft YaHei', ['微软雅黑']],
  ['Microsoft YaHei UI', ['微软雅黑 UI']],
  ['SimSun', ['宋体', '中易宋体']],
  ['NSimSun', ['新宋体']],
  ['SimHei', ['黑体', '中易黑体']],
  ['KaiTi', ['楷体', '中易楷体']],
  ['FangSong', ['仿宋', '中易仿宋']],
  ['DengXian', ['等线']],
  ['STSong', ['华文宋体']],
  ['STZhongsong', ['华文中宋']],
  ['STFangsong', ['华文仿宋']],
  ['STKaiti', ['华文楷体']],
  ['STHeiti', ['华文黑体']],
  ['STXihei', ['华文细黑']],
  ['STXingkai', ['华文行楷']],
  ['STLiti', ['华文隶书']],
  ['STHupo', ['华文琥珀']],
  ['FZXiaoBiaoSong-B05S', ['方正小标宋简体', '方正小标宋', 'FZXBSJW--GB1-0']],
  ['FZShuSong-Z01S', ['方正书宋简体']],
  ['PingFang SC', ['苹方', '苹方-简']],
  ['Hiragino Sans GB', ['冬青黑体简体中文']],
  ['Songti SC', ['宋体-简']],
  ['Heiti SC', ['黑体-简']],
  ['Kaiti SC', ['楷体-简']],
  ['Yuanti SC', ['圆体-简']],
  ['Source Han Sans SC', ['思源黑体', '思源黑体 CN', 'Source Han Sans CN']],
  ['Source Han Serif SC', ['思源宋体', '思源宋体 CN', 'Source Han Serif CN']],
  ['Noto Sans SC', ['思源黑体', 'Noto Sans CJK SC']],
  ['Noto Serif SC', ['思源宋体', 'Noto Serif CJK SC']],
  ['LXGW WenKai', ['霞鹜文楷']],
  ['Zhuque Fangsong', ['朱雀仿宋']],
  ['WenQuanYi Micro Hei', ['文泉驿微米黑']],
  ['WenQuanYi Zen Hei', ['文泉驿正黑']],
  ['Times New Roman', ['新罗马']],
]
const haowEditorFontAliasGroups = HAOW_EDITOR_FONT_ALIASES.map(([canonical, aliases]) => [canonical, ...aliases])

const haowEditorCommonFonts = [
  { family: 'Microsoft YaHei', zh: '微软雅黑' },
  { family: 'SimSun', zh: '宋体' },
  { family: 'KaiTi', zh: '楷体' },
  { family: 'FangSong', zh: '仿宋' },
  { family: 'Source Han Sans SC', zh: '思源黑体' },
  { family: 'Source Han Serif SC', zh: '思源宋体' },
  { family: 'LXGW WenKai', zh: '霞鹜文楷' },
  { family: 'PingFang SC', zh: '苹方' },
  { family: 'Times New Roman', zh: 'Times New Roman' },
]

function haowEditorFontAliasesFor(family) {
  const key = String(family == null ? '' : family).trim().toLowerCase()
  if (!key) return []
  const found = []
  for (const group of haowEditorFontAliasGroups) {
    if (!group.some(name => name.toLowerCase() === key)) continue
    for (const name of group) if (!found.includes(name)) found.push(name)
  }
  return found.filter(name => name.toLowerCase() !== key)
}

// Mirrors schemaCleanFont so invalid manual input is reported instead of
// silently falling back to the default when the store validates it.
function haowEditorCleanFont(value) {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ')
  if (name === '') return ''
  if (name.length > 128) return null
  return /^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} _.\-+@()'&]*$/u.test(name) ? name : null
}

function haowEditorFontFamilies(rawFonts) {
  const map = new Map()
  for (const raw of Array.isArray(rawFonts) ? rawFonts : []) {
    const family = typeof raw === 'string' ? raw : raw && raw.family
    if (typeof family !== 'string') continue
    const cleaned = family.trim().replace(/\s+/g, ' ')
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    let item = map.get(key)
    if (!item) {
      item = { family: cleaned, fullName: '', postscriptName: '' }
      map.set(key, item)
    }
    if (raw && typeof raw === 'object') {
      const fullName = typeof raw.fullName === 'string' ? raw.fullName.trim() : ''
      const postscriptName = typeof raw.postscriptName === 'string' ? raw.postscriptName.trim() : ''
      if (!item.fullName && fullName) item.fullName = fullName
      if (!item.postscriptName && postscriptName) item.postscriptName = postscriptName
    }
  }
  return [...map.values()]
    .map(item => ({ ...item, aliases: haowEditorFontAliasesFor(item.family) }))
    .sort((a, b) => {
      const x = a.family.toLowerCase()
      const y = b.family.toLowerCase()
      return x < y ? -1 : x > y ? 1 : 0
    })
}

function haowEditorFontMatches(font, query) {
  const q = String(query == null ? '' : query).trim().toLowerCase()
  if (!q) return true
  const item = typeof font === 'string' ? { family: font } : (font && typeof font === 'object' ? font : null)
  if (!item) return false
  const family = typeof item.family === 'string' ? item.family.trim() : ''
  if (!family) return false
  const aliases = Array.isArray(item.aliases) ? item.aliases : haowEditorFontAliasesFor(family)
  const names = [family, item.fullName, item.postscriptName, ...aliases].filter(name => typeof name === 'string' && name)
  const haystack = names.join(' ').toLowerCase()
  const compact = haystack.replace(/[\s\-_.]+/g, '')
  return q.split(/\s+/).filter(Boolean).every(term => {
    if (haystack.includes(term)) return true
    const tight = term.replace(/[\s\-_.]+/g, '')
    return tight !== '' && compact.includes(tight)
  })
}

function haowEditorFontInstalled(fonts, name) {
  const target = String(name == null ? '' : name).trim().toLowerCase()
  if (!target) return false
  for (const raw of Array.isArray(fonts) ? fonts : []) {
    const family = typeof raw === 'string' ? raw : raw && raw.family
    if (typeof family !== 'string' || !family.trim()) continue
    const names = [family, raw && raw.fullName, raw && raw.postscriptName, ...haowEditorFontAliasesFor(family)]
    if (names.some(item => typeof item === 'string' && item.trim().toLowerCase() === target)) return true
  }
  return false
}

// Safe inline font-family value for the preview; quotes, commas, braces and
// control characters can never escape the property.
function haowEditorFontCss(family) {
  const name = String(family == null ? '' : family).replace(/[,;{}"'\\:()\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return name ? `"${name}", var(--dsw-font-family)` : 'var(--dsw-font-family)'
}

function haowEditorFontErrorName(error) {
  if (error && typeof error === 'object' && typeof error.name === 'string') return error.name
  return typeof error === 'string' ? error : ''
}

function haowEditorFontErrorCode(error) {
  const name = haowEditorFontErrorName(error)
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'SecurityError') return 'blocked'
  if (name === 'NotSupportedError') return 'unsupported'
  return 'failed'
}

function haowEditorFontErrorText(code, errorName, lang) {
  const t = haowEditorText[haowEditorPickLang(lang)]
  if (code === 'denied') return t.fontDenied
  if (code === 'blocked') return t.fontBlocked
  if (code === 'unsupported') return t.fontUnsupported
  if (code === 'empty') return t.fontEmpty
  return t.fontFailed(typeof errorName === 'string' ? errorName : '')
}

// Injectable async enumerator: test passes a fake function; the component
// passes window.queryLocalFonts only after a user opens a font picker.
function haowEditorLoadFonts(query) {
  if (typeof query !== 'function') {
    return Promise.resolve({ status: 'unsupported', families: [], code: 'unsupported', errorName: '' })
  }
  let pending
  try {
    pending = query()
  } catch (error) {
    return Promise.resolve({ status: 'failed', families: [], code: haowEditorFontErrorCode(error), errorName: haowEditorFontErrorName(error) })
  }
  return Promise.resolve(pending).then(raw => {
    const families = haowEditorFontFamilies(raw)
    if (families.length === 0) return { status: 'empty', families: [], code: 'empty', errorName: '' }
    return { status: 'ready', families, code: 'ok', errorName: '' }
  }, error => ({
    status: 'failed', families: [], code: haowEditorFontErrorCode(error), errorName: haowEditorFontErrorName(error),
  }))
}

// Shared, lazy local-font cache. Nothing runs until a picker opens; a manual
// "scan again" forces a fresh query. No font data leaves this page.
const haowEditorFontStore = {
  state: { status: 'idle', families: [], code: 'ok', errorName: '' },
  pending: null,
  listeners: new Set(),
}

function haowEditorFontGetState() {
  return haowEditorFontStore.state
}

function haowEditorFontSubscribe(listener) {
  haowEditorFontStore.listeners.add(listener)
  return () => { haowEditorFontStore.listeners.delete(listener) }
}

function haowEditorFontPublish(state) {
  haowEditorFontStore.state = state
  for (const listener of Array.from(haowEditorFontStore.listeners)) {
    try { listener() } catch (error) { /* a stale view must not stop other views */ }
  }
}

function haowEditorFontLoad(force) {
  const store = haowEditorFontStore
  if (store.pending) return
  if (!force && store.state.status !== 'idle') return
  const query = typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function'
    ? () => window.queryLocalFonts()
    : null
  if (!query) {
    haowEditorFontPublish({ status: 'unsupported', families: [], code: 'unsupported', errorName: '' })
    return
  }
  const previous = store.state
  haowEditorFontPublish({ status: 'loading', families: force ? previous.families : [], code: 'ok', errorName: '' })
  store.pending = haowEditorLoadFonts(query).then(result => {
    store.pending = null
    haowEditorFontPublish(result)
  }, error => {
    store.pending = null
    haowEditorFontPublish({ status: 'failed', families: [], code: 'failed', errorName: haowEditorFontErrorName(error) })
  })
}

/* ── Color helpers ──────────────────────────────────────────────────── */

function haowEditorCleanColor(value) {
  if (typeof value !== 'string') return null
  const color = value.trim().toLowerCase()
  if (color === '') return ''
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(color) ? color : null
}

// Native <input type="color"> only understands #rrggbb.
function haowEditorColorHex6(value) {
  const cleaned = haowEditorCleanColor(value)
  if (!cleaned) return '#000000'
  let hex = cleaned.slice(1)
  if (hex.length === 3) hex = hex.split('').map(part => part + part).join('')
  return `#${hex.slice(0, 6)}`
}

// The picker has no alpha channel; keep the existing alpha suffix if any.
function haowEditorColorFromPicker(value, previous) {
  const picked = haowEditorCleanColor(value)
  if (!picked) return null
  let hex = picked.slice(1)
  if (hex.length === 3) hex = hex.split('').map(part => part + part).join('')
  const six = `#${hex.slice(0, 6).toLowerCase()}`
  const old = haowEditorCleanColor(previous)
  return old && old.length === 9 ? `${six}${old.slice(7)}` : six
}

/* ── Components ─────────────────────────────────────────────────────── */

function createEditor(React) {
  const h = React.createElement
  const useState = React.useState
  const useEffect = React.useEffect
  const useRef = React.useRef
  const useMemo = React.useMemo
  const useSyncExternalStore = React.useSyncExternalStore
  const useId = React.useId

  function HaowIcon({ name, className }) {
    const common = {
      className, viewBox: name === 'pin' || name === 'reset' ? '0 0 24 24' : '0 0 16 16',
      'aria-hidden': 'true', focusable: 'false', width: 16, height: 16,
    }
    if (name === 'pin') {
      return h('svg', common, h('path', {
        d: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
        fill: 'currentColor',
      }))
    }
    if (name === 'reset') {
      return h('svg', common, h('g', { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }),
        h('path', { d: 'M3 3v5h5' })))
    }
    if (name === 'search') {
      return h('svg', common, h('g', { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' },
        h('circle', { cx: 7, cy: 7, r: 4.5 }),
        h('path', { d: 'M10.6 10.6 14 14' })))
    }
    if (name === 'close') {
      return h('svg', common, h('path', { d: 'M4 4 12 12 M12 4 4 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
    }
    if (name === 'check') {
      return h('svg', common, h('path', { d: 'M3 8.5 6.5 12 13 4.5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }
    if (name === 'chevron') {
      return h('svg', common, h('path', { d: 'M4 6 8 10 12 6', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }
    // warning / info
    return h('svg', common, h('g', { fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' },
      h('circle', { cx: 8, cy: 8, r: 6.2 }),
      h('path', { d: 'M8 4.8v3.6' }),
      h('circle', { cx: 8, cy: 11, r: 0.8, fill: 'currentColor', stroke: 'none' })))
  }

  function useApply(store, mode, path, t) {
    const [error, setError] = useState('')
    function clearError() { setError('') }
    function apply(value) {
      let result = null
      try {
        result = store && typeof store.change === 'function' ? store.change(mode, path, value) : null
      } catch (failure) {
        result = null
      }
      if (!result || result.ok === false) {
        setError(t.changeFailed)
        return false
      }
      setError('')
      return true
    }
    return { error, apply, clearError, setError }
  }

  /* Number: slider for dragging + native number box for exact entry. The
     number box commits while typing only once the value is in range, then
     snaps on blur (empty text reverts, Escape reverts without closing panels). */
  function NumberField({ store, mode, path, field, lang, actual, name }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const label = haowEditorLabel(field, code)
    const accessibleName = name || label
    const { error, apply, clearError } = useApply(store, mode, path, t)
    const fallback = typeof field.default === 'number' ? field.default : (typeof field.min === 'number' ? field.min : 0)
    const numeric = typeof actual === 'number' && Number.isFinite(actual) ? actual : fallback
    const [draft, setDraft] = useState(() => haowEditorFormatNumber(numeric))
    const focusedRef = useRef(false)
    const skipRef = useRef(false)
    const inputRef = useRef(null)

    useEffect(() => {
      if (!focusedRef.current) setDraft(haowEditorFormatNumber(numeric))
    }, [numeric])

    const parsed = haowEditorParseNumber(field, draft)
    const outOfRange = parsed !== null && !haowEditorInRange(field, parsed)
    const invalid = draft.trim() !== '' && (parsed === null || outOfRange)
    let message = ''
    if (draft.trim() !== '' && parsed === null) message = t.numberInvalid
    else if (outOfRange) message = t.numberRange(haowEditorFormatNumber(field.min), haowEditorFormatNumber(field.max))
    else if (error) message = error

    function onChange(event) {
      const text = event.target.value
      skipRef.current = false
      setDraft(text)
      clearError()
      const raw = haowEditorParseNumber(field, text)
      if (raw === null || !haowEditorInRange(field, raw)) return
      const snapped = haowEditorSnapNumber(field, raw)
      if (snapped !== null && snapped !== numeric) apply(snapped)
    }

    function onBlur() {
      focusedRef.current = false
      if (skipRef.current) { skipRef.current = false; return }
      const raw = haowEditorParseNumber(field, draft)
      if (raw === null) { setDraft(haowEditorFormatNumber(numeric)); clearError(); return }
      const snapped = haowEditorSnapNumber(field, raw)
      if (snapped === null) { setDraft(haowEditorFormatNumber(numeric)); return }
      if (snapped !== numeric) {
        if (!apply(snapped)) { setDraft(haowEditorFormatNumber(numeric)); return }
      } else {
        clearError()
      }
      setDraft(haowEditorFormatNumber(snapped))
    }

    function onKeyDown(event) {
      if (event.key === 'Enter') {
        event.preventDefault()
        if (typeof event.currentTarget.blur === 'function') event.currentTarget.blur()
      } else if (event.key === 'Escape' && draft !== haowEditorFormatNumber(numeric)) {
        event.preventDefault()
        event.stopPropagation()
        skipRef.current = true
        setDraft(haowEditorFormatNumber(numeric))
        clearError()
      }
    }

    function onRange(event) {
      const raw = event.target.valueAsNumber
      if (!Number.isFinite(raw)) return
      const snapped = haowEditorSnapNumber(field, raw)
      if (snapped === null || snapped === numeric) return
      skipRef.current = false
      apply(snapped)
    }

    return h('div', { className: 'haow-control' },
      h('div', { className: 'haow-num' },
        h('input', {
          type: 'range', className: 'haow-range', min: field.min, max: field.max, step: field.step, value: numeric,
          'aria-label': `${accessibleName} · ${t.slider}`,
          'aria-valuetext': haowEditorFormatValue(field, numeric, code),
          onChange: onRange,
        }),
        h('span', { className: 'haow-num-box', 'data-invalid': invalid || error ? 'true' : undefined },
          h('input', {
            ref: inputRef, type: 'number', inputMode: 'decimal', className: 'haow-num-input',
            min: field.min, max: field.max, step: field.step, value: draft,
            'aria-label': accessibleName, 'aria-invalid': invalid || error ? 'true' : undefined,
            onChange, onBlur, onKeyDown,
            onFocus: () => { focusedRef.current = true; skipRef.current = false },
          }),
          field.unit ? h('span', { className: 'haow-num-unit', 'aria-hidden': 'true' }, field.unit) : null)),
      message ? h('p', { className: 'haow-control-msg', 'data-tone': 'error' }, message) : null)
  }

  function SwitchField({ store, mode, path, field, lang, actual, name }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const label = haowEditorLabel(field, code)
    const accessibleName = name || label
    const { error, apply } = useApply(store, mode, path, t)
    const checked = actual === true
    return h('div', { className: 'haow-control' },
      h('label', { className: 'haow-switch' },
        h('input', {
          type: 'checkbox', role: 'switch', className: 'haow-switch-input', checked,
          'aria-label': accessibleName, onChange: event => apply(event.target.checked),
        }),
        h('span', { className: 'haow-switch-track', 'aria-hidden': 'true' },
          h('span', { className: 'haow-switch-thumb' })),
        h('span', { className: 'haow-switch-text' }, checked ? t.on : t.off)),
      error ? h('p', { className: 'haow-control-msg', 'data-tone': 'error', role: 'alert' }, error) : null)
  }

  function SelectField({ store, mode, path, field, lang, actual, name }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const label = haowEditorLabel(field, code)
    const accessibleName = name || label
    const { error, apply } = useApply(store, mode, path, t)
    const options = Array.isArray(field.options) ? field.options : []
    const value = String(actual)
    return h('div', { className: 'haow-control' },
      h('select', {
        className: 'haow-select', value, 'aria-label': accessibleName,
        onChange: event => {
          const picked = options.find(option => String(option.value) === event.target.value)
          if (picked) apply(picked.value)
        },
      }, options.map(option => h('option', { key: String(option.value), value: String(option.value) }, haowEditorLabel(option, code)))),
      error ? h('p', { className: 'haow-control-msg', 'data-tone': 'error', role: 'alert' }, error) : null)
  }

  function ColorField({ store, mode, path, field, lang, actual, overridden, name }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const label = haowEditorLabel(field, code)
    const accessibleName = name || label
    const { error, apply, clearError } = useApply(store, mode, path, t)
    const actualText = typeof actual === 'string' ? actual : ''
    const [draft, setDraft] = useState(actualText)
    const focusedRef = useRef(false)
    const skipRef = useRef(false)

    useEffect(() => {
      if (!focusedRef.current) setDraft(actualText)
    }, [actualText])

    const trimmed = draft.trim()
    const parsed = trimmed === '' ? '' : haowEditorCleanColor(trimmed)
    const invalid = trimmed !== '' && parsed === null
    const pickerBase = parsed !== null && parsed !== '' ? parsed : actualText
    const message = invalid ? t.colorInvalid : error

    function commit() {
      const text = draft.trim()
      if (text === '') {
        if (overridden) {
          if (!apply(undefined)) { setDraft(actualText); return false }
        } else {
          clearError()
        }
        setDraft('')
        return true
      }
      const cleaned = haowEditorCleanColor(text)
      if (cleaned === null || cleaned === '') return false
      if (cleaned !== actualText || !overridden) {
        if (!apply(cleaned)) return false
      } else {
        clearError()
      }
      setDraft(cleaned)
      return true
    }

    function onBlur() {
      focusedRef.current = false
      if (skipRef.current) { skipRef.current = false; return }
      commit()
    }

    function onKeyDown(event) {
      if (event.key === 'Enter') {
        event.preventDefault()
        commit()
      } else if (event.key === 'Escape' && draft !== actualText) {
        event.preventDefault()
        event.stopPropagation()
        skipRef.current = true
        setDraft(actualText)
        clearError()
      }
    }

    function onPick(event) {
      const next = haowEditorColorFromPicker(event.target.value, actualText)
      if (next === null) return
      skipRef.current = false
      if (apply(next)) setDraft(next)
    }

    return h('div', { className: 'haow-control' },
      h('div', { className: 'haow-color' },
        h('input', {
          type: 'color', className: 'haow-color-picker', value: haowEditorColorHex6(pickerBase),
          title: t.colorPicker, 'aria-label': `${accessibleName} · ${t.colorPicker}`, onChange: onPick,
        }),
        h('input', {
          type: 'text', className: 'haow-color-text', value: draft, placeholder: t.colorPlaceholder,
          'aria-label': `${accessibleName} · ${t.colorText}`, 'aria-invalid': invalid || error ? 'true' : undefined,
          spellCheck: false, autoComplete: 'off',
          onChange: event => { skipRef.current = false; setDraft(event.target.value); clearError() },
          onFocus: () => { focusedRef.current = true; skipRef.current = false },
          onBlur, onKeyDown,
        })),
      message ? h('p', { className: 'haow-control-msg', 'data-tone': 'error', role: invalid ? undefined : 'alert' }, message) : null)
  }

  /* Font: lazy local enumeration with search, alias matching, preview,
     manual entry and explicit fallback messages. Stored value is a single
     family name; '' means the theme's original stack. */
  function FontField({ store, mode, path, field, lang, actual, overridden, name }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const label = haowEditorLabel(field, code)
    const accessibleName = name || label
    const { error, apply, clearError, setError } = useApply(store, mode, path, t)
    const family = typeof actual === 'string' ? actual.trim() : ''
    const fontState = useSyncExternalStore(haowEditorFontSubscribe, haowEditorFontGetState)
    const status = fontState && typeof fontState.status === 'string' ? fontState.status : 'idle'
    const families = fontState && Array.isArray(fontState.families) ? fontState.families : []
    const loading = status === 'idle' || status === 'loading'
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [manual, setManual] = useState('')
    const [activeIndex, setActiveIndex] = useState(-1)
    const rootRef = useRef(null)
    const triggerRef = useRef(null)
    const searchRef = useRef(null)
    const manualRef = useRef(null)
    const reactId = useId()
    const panelId = `${reactId}-panel`
    const listId = `${reactId}-list`
    const manualId = `${reactId}-manual`
    const optionId = index => `${reactId}-opt-${index}`
    const matched = useMemo(() => families.filter(item => haowEditorFontMatches(item, query)), [families, query])
    const visible = matched.slice(0, 120)
    const active = activeIndex >= 0 && activeIndex < visible.length ? activeIndex : -1
    const missing = status === 'ready' && family !== '' && !haowEditorFontInstalled(families, family)
    const suggestions = useMemo(
      () => haowEditorCommonFonts.filter(item => haowEditorFontMatches({ family: item.family, fullName: item.zh }, query)),
      [query])

    useEffect(() => {
      if (!open) return undefined
      haowEditorFontLoad(false)
      if (searchRef.current && typeof searchRef.current.focus === 'function') searchRef.current.focus()
      return undefined
    }, [open])

    useEffect(() => {
      if (!open || typeof document === 'undefined') return undefined
      const handle = event => {
        const root = rootRef.current
        if (root && event.target && !root.contains(event.target)) setOpen(false)
      }
      document.addEventListener('pointerdown', handle, true)
      return () => document.removeEventListener('pointerdown', handle, true)
    }, [open])

    useEffect(() => {
      if (!open || active < 0 || typeof document === 'undefined') return
      const node = document.getElementById(optionId(active))
      if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
    }, [open, active, query, families.length])

    let info
    if (status === 'ready') info = { tone: 'muted', text: t.fontCount(families.length) }
    else if (loading) info = { tone: 'muted', text: t.fontLoading }
    else if (status === 'empty') info = { tone: 'muted', text: t.fontEmpty }
    else if (status === 'unsupported') info = { tone: 'error', text: t.fontUnsupported }
    else info = { tone: 'error', text: haowEditorFontErrorText(fontState && fontState.code, fontState && fontState.errorName, code) }

    let previewFamily = family
    if (active >= 0 && visible[active]) previewFamily = visible[active].family
    else if (manual.trim()) {
      const cleanedManual = haowEditorCleanFont(manual)
      previewFamily = cleanedManual === null ? manual.trim() : cleanedManual
    }

    function finish() {
      setOpen(false)
      setQuery('')
      setManual('')
      setActiveIndex(-1)
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
    }

    function closeAndFocus() {
      setOpen(false)
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
    }

    function toggle() {
      if (open) { closeAndFocus(); return }
      setQuery('')
      setManual('')
      setActiveIndex(-1)
      clearError()
      setOpen(true)
      // Start the first local enumeration inside the click gesture; Chromium
      // may tie the font-access prompt to transient user activation. The
      // effect below is a harmless no-op once this call is pending or done.
      haowEditorFontLoad(false)
    }

    // Validates before touching the store: the schema drops malformed font
    // strings silently, which would otherwise reset the field to default.
    function commitFont(raw) {
      const cleaned = haowEditorCleanFont(raw)
      if (cleaned === null) { setError(t.fontInvalid); return false }
      return cleaned === '' ? apply(undefined) : apply(cleaned)
    }

    function choose(name) {
      if (commitFont(name)) finish()
    }

    function submitManual(event) {
      event.preventDefault()
      if (!manual.trim()) return
      if (commitFont(manual)) finish()
    }

    function chooseCommon(item) {
      setManual(item.family)
      setActiveIndex(-1)
      clearError()
      if (manualRef.current && typeof manualRef.current.focus === 'function') manualRef.current.focus()
    }

    function onSearchChange(event) {
      const value = event.target.value
      setQuery(value)
      setActiveIndex(value.trim() ? 0 : -1)
      clearError()
    }

    function onSearchKeyDown(event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (visible.length > 0) setActiveIndex(current => current < 0 ? 0 : Math.min(visible.length - 1, current + 1))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (visible.length > 0) setActiveIndex(current => current < 0 ? visible.length - 1 : Math.max(0, current - 1))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        if (active >= 0 && visible[active]) choose(visible[active].family)
      }
    }

    function onPanelKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeAndFocus()
      }
    }

    const children = []
    children.push(h('input', {
      key: 'search', ref: searchRef, type: 'text', className: 'haow-font-search-input',
      role: 'combobox', 'aria-label': t.fontSearchLabel,
      'aria-expanded': families.length > 0 && matched.length > 0 ? 'true' : 'false',
      'aria-controls': families.length > 0 && matched.length > 0 ? listId : undefined,
      'aria-autocomplete': 'list', 'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
      placeholder: t.fontSearchPlaceholder, value: query, onChange: onSearchChange, onKeyDown: onSearchKeyDown,
      autoComplete: 'off', spellCheck: false,
    }))
    children.push(h('p', {
      key: 'status', className: 'haow-font-status', 'data-tone': info.tone,
      role: info.tone === 'error' ? 'alert' : 'status',
    }, info.text))

    if (families.length > 0) {
      if (matched.length === 0) {
        children.push(h('p', { key: 'nomatch', className: 'haow-font-empty' }, t.fontNoMatch))
      } else {
        children.push(h('div', { key: 'list', id: listId, className: 'haow-font-list', role: 'listbox', 'aria-label': t.fontListLabel },
          visible.map((item, index) => {
            const alias = Array.isArray(item.aliases) && item.aliases.length > 0 ? item.aliases[0] : ''
            const selected = family !== '' && (item.family.toLowerCase() === family.toLowerCase() || haowEditorFontInstalled([item], family))
            return h('div', {
              key: item.family, id: optionId(index), role: 'option', className: 'haow-font-option',
              'aria-selected': selected ? 'true' : 'false',
              'data-active': index === active ? 'true' : undefined,
              'data-selected': selected ? 'true' : undefined,
              title: item.family,
              onClick: () => choose(item.family),
              onMouseEnter: () => setActiveIndex(index),
            },
            h('span', { className: 'haow-font-option-name' }, item.family,
              alias && alias.toLowerCase() !== item.family.toLowerCase()
                ? h('span', { className: 'haow-font-option-alias' }, alias)
                : null),
            selected ? h(HaowIcon, { name: 'check', className: 'haow-font-option-check' }) : null)
          })))
        if (matched.length > visible.length) {
          children.push(h('p', { key: 'limit', className: 'haow-font-status' }, t.fontLimitShown(visible.length, matched.length)))
        }
      }
    }

    if (families.length === 0) {
      children.push(h('div', { key: 'suggest', className: 'haow-font-suggest' },
        h('p', { className: 'haow-font-suggest-label' }, t.fontSuggestLabel),
        suggestions.length > 0
          ? h('div', { className: 'haow-font-chips' }, suggestions.map(item => h('button', {
            key: item.family, type: 'button', className: 'haow-font-chip', title: item.family,
            onClick: () => chooseCommon(item),
          }, code === 'zh' ? (item.zh || item.family) : item.family)))
          : h('p', { className: 'haow-font-empty' }, t.fontNoMatch)))
    }

    if (overridden) {
      const resetLabel = field.default === null && field.inherit ? t.fontResetInherit(field.inherit) : t.fontReset
      children.push(h('div', { key: 'reset', className: 'haow-font-chips' },
        h('button', { type: 'button', className: 'haow-font-chip', onClick: () => choose('') }, resetLabel)))
    }

    children.push(h('div', { key: 'preview', className: 'haow-font-preview' },
      h('span', { className: 'haow-font-preview-label' }, t.fontPreview),
      h('span', {
        className: 'haow-font-preview-text',
        style: previewFamily ? { fontFamily: haowEditorFontCss(previewFamily) } : undefined,
      }, t.fontPreviewText)))

    children.push(h('form', { key: 'manual', className: 'haow-font-manual', onSubmit: submitManual, noValidate: true },
      h('label', { className: 'haow-font-manual-label', htmlFor: manualId }, t.fontManualLabel),
      h('div', { className: 'haow-font-manual-row' },
        h('input', {
          ref: manualRef, id: manualId, type: 'text', className: 'haow-font-manual-input', value: manual,
          placeholder: t.fontManualPlaceholder, 'aria-invalid': error ? 'true' : undefined,
          onChange: event => { setManual(event.target.value); setActiveIndex(-1); clearError() },
          autoComplete: 'off', spellCheck: false,
        }),
        h('button', { type: 'submit', className: 'haow-btn', 'data-primary': 'true', disabled: !manual.trim() }, t.fontApply))))
    if (error) {
      children.push(h('p', { key: 'error', className: 'haow-control-msg', 'data-tone': 'error', role: 'alert' }, error))
    }

    children.push(h('div', { key: 'footer', className: 'haow-font-footer' },
      h('button', {
        type: 'button', className: 'haow-btn', disabled: loading,
        onClick: () => haowEditorFontLoad(true),
      }, loading ? t.fontReloading : t.fontReload),
      h('button', { type: 'button', className: 'haow-btn', onClick: closeAndFocus }, t.fontDone),
      h('p', { className: 'haow-font-note' }, t.fontNote)))

    return h('div', { className: 'haow-font', ref: rootRef },
      h('button', {
        ref: triggerRef, type: 'button', className: 'haow-font-trigger',
        'aria-haspopup': 'dialog', 'aria-expanded': open ? 'true' : 'false',
        'aria-controls': open ? panelId : undefined,
        'aria-label': `${accessibleName} · ${t.fontPanelTitle}: ${family || t.themeFont}`,
        title: t.fontPanelTitle, onClick: toggle,
      },
      h('span', { className: 'haow-font-mark', 'aria-hidden': 'true' }, 'Aa'),
      h('span', { className: 'haow-font-current', 'data-empty': family ? undefined : 'true' }, family || t.themeFont),
      h(HaowIcon, { name: 'chevron', className: 'haow-font-chevron' })),
      missing
        ? h('p', { className: 'haow-font-warning' },
          h(HaowIcon, { name: 'warning' }),
          h('span', { className: 'haow-font-warning-text' }, t.fontMissing(family)))
        : null,
      open
        ? h('div', {
          id: panelId, className: 'haow-font-panel', role: 'dialog', 'aria-label': t.fontPanelTitle, onKeyDown: onPanelKeyDown,
        }, children)
        : null)
  }

  function FieldControl(props) {
    const field = props.field
    if (!field) return null
    switch (field.type) {
      case 'number': return h(NumberField, props)
      case 'boolean': return h(SwitchField, props)
      case 'select': return h(SelectField, props)
      case 'color': return h(ColorField, props)
      case 'font': return h(FontField, props)
      default: return null
    }
  }

  /* One field row, shared by the full editor and the pinned quick panel. */
  function FieldRow({ store, snap, mode, style, field, block, lang, compact }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const path = `${block.id}.${field.key}`
    const overridden = haowEditorOverridden(style, path)
    const actual = haowEditorEffective(style, path, field)
    const label = haowEditorLabel(field, code)
    const blockLabel = haowEditorLabel(block, code)
    // Compact pinned rows have no surrounding block heading: carry the block
    // in the visible tag and in every control/action's accessible name.
    const accessibleLabel = compact ? haowEditorScopedLabel(block, field, code) : label
    const pins = snap && snap.settings && Array.isArray(snap.settings.pins) ? snap.settings.pins : []
    const pinned = pins.includes(path)
    const status = overridden ? 'changed' : field.inherit ? 'inherited' : 'default'
    const statusText = status === 'changed' ? t.changedTag : status === 'inherited' ? t.inheritedTag : t.defaultTag
    const hint = haowEditorFieldHint(field, code)

    function reset() {
      if (store && typeof store.change === 'function') {
        try { store.change(mode, path, undefined) } catch (error) { /* store reports via notice */ }
      }
    }

    function togglePin() {
      if (!store || typeof store.pin !== 'function') return
      try {
        const result = store.pin(path)
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch (error) { /* store reports via notice */ }
    }

    const pinAction = pinned ? t.unpinField(accessibleLabel) : t.pinField(accessibleLabel)
    const resetAction = t.resetField(accessibleLabel)
    const pinButton = h('button', {
      key: 'pin', type: 'button', className: 'haow-editor-iconbtn',
      'aria-pressed': pinned ? 'true' : 'false',
      'aria-label': pinAction,
      title: compact ? pinAction : pinned ? t.unpin : t.pin, onClick: togglePin,
    }, h(HaowIcon, { name: 'pin' }))
    const resetButton = overridden
      ? h('button', {
        key: 'reset', type: 'button', className: 'haow-editor-textbtn',
        'aria-label': resetAction, title: resetAction, onClick: reset,
      }, h(HaowIcon, { name: 'reset' }), h('span', null, t.reset))
      : null
    const actions = compact ? [resetButton, pinButton] : [pinButton, resetButton]

    const notes = [
      h('span', { key: 'chip', className: 'haow-editor-chip', 'data-state': status }, statusText),
      h('span', { key: 'actual', className: 'haow-editor-note' }, t.actual(haowEditorFormatValue(field, actual, code))),
    ]
    if (overridden) {
      const fallback = field.default === null && field.inherit
        ? t.inheritedDefault(field.inherit)
        : t.defaultIs(haowEditorFormatValue(field, field.default, code))
      notes.push(h('span', { key: 'default', className: 'haow-editor-note haow-editor-note-soft' }, fallback))
    } else if (field.inherit) {
      notes.push(h('span', { key: 'inherit', className: 'haow-editor-note haow-editor-note-soft' }, t.inheritFrom(field.inherit)))
    }
    // The quick panel stays compact; full unit notes live in the settings editor.
    if (hint && !compact) notes.push(h('span', { key: 'hint', className: 'haow-editor-note haow-editor-note-soft haow-editor-hint' }, hint))

    return h('li', {
      className: compact ? 'haow-quick-item' : 'haow-editor-item',
      'data-overridden': overridden ? 'true' : undefined,
    },
    h('div', { className: 'haow-editor-itemhead' },
      h('span', { className: 'haow-editor-name' },
        compact ? h('span', { className: 'haow-quick-block' }, blockLabel) : null,
        h('span', { className: 'haow-editor-label' }, label),
        h('code', { className: 'haow-editor-path' }, path)),
      h('span', { className: 'haow-editor-actions' }, actions)),
    h(FieldControl, { store, mode, path, field, lang: code, actual, overridden, name: accessibleLabel }),
    h('div', { className: 'haow-editor-notes' }, notes))
  }

  function BlockEditor({ store, snap, mode, style, lang }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const values = style && style.values && typeof style.values === 'object' ? style.values : {}
    const [query, setQuery] = useState('')
    const [onlyChanged, setOnlyChanged] = useState(false)
    const [activeId, setActiveId] = useState(blocks[0] ? blocks[0].id : '')
    const searchRef = useRef(null)

    const filtered = haowEditorFilterBlocks(blocks, values, query, onlyChanged, code)
    const byId = new Map(filtered.map(entry => [entry.block.id, entry]))
    const shown = byId.get(activeId) || filtered[0] || null
    const changedTotal = blocks.reduce((count, block) => count + haowEditorChangedCount(block, values), 0)
    const groups = haowEditorBlockGroups(blocks, code)
      .map(group => ({
        id: group.id,
        label: group.label,
        items: group.blocks.filter(block => byId.has(block.id)).map(block => ({
          block, changed: haowEditorChangedCount(block, values),
        })),
      }))
      .filter(group => group.items.length > 0)
    const shownCount = shown ? haowEditorChangedCount(shown.block, values) : 0
    const trimmedQuery = query.trim()

    function clearSearch() {
      setQuery('')
      if (searchRef.current && typeof searchRef.current.focus === 'function') searchRef.current.focus()
    }

    const filtersActive = query !== '' || onlyChanged
    const emptyTitle = onlyChanged && !trimmedQuery ? t.noChangedTitle : t.noMatchTitle
    const emptyHint = onlyChanged && !trimmedQuery ? t.noChangedHint : t.noMatchHint

    const nav = h('nav', { className: 'haow-editor-blocks', 'aria-label': t.blocksLabel },
      groups.map(group => h(React.Fragment, { key: group.id },
        h('div', { className: 'haow-editor-group' }, group.label),
        group.items.map(item => {
          const active = shown !== null && shown.block.id === item.block.id
          return h('button', {
            key: item.block.id, type: 'button', className: 'haow-editor-block',
            'data-active': active ? 'true' : undefined,
            'aria-current': active ? 'true' : undefined,
            title: haowEditorLabel(item.block, code === 'zh' ? 'en' : 'zh'),
            onClick: () => setActiveId(item.block.id),
          },
          h('span', { className: 'haow-editor-block-name' }, haowEditorLabel(item.block, code)),
          item.changed > 0
            ? h('span', { className: 'haow-editor-block-count', 'aria-label': t.changedBadge(item.changed) }, item.changed)
            : null)
        }))))

    let pane = null
    if (shown) {
      const fieldList = h('ul', { className: 'haow-editor-list', 'aria-label': `${haowEditorLabel(shown.block, code)} · ${t.fieldsLabel}` },
        shown.fields.map(field => h(FieldRow, {
          key: `${shown.block.id}.${field.key}`, store, snap, mode, style, field, block: shown.block, lang: code, compact: false,
        })))
      pane = [
        h('div', { key: 'head', className: 'haow-editor-panehead' },
          h('h3', { className: 'haow-editor-panetitle' }, haowEditorLabel(shown.block, code)),
          h('span', { className: 'haow-editor-panesub' }, haowEditorLabel(shown.block, code === 'zh' ? 'en' : 'zh')),
          h('span', { className: 'haow-editor-panesummary', role: 'status' }, t.paneSummary(shownCount, shown.fields.length))),
        h('div', { key: 'list' }, fieldList),
      ]
    } else {
      pane = h('div', { className: 'haow-editor-empty', role: 'status' },
        h(HaowIcon, { name: 'search' }),
        h('strong', null, emptyTitle),
        h('p', null, emptyHint),
        filtersActive
          ? h('button', {
            type: 'button', className: 'haow-btn',
            onClick: () => { setQuery(''); setOnlyChanged(false); if (searchRef.current && typeof searchRef.current.focus === 'function') searchRef.current.focus() },
          }, t.clearFilters)
          : null)
    }

    return h('div', { className: 'haow-editor' },
      h('div', { className: 'haow-editor-bar' },
        h('div', { className: 'haow-editor-search' },
          h('span', { className: 'haow-editor-search-icon' }, h(HaowIcon, { name: 'search' })),
          h('input', {
            ref: searchRef, type: 'search', className: 'haow-editor-search-input', value: query,
            'aria-label': t.searchLabel, placeholder: t.searchPlaceholder, autoComplete: 'off', spellCheck: false,
            onChange: event => setQuery(event.target.value),
            onKeyDown: event => {
              if (event.key === 'Escape' && query !== '') { event.preventDefault(); event.stopPropagation(); setQuery('') }
            },
          }),
          query !== ''
            ? h('button', { type: 'button', className: 'haow-editor-search-clear', 'aria-label': t.clearSearch, title: t.clearSearch, onClick: clearSearch },
              h(HaowIcon, { name: 'close' }))
            : null),
        h('label', { className: 'haow-editor-filter', title: t.changedBadge(changedTotal) },
          h('input', { type: 'checkbox', checked: onlyChanged, onChange: event => setOnlyChanged(event.target.checked) }),
          h('span', null, t.onlyChanged),
          changedTotal > 0 ? h('span', { className: 'haow-editor-filter-count', 'aria-label': t.changedBadge(changedTotal) }, changedTotal) : null)),
      h('div', { className: 'haow-editor-layout' },
        nav,
        h('section', { className: 'haow-editor-pane', 'aria-label': t.fieldsLabel }, pane)))
  }

  function QuickFields({ store, snap, mode, style, lang }) {
    const code = haowEditorPickLang(lang)
    const t = haowEditorText[code]
    const pins = snap && snap.settings && Array.isArray(snap.settings.pins) ? snap.settings.pins : []
    const resolved = haowEditorResolvePins(blocks, pins)
    // The settings page disables its editor fieldset while loading/read-only;
    // the session panel has no such wrapper, so mirror it here.
    const editable = Boolean(snap && snap.ready && !snap.readOnly && !snap.loading)
    if (resolved.length === 0) {
      return h('div', { className: 'haow-quick' },
        h('div', { className: 'haow-quick-empty' },
          h(HaowIcon, { name: 'pin' }),
          h('strong', null, t.quickEmptyTitle),
          h('p', null, t.quickEmptyHint)))
    }
    return h('div', { className: 'haow-quick' },
      h('fieldset', { className: 'haow-quick-fieldset', disabled: !editable },
        h('ul', { className: 'haow-quick-list', 'aria-label': t.quickListLabel },
          resolved.map(item => h(FieldRow, {
            key: item.path, store, snap, mode, style, field: item.field, block: item.block, lang: code, compact: true,
          })))))
  }

  return { BlockEditor, QuickFields }
}

export { createEditor, haowEditorText, haowEditorBlockGroups, haowEditorFilterBlocks, haowEditorResolvePins, haowEditorScopedLabel, haowEditorParseNumber, haowEditorSnapNumber, haowEditorFormatValue, haowEditorFieldHint, haowEditorCleanFont, haowEditorCleanColor, haowEditorColorHex6, haowEditorColorFromPicker, haowEditorFontMatches, haowEditorFontFamilies, haowEditorFontInstalled, haowEditorFontAliasesFor, haowEditorFontCss, haowEditorFontErrorCode, haowEditorFontErrorText, haowEditorLoadFonts, haowEditorCommonFonts }
