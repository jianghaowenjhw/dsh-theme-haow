// HaoW v0.2 client shell: the dynamic stylesheet overlay, the standalone
// settings page, the native session sidebar section and the session-header
// reopen entry. Only this module touches slots, locale, theme tokens and the
// context menu; editing controls come from editor.js and reading CSS from
// typography.js, wired together through the preference store in preferences.js.

import { blocks } from './schema.js'
import { tokens } from './palette.js'
import { viewStore } from './preferences.js'
import { createBridge } from './bridge.js'
import { createEditor } from './editor.js'
import { stylesheet } from './typography.js'

const haowUiMessages = {
  zh: {
    navLabel: 'HaoW 排版',
    panelLabel: 'HaoW 排版',
    title: 'HaoW 排版',
    lead: '面向中文长文、公式与代码的双模阅读排版。配色跟随 DSH 外观，改动只保存在本机当前客户端。',
    currentAppearance: '当前外观',
    modeLight: '浅色 · 青笺',
    modeDark: '深色 · 松烟',
    modeLightShort: '浅色',
    modeDarkShort: '深色',
    baseNameLight: '青笺',
    baseNameDark: '松烟',
    originalPaper: '青笺（原版）',
    originalInk: '松烟（原版）',
    copySuffix: '副本',
    styleSectionTitle: '当前配置',
    styleLabel: '选择配置',
    dirtyBadge: '未保存',
    savedBadge: '已保存',
    save: '保存',
    saveAs: '另存为…',
    discard: '撤销修改',
    delete: '删除',
    exportJson: '导出 JSON',
    importJson: '导入 JSON',
    copyLayoutToLight: '复制排版到浅色',
    copyLayoutToDark: '复制排版到深色',
    reload: '重新读取',
    loading: '正在读取本机配置…',
    loadErrorPrefix: '读取配置失败：',
    retry: '重试',
    temporaryNotice: '宿主文件存储不可用，已回退到浏览器本地存储（仅本机当前客户端）。',
    localSourceNote: '当前配置来自浏览器本地回退存储。',
    readonlyNotice: '当前为只读状态，无法保存修改。',
    warningsPrefix: '提示：',
    dismiss: '关闭',
    nameRequired: '请先输入配置名称。',
    dialogSaveAs: '另存为新配置',
    dialogCopy: '复制排版到另一外观',
    dialogName: '配置名称',
    dialogNamePlaceholder: '给这套配置起个名字',
    dialogTarget: '目标外观',
    dialogCurrentTarget: '保存到当前模式（另存并选中新配置）',
    dialogOtherTarget: '保存到另一模式，仅复制排版（不带自定义配色）',
    dialogSameHint: '原版不能直接覆盖；另存后会选中新配置，可以继续调整。',
    dialogCopyHint: '跨明暗只带排版、字体与开关，不带颜色；新配置会出现在另一模式并被选中。',
    dialogConfirmSaveAs: '另存',
    dialogConfirmCopy: '复制',
    dialogCancel: '取消',
    dialogStale: '当前配置或外观已变化，本次操作已取消。请重新打开后再试。',
    dirtySwitch: '当前配置有未保存的修改，请选择如何处理后再切换。',
    saveAndSwitch: '保存并切换',
    discardAndSwitch: '放弃修改并切换',
    deleteTitle: '删除配置',
    deletePrompt: '确定删除这个配置吗？',
    deleteDirty: '它还有未保存的修改，删除后会一并丢弃。',
    deleteIrreversible: '删除后无法恢复，原版不受影响。',
    confirmDelete: '确认删除',
    cancel: '取消',
    importTitle: '导入 JSON 配置',
    importHint: '选择导出的 .json 文件，或把 JSON 粘贴到下面。导入会新增一套配置，不会覆盖已有配置。',
    importFile: '选择文件…',
    importPlaceholder: '在这里粘贴 Haow 配置 JSON…',
    importSubmit: '导入',
    importEmpty: '请先选择文件或粘贴 JSON。',
    importFileError: '无法读取该文件。',
    importTooLarge: '文件太大，请选择小于 512 KB 的 Haow 配置。',
    importFilePicked: '已读取：',
    editTitle: '逐块属性',
    editHint: '按块调整字体、字号、行高、间距与颜色。拖动或输入都会立即预览；保存前只是本页草稿。',
    previewTitle: '实时样例',
    previewHint: '样例与当前模式使用同一套规则，展示标题、正文、引用、列表、表格、代码与公式。',
    panelCardTitle: '会话右栏与图钉',
    panelShow: '在会话右栏显示 HaoW 排版面板',
    panelShowHint: '这是全局外观设置，不绑定某一条会话。隐藏后右栏不留空白；需要时可在会话右上角 ··· 菜单重新打开。',
    switcherShow: '在面板中显示风格切换器',
    switcherShowHint: '关闭后，右栏只保留图钉字段的快捷调整。',
    pinsTitle: '图钉字段',
    pinsEmpty: '还没有图钉字段。在「逐块属性」里点击字段旁的图钉，就能把它固定到这里，在会话右栏随手调整。',
    unpin: '取消图钉',
    exportDone: '已生成 JSON 文件并开始下载（包含当前草稿）。',
    exportFailed: '导出失败：当前没有可导出的配置。',
    footerNote: 'HaoW 只修改当前客户端的阅读排版：不写入会话记录，也不修改 DSH 的字体、字号与外观偏好。草稿在保存后才写入本机。',
    quickTitle: '快捷调整',
    panelGlobal: '全局生效 · 不写入会话记录',
    otherDirtyNotice: '另一个外观模式还有未保存的修改；切换 DSH 外观后才能继续处理它。',
    opFailedPrefix: '操作未完成：',
    errDirty: '请先处理未保存的修改。',
    errReadonly: '当前为只读状态。',
    errNotReady: '配置仍在加载，请稍候。',
    errMissing: '找不到这套配置。',
    errOriginal: '原版不能删除。',
    errInvalidValue: '这个取值无效。',
    errInvalidRequest: '这个操作请求无效。',
    errWriteFailed: '写入本机文件失败。',
    errInvalidStyle: '配置内容不符合 Haow 格式。',
    errInvalidJson: '不是有效的 JSON。',
    errInvalidSettings: '外观设置无效。',
    errDisposed: '视图已关闭。',
    errLoading: '仍在加载中。',
    errInternal: '内部错误。',
    menuOpenPanel: '在会话面板显示 HaoW 排版',
    'notice.discarded': '已放弃未保存的修改。',
    'notice.external-pending': '其他窗口修改了配置；当前有未保存的草稿，没有自动刷新。',
    'notice.imported': '配置已导入。',
    'notice.readonly': '当前为只读状态，无法修改配置。',
    'notice.promoted': '已把浏览器本地回退的配置保存到宿主存储。',
    'notice.fallback-ignored': '浏览器本地回退数据无法读取，已忽略且未覆盖；正在使用宿主配置。',
    'notice.migrated-failed': '第一版设置未能迁移，原数据保持原样。',
    'notice.internal': '操作没有完成，请稍后重试。',
    'notice.load-failed': '读取配置失败。',
    'notice.local-fallback': '宿主文件存储不可用，已回退到浏览器本地存储。',
    'notice.memory-only': '浏览器本地存储也不可写，修改仅在当前页面有效。',
    'notice.migrated-temporary': '已迁移第一版的设置，但存储不可写，仅在当前页面有效。',
    'notice.migrated': '已把第一版的设置迁移为新的排版配置。',
    'notice.panel': '已更新右栏显示设置。',
    'notice.pinned': '已更新图钉字段。',
    'notice.reloaded': '已重新读取本机配置。',
    'notice.removed-settings-unsaved': '已删除配置，但当前选择未能保存。',
    'notice.removed': '已删除配置。',
    'notice.saved-as-copy': '已另存为新配置，并把排版复制到另一外观（不含配色）。',
    'notice.saved-as': '已另存为新配置。',
    'notice.saved-temporary': '已保存，但本地存储不可写，修改仅在当前页面有效。',
    'notice.saved': '已保存当前配置。',
    'notice.settings-temporary': '设置已应用，但本地存储不可写，仅在当前页面有效。',
    'notice.switched': '已切换当前配置。',
    'notice.switcher': '已更新面板切换器设置。',
    'notice.synced': '已同步其他窗口的修改。',
    'notice.saved-as-temporary': '已另存为新配置，但本地存储不可写，仅在当前页面有效。',
    'notice.saved-as-settings-failed': '已另存为新配置，但当前选择未能保存。',
  },
  en: {
    navLabel: 'HaoW typography',
    panelLabel: 'HaoW typography',
    title: 'HaoW typography',
    lead: 'A two-mode reading layout for long-form Chinese text, formulas and code. Colors follow DSH appearance; changes stay on this client.',
    currentAppearance: 'Current appearance',
    modeLight: 'Light · Paper',
    modeDark: 'Dark · Ink',
    modeLightShort: 'Light',
    modeDarkShort: 'Dark',
    baseNameLight: 'Paper',
    baseNameDark: 'Ink',
    originalPaper: 'Paper (original)',
    originalInk: 'Ink (original)',
    copySuffix: 'copy',
    styleSectionTitle: 'Current style',
    styleLabel: 'Choose a style',
    dirtyBadge: 'Unsaved',
    savedBadge: 'Saved',
    save: 'Save',
    saveAs: 'Save as…',
    discard: 'Revert changes',
    delete: 'Delete',
    exportJson: 'Export JSON',
    importJson: 'Import JSON',
    copyLayoutToLight: 'Copy layout to light',
    copyLayoutToDark: 'Copy layout to dark',
    reload: 'Reload',
    loading: 'Loading this client’s styles…',
    loadErrorPrefix: 'Could not load styles: ',
    retry: 'Retry',
    temporaryNotice: 'Host file storage is unavailable. Using the browser-local fallback for this client only.',
    localSourceNote: 'Styles currently come from the browser-local fallback store.',
    readonlyNotice: 'Read-only: changes cannot be saved.',
    warningsPrefix: 'Notes: ',
    dismiss: 'Dismiss',
    nameRequired: 'Enter a style name first.',
    dialogSaveAs: 'Save as a new style',
    dialogCopy: 'Copy layout to the other appearance',
    dialogName: 'Style name',
    dialogNamePlaceholder: 'Name this style',
    dialogTarget: 'Target appearance',
    dialogCurrentTarget: 'Save in the current mode (new style selected)',
    dialogOtherTarget: 'Save in the other mode, layout only (no custom colors)',
    dialogSameHint: 'The original cannot be overwritten. The new style is selected and ready to edit.',
    dialogCopyHint: 'Copying across light/dark keeps layout, fonts and switches, but no colors. The new style becomes selected in the other mode.',
    dialogConfirmSaveAs: 'Save as',
    dialogConfirmCopy: 'Copy',
    dialogCancel: 'Cancel',
    dialogStale: 'The current style or appearance changed, so this action was cancelled. Reopen it and try again.',
    dirtySwitch: 'This style has unsaved changes. Choose how to handle them before switching.',
    saveAndSwitch: 'Save and switch',
    discardAndSwitch: 'Discard and switch',
    deleteTitle: 'Delete style',
    deletePrompt: 'Delete this style?',
    deleteDirty: 'Its unsaved edits will also be discarded.',
    deleteIrreversible: 'This cannot be undone. The originals are not affected.',
    confirmDelete: 'Delete',
    cancel: 'Cancel',
    importTitle: 'Import a JSON style',
    importHint: 'Choose an exported .json file, or paste its JSON below. Import adds a new style and never overwrites an existing one.',
    importFile: 'Choose a file…',
    importPlaceholder: 'Paste Haow style JSON here…',
    importSubmit: 'Import',
    importEmpty: 'Choose a file or paste JSON first.',
    importFileError: 'That file could not be read.',
    importTooLarge: 'That file is too large. Choose a Haow style under 512 KB.',
    importFilePicked: 'Loaded: ',
    editTitle: 'Block typography',
    editHint: 'Tune fonts, sizes, leading, spacing and colors per block. Drag or type to preview at once; nothing is written until you save.',
    previewTitle: 'Live sample',
    previewHint: 'The sample uses the same rules as the current mode: headings, prose, quotes, lists, tables, code and formulas.',
    panelCardTitle: 'Session panel & pins',
    panelShow: 'Show the HaoW typography panel in the session sidebar',
    panelShowHint: 'This is a global appearance setting, not bound to a session. Hiding leaves no gap; reopen it from the session ··· menu when needed.',
    switcherShow: 'Show the style switcher in the panel',
    switcherShowHint: 'When off, the sidebar keeps only the pinned quick fields.',
    pinsTitle: 'Pinned fields',
    pinsEmpty: 'No pinned fields yet. Use the pin beside a field under “Block typography” to add it here and tune it from the session sidebar.',
    unpin: 'Unpin',
    exportDone: 'The JSON file has been generated and the download started (unsaved edits included).',
    exportFailed: 'Export failed: there is no style to export.',
    footerNote: 'HaoW only changes reading typography on this client. It writes nothing into session logs and does not change DSH font, size or appearance preferences. Drafts reach disk only when saved.',
    quickTitle: 'Quick tuning',
    panelGlobal: 'Applies globally · never written to session logs',
    otherDirtyNotice: 'The other appearance still has unsaved edits; switch DSH appearance to resume them.',
    opFailedPrefix: 'That did not work: ',
    errDirty: 'Resolve the unsaved changes first.',
    errReadonly: 'The styles are read-only.',
    errNotReady: 'Styles are still loading.',
    errMissing: 'That style could not be found.',
    errOriginal: 'The original style cannot be deleted.',
    errInvalidValue: 'That value is not valid.',
    errInvalidRequest: 'That request is not valid.',
    errWriteFailed: 'Writing to local files failed.',
    errInvalidStyle: 'That style is not valid Haow data.',
    errInvalidJson: 'That is not valid JSON.',
    errInvalidSettings: 'Those appearance settings are not valid.',
    errDisposed: 'The view is closed.',
    errLoading: 'Still loading.',
    errInternal: 'Internal error.',
    menuOpenPanel: 'Show HaoW typography in the session panel',
    'notice.discarded': 'Unsaved changes reverted.',
    'notice.external-pending': 'Another window changed the styles while this page has unsaved edits; nothing was refreshed.',
    'notice.imported': 'Style imported.',
    'notice.readonly': 'Read-only: styles cannot be changed.',
    'notice.promoted': 'The browser-local fallback was saved to host storage.',
    'notice.fallback-ignored': 'The browser-local fallback could not be read; it was left untouched and is being ignored. Host styles are in use.',
    'notice.migrated-failed': 'First-edition settings could not be migrated; the old data was left untouched.',
    'notice.internal': 'The operation could not be completed.',
    'notice.load-failed': 'Could not load the styles.',
    'notice.local-fallback': 'Host file storage is unavailable; using the browser-local fallback.',
    'notice.memory-only': 'Browser storage is not writable either; changes last only while this page stays open.',
    'notice.migrated-temporary': 'First-edition settings were migrated in memory only.',
    'notice.migrated': 'First-edition settings were migrated to a new style.',
    'notice.panel': 'Sidebar panel preference updated.',
    'notice.pinned': 'Pinned fields updated.',
    'notice.reloaded': 'Styles reloaded from this client.',
    'notice.removed-settings-unsaved': 'Style deleted, but the active choice could not be saved.',
    'notice.removed': 'Style deleted.',
    'notice.saved-as-copy': 'Saved as a new style and copied its layout to the other appearance (no colors).',
    'notice.saved-as': 'Saved as a new style.',
    'notice.saved-temporary': 'Saved, but local storage is not writable; the style lasts only on this page.',
    'notice.saved': 'Current style saved.',
    'notice.settings-temporary': 'Setting applied, but local storage is not writable; it lasts only on this page.',
    'notice.switched': 'Current style switched.',
    'notice.switcher': 'Panel style-switcher preference updated.',
    'notice.synced': 'Refreshed after external changes.',
    'notice.saved-as-temporary': 'Saved as a new style, but local storage is not writable; it lasts only on this page.',
    'notice.saved-as-settings-failed': 'Saved as a new style, but the active choice could not be saved.',
  },
}

const haowUiFieldIndex = new Map()
for (const haowUiBlock of blocks) {
  for (const haowUiFieldDef of haowUiBlock.fields) {
    haowUiFieldIndex.set(haowUiBlock.id + '.' + haowUiFieldDef.key, { block: haowUiBlock, field: haowUiFieldDef })
  }
}

function haowUiFieldLabel(path, lang) {
  const entry = haowUiFieldIndex.get(path)
  if (!entry) return path
  if (lang === 'zh') return entry.block.zh + ' · ' + entry.field.zh
  return entry.block.en + ' · ' + entry.field.en
}

const haowUiReasonKeys = {
  'name-required': 'nameRequired',
  'dirty': 'errDirty',
  'readonly': 'errReadonly',
  'not-ready': 'errNotReady',
  'missing': 'errMissing',
  'original': 'errOriginal',
  'invalid-value': 'errInvalidValue',
  'unknown-field': 'errInvalidValue',
  'invalid-request': 'errInvalidRequest',
  'write-failed': 'errWriteFailed',
  'invalid-style': 'errInvalidStyle',
  'invalid-json': 'errInvalidJson',
  'invalid-settings': 'errInvalidSettings',
  'disposed': 'errDisposed',
  'loading': 'errLoading',
  'internal': 'errInternal',
  'needSaveAs': 'nameRequired',
}

const haowUiNoticeCodes = new Set([
  'discarded', 'external-pending', 'imported', 'internal', 'load-failed', 'local-fallback', 'memory-only',
  'migrated-temporary', 'migrated', 'migrated-failed', 'panel', 'pinned', 'promoted', 'fallback-ignored', 'readonly',
  'reloaded', 'removed-settings-unsaved', 'removed', 'saved-as-copy', 'saved-as', 'saved-temporary', 'saved',
  'settings-temporary', 'switched', 'switcher', 'synced', 'saved-as-temporary', 'saved-as-settings-failed',
])

function haowUiResultError(result, t) {
  const reason = result && result.reason
  const key = reason && haowUiReasonKeys[reason]
  if (key) return t(key)
  const detail = result && (result.error || result.message)
  return detail ? t('opFailedPrefix') + detail : t('opFailedPrefix')
}

function haowUiThrownError(error, t) {
  const detail = error && error.message ? error.message : String(error)
  return detail ? t('opFailedPrefix') + detail : t('opFailedPrefix')
}

const haowUiNoticeErrorKeys = {
  'readonly': 'errReadonly',
  'invalid-value': 'errInvalidValue',
  'unknown-field': 'errInvalidValue',
  'invalid-request': 'errInvalidRequest',
  'invalid-style': 'errInvalidStyle',
  'invalid-json': 'errInvalidJson',
  'write-failed': 'errWriteFailed',
  'not-ready': 'errNotReady',
  'internal': 'errInternal',
}

function haowUiNoticeText(notice, t, lang) {
  if (!notice) return ''
  // Chinese notices from the store carry names, counts and recovery advice;
  // keep that detail. Other languages use the short localized templates.
  if (lang === 'zh' && typeof notice.text === 'string' && notice.text) return notice.text
  if (haowUiNoticeCodes.has(notice.code)) return t('notice.' + notice.code)
  const key = haowUiNoticeErrorKeys[notice.code]
  if (key) return t(key)
  return notice.text || ''
}

function haowUiBannerKind(kind) {
  return kind === 'error' || kind === 'warn' || kind === 'success' ? kind : 'info'
}

function haowUiStyleLabel(style, t) {
  if (!style) return ''
  if (style.id === 'default') return t(style.mode === 'light' ? 'originalPaper' : 'originalInk')
  return style.name || style.id
}

function haowUiStyleName(style, t) {
  if (!style) return ''
  if (style.id === 'default') return t(style.mode === 'light' ? 'baseNameLight' : 'baseNameDark')
  return style.name || style.id
}

function haowUiCopyName(style, t) {
  return haowUiStyleName(style, t) + ' ' + t('copySuffix')
}

function haowUiModeTitle(mode, t) {
  return t(mode === 'dark' ? 'modeDark' : 'modeLight')
}

function haowUiDownload(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  link.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
}

// `connection` is required so apply() waits for the transport before the
// store's first load; bridge.js still reads it lazily through ctx.get.
export const inject = ['slots', 'theme', 'locale', 'contextMenus', 'connection']

export function register(ctx, React, id, css) {
  const h = React.createElement
  const store = viewStore(ctx, id + ':view:v1', createBridge(ctx))
  const editor = createEditor(React)
  const BlockEditor = editor.BlockEditor
  const QuickFields = editor.QuickFields

  const localeSubscribe = listener => ctx.locale.subscribe(listener)
  const localeSnapshot = () => {
    const snapshot = ctx.locale.getSnapshot()
    return snapshot && snapshot.active ? snapshot.active : 'en'
  }

  function useLang() {
    const active = React.useSyncExternalStore(localeSubscribe, localeSnapshot, localeSnapshot)
    return String(active || 'en').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en'
  }

  function banner(t, kind, key, text, onClose, action) {
    return h('div', { key, className: 'haow-banner', 'data-kind': kind, role: kind === 'error' ? 'alert' : 'status' },
      h('span', { className: 'haow-banner-text' }, text),
      action
        ? h('button', { type: 'button', className: 'haow-btn haow-btn-small', onClick: action.onClick }, action.label)
        : null,
      onClose
        ? h('button', { type: 'button', className: 'haow-banner-close', 'aria-label': t('dismiss'), title: t('dismiss'), onClick: onClose }, '×')
        : null
    )
  }

  function saveDialog(t, mode, other, flow) {
    const dialog = flow.dialog
    if (!dialog) return null
    const copying = dialog.targetMode !== mode
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        flow.closeDialog()
      }
    }
    return h('div', { className: 'haow-dialog', role: 'dialog', 'aria-label': copying ? t('dialogCopy') : t('dialogSaveAs'), onKeyDown: closeOnEscape },
      h('h2', { className: 'haow-dialog-title' }, copying ? t('dialogCopy') : t('dialogSaveAs')),
      h('p', { className: 'haow-dialog-hint' }, copying ? t('dialogCopyHint') : t('dialogSameHint')),
      h('label', { className: 'haow-field' },
        h('span', { className: 'haow-field-caption' }, t('dialogName')),
        h('input', {
          className: 'haow-input', type: 'text', maxLength: 80, value: dialog.name,
          placeholder: t('dialogNamePlaceholder'), 'aria-label': t('dialogName'), autoFocus: true,
          onChange: event => flow.updateDialog({ name: event.target.value }),
          onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); void flow.submitDialog() } },
        })
      ),
      dialog.afterSwitch === null
        ? h('fieldset', { className: 'haow-targets' },
            h('legend', { className: 'haow-field-caption' }, t('dialogTarget')),
            h('label', { className: 'haow-radio' },
              h('input', { type: 'radio', checked: dialog.targetMode === mode, onChange: () => flow.updateDialog({ targetMode: mode }) }),
              h('span', null, t('dialogCurrentTarget'))
            ),
            h('label', { className: 'haow-radio' },
              h('input', { type: 'radio', checked: dialog.targetMode !== mode, onChange: () => flow.updateDialog({ targetMode: other }) }),
              h('span', null, t('dialogOtherTarget'))
            )
          )
        : null,
      h('div', { className: 'haow-dialog-actions' },
        h('button', { type: 'button', className: 'haow-btn haow-btn-ghost', onClick: flow.closeDialog }, t('dialogCancel')),
        h('button', { type: 'button', className: 'haow-btn haow-btn-primary', onClick: () => { void flow.submitDialog() } }, copying ? t('dialogConfirmCopy') : t('dialogConfirmSaveAs'))
      )
    )
  }

  function useSwitchFlow(mode, style, t) {
    const [pendingSwitch, setPendingSwitch] = React.useState(null)
    const [dialog, setDialog] = React.useState(null)
    const [localError, setLocalError] = React.useState(null)

    // Light and dark keep independent styles and drafts. A confirm bar or
    // dialog opened for the old appearance must not act on the new one, so
    // every transient decision is dropped when the DSH appearance changes.
    React.useEffect(() => {
      setPendingSwitch(null)
      setDialog(null)
      setLocalError(null)
    }, [mode])

    const clearError = () => { setLocalError(null) }
    const fail = result => { setLocalError(haowUiResultError(result, t)); return false }

    function reset() {
      setPendingSwitch(null)
      setDialog(null)
      setLocalError(null)
    }

    function openDialog(options) {
      clearError()
      const targetMode = options && options.targetMode ? options.targetMode : mode
      setDialog({
        baseMode: mode,
        baseId: style.id,
        targetMode,
        name: options && typeof options.name === 'string' ? options.name : haowUiCopyName(style, t),
        afterSwitch: options && options.afterSwitch ? options.afterSwitch : null,
      })
    }

    function closeDialog() {
      setDialog(null)
      clearError()
    }

    function updateDialog(patch) {
      setDialog(current => current ? Object.assign({}, current, patch) : current)
    }

    async function chooseStyle(targetId) {
      if (dialog) return false
      clearError()
      if (!targetId || targetId === style.id) return true
      let result
      try { result = await store.switchStyle(mode, targetId) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
      if (result && result.ok) { setPendingSwitch(null); return true }
      if (result && result.reason === 'dirty') { setPendingSwitch(targetId); return false }
      return fail(result)
    }

    function cancelPendingSwitch() {
      setPendingSwitch(null)
      clearError()
    }

    async function discardAndSwitch() {
      const targetId = pendingSwitch
      clearError()
      if (!targetId) return true
      let result
      try {
        // `force` makes the store drop the draft only after its settings write
        // succeeds; a failed write leaves the draft intact for a retry.
        result = await store.switchStyle(mode, targetId, { force: true })
      } catch (error) {
        setLocalError(haowUiThrownError(error, t))
        return false
      }
      if (result && result.ok) { setPendingSwitch(null); return true }
      return fail(result)
    }

    async function saveAndSwitch() {
      const targetId = pendingSwitch
      clearError()
      if (!targetId) return true
      if (style.id === 'default') {
        openDialog({ targetMode: mode, name: haowUiCopyName(style, t), afterSwitch: targetId })
        return false
      }
      let result
      try { result = await store.save(mode) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
      if (result && result.ok) {
        let moved
        try { moved = await store.switchStyle(mode, targetId) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
        if (moved && moved.ok) { setPendingSwitch(null); return true }
        return fail(moved)
      }
      if (result && result.reason === 'needSaveAs') {
        openDialog({ targetMode: mode, name: haowUiCopyName(style, t), afterSwitch: targetId })
        return false
      }
      return fail(result)
    }

    async function submitDialog() {
      if (!dialog) return false
      // The dialog belongs to the style and appearance it was opened for.
      // Another panel (or any other switch) may have moved on while it sat
      // open, so never save the current draft as a different configuration.
      if (dialog.baseMode !== mode || dialog.baseId !== style.id) {
        setDialog(null)
        setPendingSwitch(null)
        setLocalError(t('dialogStale'))
        return false
      }
      const name = String(dialog.name || '').trim()
      if (!name) { setLocalError(t('nameRequired')); return false }
      clearError()
      let result
      try { result = await store.saveAs(mode, name, dialog.targetMode) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
      if (!result || !result.ok) return fail(result)
      const afterSwitch = dialog.afterSwitch
      setDialog(null)
      if (afterSwitch) {
        let moved
        try { moved = await store.switchStyle(mode, afterSwitch) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
        if (moved && moved.ok) { setPendingSwitch(null); return true }
        return fail(moved)
      }
      return true
    }

    async function saveCurrent() {
      clearError()
      if (style.id === 'default') {
        openDialog({ targetMode: mode, name: haowUiCopyName(style, t), afterSwitch: null })
        return false
      }
      let result
      try { result = await store.save(mode) } catch (error) { setLocalError(haowUiThrownError(error, t)); return false }
      if (result && result.ok) return true
      if (result && result.reason === 'needSaveAs') {
        openDialog({ targetMode: mode, name: haowUiCopyName(style, t), afterSwitch: null })
        return false
      }
      return fail(result)
    }

    async function discardCurrent() {
      clearError()
      try {
        const result = await store.discard(mode)
        if (result && result.ok === false) return fail(result)
        setPendingSwitch(null)
        return true
      } catch (error) {
        setLocalError(haowUiThrownError(error, t))
        return false
      }
    }

    return {
      pendingSwitch, dialog, localError,
      clearError, setLocalError, fail, reset,
      openDialog, closeDialog, updateDialog,
      chooseStyle, cancelPendingSwitch, discardAndSwitch, saveAndSwitch,
      submitDialog, saveCurrent, discardCurrent,
    }
  }

  function Styles(props) {
    React.useSyncExternalStore(store.subscribe, store.snapshot)
    const scheme = props.useTheme(state => state.active.colorScheme)
    const mode = scheme === 'dark' ? 'dark' : 'light'
    const style = store.current(mode)
    const sheet = React.useMemo(() => stylesheet(style, css), [style, mode])
    return h('style', { 'data-haow-styles': '', 'data-haow-mode': mode }, sheet)
  }

  function Sample(props) {
    const zh = props.lang === 'zh'
    return h('article', { 'aria-label': zh ? '排版样例' : 'Typography sample' },
      h('h1', null, zh ? '青笺与松烟' : 'Paper and Ink'),
      h('p', null,
        zh ? '在有序数组中查找一个数：先与中间元素比较，每次把范围减半，所以时间复杂度是 ' : 'Search a sorted array by comparing the target with the middle item. Each step halves the range, so the time complexity is ',
        h('code', null, 'O(log n)'),
        zh ? '。' : '.'
      ),
      h('h2', null, zh ? '二分查找' : 'Binary search'),
      h('p', null,
        zh ? '这段样例同时展示' : 'This sample shows ',
        h('strong', null, zh ? '中西文混排' : 'bold emphasis'),
        zh ? '、' : ', ',
        h('em', null, zh ? '楷体强调' : 'italic emphasis'),
        zh ? '、' : ', ',
        h('a', { href: '#haow-sample', onClick: event => { event.preventDefault() } }, zh ? '链接' : 'links'),
        zh ? '与' : ' and ',
        h('code', null, 'inline code'),
        zh ? '。中文说明与英文说明各用独立的字体和字号。' : '. Chinese and Latin annotations each use their own font and size.'
      ),
      h('blockquote', null, h('p', null, zh ? '先让代码正确，再让它清晰。' : 'First make it correct, then make it clear.')),
      h('h3', null, zh ? '查找步骤' : 'Search steps'),
      h('ul', null,
        h('li', null, zh ? '比较中间元素与目标值。' : 'Compare the middle item with the target.'),
        h('li', null,
          zh ? '缩小一半的查找范围，然后：' : 'Halve the search range, then:',
          h('ol', null,
            h('li', null, zh ? '目标更大，向右查找。' : 'Target is larger: search right.'),
            h('li', null, zh ? '目标更小，向左查找。' : 'Target is smaller: search left.')
          )
        ),
        h('li', null, zh ? '直到找到目标，或范围为空。' : 'Stop when the target is found or the range is empty.')
      ),
      h('div', { className: 'md-table-wrap tableScroll md-table-wide', tabIndex: 0 },
        h('table', null,
          h('thead', null,
            h('tr', null,
              h('th', null, zh ? '算法' : 'Algorithm'),
              h('th', null, zh ? '复杂度' : 'Complexity'),
              h('th', null, zh ? '说明' : 'Note')
            )
          ),
          h('tbody', null,
            h('tr', null,
              h('td', null, zh ? '二分查找' : 'Binary search'),
              h('td', null, h('code', null, 'O(log n)')),
              h('td', null, zh ? '每次减半' : 'Halves each step')
            ),
            h('tr', null,
              h('td', null, zh ? '快速排序' : 'Quicksort'),
              h('td', null, h('code', null, 'O(n log n)')),
              h('td', null, zh ? '平均情况' : 'Average case')
            ),
            h('tr', null,
              h('td', null, zh ? '冒泡排序' : 'Bubble sort'),
              h('td', null, h('code', null, 'O(n²)')),
              h('td', null, zh ? '相邻交换' : 'Adjacent swaps')
            )
          )
        )
      ),
      h('p', null,
        h('svg', {
          className: 'image', viewBox: '0 0 320 86', role: 'img',
          'aria-label': zh ? '二分查找示意：每次排除一半的区间' : 'Binary search diagram: half of the range is ruled out each time',
          style: { display: 'block', width: '100%', height: 'auto' },
        },
          h('rect', { x: 1, y: 1, width: 318, height: 84, rx: 10, fill: 'var(--dsw-alias-markdown-inline-code)', stroke: 'var(--dsw-alias-border-l2)' }),
          [0, 1, 2, 3, 4, 5, 6, 7].map(index => h('rect', {
            key: index, x: 22 + index * 35, y: 22, width: 26, height: 24, rx: 4,
            fill: index === 3 ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-bg-base)',
            stroke: 'var(--dsw-alias-border-l2)',
          })),
          h('text', { x: 160, y: 70, textAnchor: 'middle', fontSize: 11, fill: 'var(--dsw-alias-label-secondary)' },
            zh ? '中间元素 → 每次排除一半' : 'middle item → half ruled out each step')
        )
      ),
      h('hr'),
      h('h4', null, zh ? '公式与代码' : 'Formulas and code'),
      h('p', null,
        zh ? '行内公式 ' : 'Inline formula ',
        h('span', { className: 'katex' },
          'O(n)',
          h('span', { className: 'cjk_fallback' }, '，线性时间'),
          h('span', { className: 'mord text' }, ' · linear time')
        ),
        zh ? ' 与行内代码 ' : ' and inline code ',
        h('code', null, 'array[mid]'),
        zh ? ' 并排。' : ' side by side.'
      ),
      h('div', { className: 'katex-display' },
        h('span', { className: 'katex' },
          'T(n) = 2T(n/2) + O(n)',
          h('span', { className: 'cjk_fallback' }, '，其中 n 是数组长度'),
          h('span', { className: 'mord text' }, ' · where n is the array length')
        )
      ),
      h('div', { className: 'md-code-block' },
        h('div', { 'data-code-block-banner': '' }, 'python'),
        h('div', { 'data-code-block-content': '' },
          h('pre', { className: 'shiki' },
            h('code', null, [
              'def binary_search(items, target):',
              '    low, high = 0, len(items) - 1',
              '    while low <= high:',
              '        mid = (low + high) // 2',
              '        if items[mid] == target:',
              '            return mid',
              '        if items[mid] < target:',
              '            low = mid + 1',
              '        else:',
              '            high = mid - 1',
              '    return -1',
            ].join('\n'))
          )
        )
      ),
      h('h5', null, zh ? '五级标题' : 'Heading five'),
      h('h6', null, zh ? '六级标题' : 'Heading six'),
      h('p', null, zh ? '标题、正文、引用、列表、表格、代码与公式都会随字段的修改即时更新。' : 'Headings, prose, quotes, lists, tables, code and formulas all update as you edit their fields.')
    )
  }

  function Page(props) {
    const t = props.t
    const useTheme = props.useTheme
    const lang = useLang()
    const snap = React.useSyncExternalStore(store.subscribe, store.snapshot)
    const scheme = useTheme(state => state.active.colorScheme)
    const mode = scheme === 'dark' ? 'dark' : 'light'
    const style = store.current(mode)
    const flow = useSwitchFlow(mode, style, t)
    const [pendingDelete, setPendingDelete] = React.useState(null)
    const [importDialog, setImportDialog] = React.useState(null)
    const [flash, setFlash] = React.useState(null)

    // Page-local decisions belong to one appearance only (see useSwitchFlow).
    React.useEffect(() => {
      setPendingDelete(null)
      setImportDialog(null)
      setFlash(null)
    }, [mode])

    const editable = Boolean(snap.ready && !snap.readOnly && !snap.loading)
    const dirty = Boolean(snap.dirty && snap.dirty[mode])
    const styles = Array.isArray(snap.styles && snap.styles[mode]) ? snap.styles[mode] : []
    const pins = Array.isArray(snap.settings && snap.settings.pins) ? snap.settings.pins : []
    const other = mode === 'light' ? 'dark' : 'light'
    const isUserStyle = style.id !== 'default'
    const deleteTarget = pendingDelete ? styles.find(item => item.id === pendingDelete) : null

    function onChoose(event) {
      setPendingDelete(null)
      setImportDialog(null)
      void flow.chooseStyle(event.target.value)
    }

    function openFlowDialog(options) {
      setPendingDelete(null)
      setImportDialog(null)
      flow.openDialog(options)
    }

    async function onReload() {
      flow.clearError()
      setFlash(null)
      try {
        const result = await store.reload()
        if (result && result.ok === false) flow.setLocalError(haowUiResultError(result, t))
      } catch (error) {
        flow.setLocalError(haowUiThrownError(error, t))
      }
    }

    function onExport() {
      flow.clearError()
      setFlash(null)
      let text = null
      try { text = store.exportStyle(mode) } catch (error) { text = null }
      if (!text) { setFlash({ kind: 'error', text: t('exportFailed') }); return }
      try {
        haowUiDownload('haow-' + style.id + '-' + mode + '.json', text)
        setFlash({ kind: 'success', text: t('exportDone') })
      } catch (error) {
        setFlash({ kind: 'error', text: t('exportFailed') })
      }
    }

    function openImport() {
      flow.cancelPendingSwitch()
      flow.closeDialog()
      setPendingDelete(null)
      flow.clearError()
      setFlash(null)
      setImportDialog({ text: '', error: null, fileName: '' })
    }

    function closeImport() {
      setImportDialog(null)
    }

    async function onImportFile(event) {
      const input = event.target
      const file = input && input.files && input.files[0]
      if (!file) return
      try { input.value = '' } catch (error) { /* the browser may reject clearing a file input */ }
      if (file.size > 512 * 1024) {
        setImportDialog(current => current ? Object.assign({}, current, { error: t('importTooLarge') }) : current)
        return
      }
      try {
        const text = await file.text()
        setImportDialog(current => current ? Object.assign({}, current, { text, error: null, fileName: file.name }) : current)
      } catch (error) {
        setImportDialog(current => current ? Object.assign({}, current, { error: t('importFileError') }) : current)
      }
    }

    async function submitImport() {
      if (!importDialog) return
      const text = String(importDialog.text || '').trim()
      if (!text) {
        setImportDialog(current => Object.assign({}, current, { error: t('importEmpty') }))
        return
      }
      let result
      try { result = await store.importStyle(text) } catch (error) {
        setImportDialog(current => Object.assign({}, current, { error: haowUiThrownError(error, t) }))
        return
      }
      if (result && result.ok) { setImportDialog(null); return }
      setImportDialog(current => Object.assign({}, current, { error: haowUiResultError(result, t) }))
    }

    async function confirmDelete() {
      if (!deleteTarget) { setPendingDelete(null); return }
      flow.clearError()
      const targetId = deleteTarget.id
      const needsForce = Boolean(snap.dirty && snap.dirty[mode]) && style.id === targetId
      let result
      try { result = await store.remove(mode, targetId, needsForce ? { force: true } : undefined) } catch (error) {
        flow.setLocalError(haowUiThrownError(error, t))
        return
      }
      if (result && result.ok) setPendingDelete(null)
      else flow.setLocalError(haowUiResultError(result, t))
    }

    const banners = []
    if (snap.loading) banners.push(banner(t, 'info', 'loading', t('loading')))
    if (snap.temporary) banners.push(banner(t, 'warn', 'temporary', t('temporaryNotice')))
    else if (snap.source === 'local') banners.push(banner(t, 'info', 'local', t('localSourceNote')))
    if (snap.dirty && snap.dirty[other]) banners.push(banner(t, 'info', 'otherDirty', t('otherDirtyNotice')))
    if (snap.readOnly && !snap.error) banners.push(banner(t, 'warn', 'readonly', t('readonlyNotice')))
    if (snap.error) {
      banners.push(banner(t, 'error', 'error', t('loadErrorPrefix') + snap.error, null, { label: t('retry'), onClick: () => { void onReload() } }))
    }
    if (snap.warnings && snap.warnings.length) {
      banners.push(banner(t, 'warn', 'warnings', t('warningsPrefix') + snap.warnings.join(lang === 'zh' ? '；' : '; ')))
    }
    if (snap.notice) {
      banners.push(banner(t, haowUiBannerKind(snap.notice.kind), 'notice', haowUiNoticeText(snap.notice, t, lang), () => { store.dismissNotice() }))
    }
    if (flow.localError) banners.push(banner(t, 'error', 'localError', flow.localError, flow.clearError))
    if (flash) banners.push(banner(t, flash.kind || 'info', 'flash', flash.text, () => { setFlash(null) }))

    const styleCard = h('section', { className: 'haow-card haow-stylecard', 'aria-label': t('styleSectionTitle') },
      h('div', { className: 'haow-style-row' },
        h('label', { className: 'haow-select-label' },
          h('span', { className: 'haow-field-caption' }, t('styleLabel')),
          h('select', { className: 'haow-select', value: style.id, 'aria-label': t('styleLabel'), disabled: !editable || Boolean(flow.dialog), onChange: onChoose },
            styles.map(item => h('option', { key: item.id, value: item.id }, haowUiStyleLabel(item, t)))
          )
        ),
        h('span', { className: 'haow-badge', 'data-dirty': dirty ? 'true' : 'false' }, dirty ? t('dirtyBadge') : t('savedBadge'))
      ),
      h('div', { className: 'haow-actions' },
        h('button', { type: 'button', className: 'haow-btn haow-btn-primary', disabled: !editable || !dirty || Boolean(flow.dialog), onClick: () => { setPendingDelete(null); setImportDialog(null); void flow.saveCurrent() } }, t('save')),
        h('button', { type: 'button', className: 'haow-btn', disabled: !editable, onClick: () => { openFlowDialog({ targetMode: mode, name: haowUiCopyName(style, t), afterSwitch: null }) } }, t('saveAs')),
        h('button', { type: 'button', className: 'haow-btn', disabled: !editable || !dirty, onClick: () => { flow.closeDialog(); void flow.discardCurrent() } }, t('discard')),
        isUserStyle ? h('button', { type: 'button', className: 'haow-btn haow-btn-quiet-danger', disabled: !editable, onClick: () => { flow.closeDialog(); flow.cancelPendingSwitch(); setImportDialog(null); setFlash(null); setPendingDelete(style.id) } }, t('delete')) : null,
        h('span', { className: 'haow-actions-gap', 'aria-hidden': 'true' }),
        h('button', { type: 'button', className: 'haow-btn', disabled: snap.loading, onClick: onExport }, t('exportJson')),
        h('button', { type: 'button', className: 'haow-btn', disabled: !editable, onClick: openImport }, t('importJson')),
        h('button', { type: 'button', className: 'haow-btn', disabled: !editable, onClick: () => { openFlowDialog({ targetMode: other, name: haowUiCopyName(style, t), afterSwitch: null }) } }, t(mode === 'light' ? 'copyLayoutToDark' : 'copyLayoutToLight'))
      )
    )

    const pendingSwitchBar = flow.pendingSwitch
      ? h('div', { className: 'haow-confirm', role: 'alert' },
          h('p', { className: 'haow-confirm-text' }, t('dirtySwitch')),
          h('div', { className: 'haow-confirm-actions' },
            h('button', { type: 'button', className: 'haow-btn haow-btn-primary', onClick: () => { void flow.saveAndSwitch() } }, t('saveAndSwitch')),
            h('button', { type: 'button', className: 'haow-btn', onClick: () => { void flow.discardAndSwitch() } }, t('discardAndSwitch')),
            h('button', { type: 'button', className: 'haow-btn haow-btn-ghost', onClick: () => { flow.cancelPendingSwitch() } }, t('cancel'))
          )
        )
      : null

    const deleteBar = deleteTarget
      ? h('div', { className: 'haow-confirm haow-confirm-danger', role: 'alertdialog', 'aria-label': t('deleteTitle') },
          h('div', { className: 'haow-confirm-body' },
            h('p', { className: 'haow-confirm-text' }, t('deletePrompt'), ' ', h('strong', null, haowUiStyleLabel(deleteTarget, t)), ' ', t('deleteIrreversible')),
            snap.dirty && snap.dirty[mode] && style.id === deleteTarget.id
              ? h('p', { className: 'haow-confirm-note' }, t('deleteDirty'))
              : null
          ),
          h('div', { className: 'haow-confirm-actions' },
            h('button', { type: 'button', className: 'haow-btn haow-btn-danger', onClick: () => { void confirmDelete() } }, t('confirmDelete')),
            h('button', { type: 'button', className: 'haow-btn haow-btn-ghost', onClick: () => { setPendingDelete(null) } }, t('cancel'))
          )
        )
      : null

    const importEl = importDialog
      ? h('div', { className: 'haow-dialog', role: 'dialog', 'aria-label': t('importTitle'), onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); closeImport() } } },
          h('h2', { className: 'haow-dialog-title' }, t('importTitle')),
          h('p', { className: 'haow-dialog-hint' }, t('importHint')),
          importDialog.error
            ? h('div', { className: 'haow-banner', 'data-kind': 'error', role: 'alert' }, h('span', { className: 'haow-banner-text' }, importDialog.error))
            : null,
          h('div', { className: 'haow-import-file' },
            h('input', { type: 'file', accept: '.json,application/json', 'aria-label': t('importFile'), onChange: event => { void onImportFile(event) } }),
            importDialog.fileName ? h('span', { className: 'haow-file-name' }, t('importFilePicked') + importDialog.fileName) : null
          ),
          h('textarea', {
            className: 'haow-input haow-textarea', value: importDialog.text, autoFocus: true,
            placeholder: t('importPlaceholder'), 'aria-label': t('importPlaceholder'), spellCheck: false,
            onChange: event => {
              const value = event.target.value
              setImportDialog(current => current ? Object.assign({}, current, { text: value, error: null }) : current)
            },
          }),
          h('div', { className: 'haow-dialog-actions' },
            h('button', { type: 'button', className: 'haow-btn haow-btn-ghost', onClick: closeImport }, t('dialogCancel')),
            h('button', { type: 'button', className: 'haow-btn haow-btn-primary', onClick: () => { void submitImport() } }, t('importSubmit'))
          )
        )
      : null

    const editorCard = h('section', { className: 'haow-card haow-editor-card', 'aria-label': t('editTitle') },
      h('div', { className: 'haow-card-head' }, h('h2', { className: 'haow-card-title' }, t('editTitle'))),
      h('p', { className: 'haow-card-hint' }, t('editHint')),
      (!snap.ready && snap.loading)
        ? h('p', { className: 'haow-placeholder' }, t('loading'))
        : h('fieldset', { className: 'haow-fieldset', disabled: !editable }, h(BlockEditor, { key: mode, store, snap, mode, style, lang }))
    )

    const sideCard = h('section', { className: 'haow-card haow-sidecard', 'aria-label': t('panelCardTitle') },
      h('h2', { className: 'haow-card-title' }, t('panelCardTitle')),
      h('div', { className: 'haow-option' },
        h('label', { className: 'haow-check' },
          h('input', { type: 'checkbox', checked: Boolean(snap.settings.panel), disabled: !editable, onChange: event => { void store.showPanel(event.target.checked) } }),
          h('span', null, t('panelShow'))
        ),
        h('p', { className: 'haow-option-hint' }, t('panelShowHint'))
      ),
      h('div', { className: 'haow-option' },
        h('label', { className: 'haow-check' },
          h('input', { type: 'checkbox', checked: snap.settings.showSwitcher !== false, disabled: !editable, onChange: event => { void store.showSwitcher(event.target.checked) } }),
          h('span', null, t('switcherShow'))
        ),
        h('p', { className: 'haow-option-hint' }, t('switcherShowHint'))
      ),
      h('div', { className: 'haow-pins' },
        h('h3', { className: 'haow-subtitle' }, t('pinsTitle'), h('span', { className: 'haow-count' }, String(pins.length))),
        pins.length === 0
          ? h('p', { className: 'haow-pins-empty' }, t('pinsEmpty'))
          : h('ul', { className: 'haow-pinlist' },
              pins.map(path => {
                const label = haowUiFieldLabel(path, lang)
                return h('li', { className: 'haow-pinitem', key: path },
                  h('span', { className: 'haow-pinlabel' }, label),
                  h('button', {
                    type: 'button', className: 'haow-btn haow-btn-small haow-btn-ghost', disabled: !editable,
                    'aria-label': t('unpin') + ' · ' + label, onClick: () => { void store.pin(path) },
                  }, t('unpin'))
                )
              })
            )
      )
    )

    const previewCard = h('section', { className: 'haow-card haow-preview-card', 'aria-label': t('previewTitle') },
      h('div', { className: 'haow-card-head' },
        h('h2', { className: 'haow-card-title' }, t('previewTitle')),
        h('span', { className: 'haow-mode-dot', 'data-mode': mode }, haowUiModeTitle(mode, t))
      ),
      h('p', { className: 'haow-card-hint' }, t('previewHint')),
      h('div', { className: 'haow-sample' }, h(Sample, { lang }))
    )

    const footer = h('footer', { className: 'haow-foot' },
      h('p', { className: 'haow-foot-note' }, t('footerNote')),
      h('button', { type: 'button', className: 'haow-btn haow-btn-ghost haow-btn-small', disabled: snap.loading, onClick: () => { void onReload() } }, t('reload'))
    )

    return h('div', { className: 'haow-settings haow-page', 'data-haow-page': '', 'data-mode': mode, 'aria-busy': snap.loading ? 'true' : 'false' },
      h('header', { className: 'haow-page-head' },
        h('div', { className: 'haow-page-heading' },
          h('h1', { className: 'haow-title' }, t('title')),
          h('p', { className: 'haow-lead' }, t('lead'))
        ),
        h('span', { className: 'haow-mode-chip', 'data-mode': mode, title: t('currentAppearance') }, haowUiModeTitle(mode, t))
      ),
      banners.length ? h('div', { className: 'haow-banners' }, banners) : null,
      styleCard,
      // One inline dialog area at a time: the save-as flow is modal over a
      // pending switch; a pending switch sits above delete/import prompts.
      flow.dialog ? saveDialog(t, mode, other, flow)
        : flow.pendingSwitch ? pendingSwitchBar
          : deleteTarget ? deleteBar
            : importEl,
      editorCard,
      sideCard,
      previewCard,
      footer
    )
  }

  function Panel(props) {
    const t = props.t
    const useTheme = props.useTheme
    const lang = useLang()
    const snap = React.useSyncExternalStore(store.subscribe, store.snapshot)
    const scheme = useTheme(state => state.active.colorScheme)
    const mode = scheme === 'dark' ? 'dark' : 'light'
    const style = store.current(mode)
    const flow = useSwitchFlow(mode, style, t)

    // The section stays mounted (and renders null) while the panel is hidden;
    // discard any stale inline decision so reopening starts clean.
    React.useEffect(() => {
      if (!snap.settings.panel) flow.reset()
    }, [snap.settings.panel])

    if (!snap.settings.panel) return null

    const editable = Boolean(snap.ready && !snap.readOnly && !snap.loading)
    const dirty = Boolean(snap.dirty && snap.dirty[mode])
    const styles = Array.isArray(snap.styles && snap.styles[mode]) ? snap.styles[mode] : []
    const other = mode === 'light' ? 'dark' : 'light'

    if (!snap.ready && snap.loading) {
      return h('div', { className: 'haow-panel', 'data-haow-panel': '', 'data-mode': mode, 'aria-busy': 'true' },
        h('p', { className: 'haow-panel-loading' }, t('loading'))
      )
    }

    const banners = []
    if (snap.temporary) banners.push(banner(t, 'warn', 'temporary', t('temporaryNotice')))
    if (snap.dirty && snap.dirty[other]) banners.push(banner(t, 'info', 'otherDirty', t('otherDirtyNotice')))
    if (snap.error) {
      banners.push(banner(t, 'error', 'error', t('loadErrorPrefix') + snap.error, null, { label: t('retry'), onClick: () => { void store.reload() } }))
    }
    if (snap.notice) {
      banners.push(banner(t, haowUiBannerKind(snap.notice.kind), 'notice', haowUiNoticeText(snap.notice, t, lang), () => { store.dismissNotice() }))
    }
    if (flow.localError) banners.push(banner(t, 'error', 'localError', flow.localError, flow.clearError))

    return h('div', { className: 'haow-panel', 'data-haow-panel': '', 'data-mode': mode },
      banners.length ? h('div', { className: 'haow-banners' }, banners) : null,
      h('div', { className: 'haow-panel-head' },
        h('span', { className: 'haow-mode-chip', 'data-mode': mode }, haowUiModeTitle(mode, t)),
        h('span', { className: 'haow-badge', 'data-dirty': dirty ? 'true' : 'false' }, dirty ? t('dirtyBadge') : t('savedBadge'))
      ),
      snap.settings.showSwitcher === false
        ? null
        : h('label', { className: 'haow-panel-select' },
            h('span', { className: 'haow-field-caption' }, t('styleLabel')),
            h('select', { className: 'haow-select', value: style.id, 'aria-label': t('styleLabel'), disabled: !editable || Boolean(flow.dialog), onChange: event => { void flow.chooseStyle(event.target.value) } },
              styles.map(item => h('option', { key: item.id, value: item.id }, haowUiStyleLabel(item, t)))
            )
          ),
      flow.pendingSwitch && !flow.dialog
        ? h('div', { className: 'haow-confirm haow-confirm-compact', role: 'alert' },
            h('p', { className: 'haow-confirm-text' }, t('dirtySwitch')),
            h('div', { className: 'haow-confirm-actions' },
              h('button', { type: 'button', className: 'haow-btn haow-btn-primary haow-btn-small', onClick: () => { void flow.saveAndSwitch() } }, t('saveAndSwitch')),
              h('button', { type: 'button', className: 'haow-btn haow-btn-small', onClick: () => { void flow.discardAndSwitch() } }, t('discardAndSwitch')),
              h('button', { type: 'button', className: 'haow-btn haow-btn-ghost haow-btn-small', onClick: () => { flow.cancelPendingSwitch() } }, t('cancel'))
            )
          )
        : null,
      saveDialog(t, mode, other, flow),
      dirty && !flow.dialog
        ? h('div', { className: 'haow-panel-actions' },
            h('button', { type: 'button', className: 'haow-btn haow-btn-primary haow-btn-small', disabled: !editable, onClick: () => { void flow.saveCurrent() } }, t('save')),
            h('button', { type: 'button', className: 'haow-btn haow-btn-small', disabled: !editable, onClick: () => { void flow.discardCurrent() } }, t('discard'))
          )
        : null,
      h('h3', { className: 'haow-panel-subtitle' }, t('quickTitle')),
      h(QuickFields, { key: mode, store, snap, mode, style, lang }),
      h('p', { className: 'haow-panel-foot' }, t('panelGlobal'))
    )
  }

  ctx.effect(() => ctx.locale.register(id, haowUiMessages))
  ctx.effect(() => ctx.theme.overrideTokens(id, tokens))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'haow.styles',
  }, Styles))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'haow', order: 30,
    label: () => ctx.locale.bind(id)('navLabel'), locale: id,
  }, Page))

  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section', id: 'haow', order: 20,
    label: () => ctx.locale.bind(id)('panelLabel'), locale: id,
  }, Panel))

  const storeSource = { subscribe: store.subscribe, getSnapshot: store.snapshot }
  ctx.effect(() => ctx.contextMenus.register({
    id: 'haow.open-panel', target: 'sessionHeader', order: 550,
    observe: () => [ctx.locale, storeSource],
    resolve: () => {
      const snapshot = store.snapshot()
      if (snapshot.settings.panel) return []
      return [{
        id: 'haow-open-panel',
        label: ctx.locale.bind(id)('menuOpenPanel'),
        run: () => { void store.showPanel(true) },
      }]
    },
  }))
}
