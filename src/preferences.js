// Client-side editing state for the Haow v2 reader.
//
// One store serves both appearance modes. Edits live in memory as drafts and
// are only written when the user saves; dragging a slider therefore never
// writes to disk frame by frame. Host file storage is reached through the
// bridge passed in by the shell (createBridge in src/bridge.js); when the host
// is unavailable the store falls back to a namespaced localStorage record and
// says so in `notice`. A damaged file is never overwritten: load failures put
// the store into read-only mode until the user fixes the file and reloads.
//
// This module is bundled into the client by build.mjs. It only imports the
// schema module, exports viewStore, and never touches browser globals at load.
import { blocks, defaultStyle, defaultSettings, validateStyle, validateSettings, effectiveValue, migrateV1 } from './schema.js'

const haowStateModes = ['light', 'dark']

// path -> { block, field }. Built once from the schema; the schema is static.
const haowStateCatalog = (() => {
  const map = new Map()
  for (const block of blocks) {
    for (const field of block.fields) map.set(block.id + '.' + field.key, { block, field })
  }
  return map
})()

function haowStateClone(value) {
  if (Array.isArray(value)) return value.map(haowStateClone)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) {
      const item = value[key]
      if (item !== undefined) out[key] = haowStateClone(item)
    }
    return out
  }
  return value
}

function haowStateEqual(a, b) {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b)
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let index = 0; index < a.length; index += 1) {
      if (!haowStateEqual(a[index], b[index])) return false
    }
    return true
  }
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!haowStateEqual(a[key], b[key])) return false
  }
  return true
}

function haowStateError(error) {
  if (error == null) return '未知错误'
  if (typeof error === 'string') return error
  if (typeof error.message === 'string' && error.message) return error.message
  try { return String(error) } catch { return '未知错误' }
}

// Turn a display name into a legal user style id (/^[a-z][a-z0-9-]{0,63}$/).
function haowStateSlug(name) {
  let base = String(name == null ? '' : name)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (!base) base = 'style'
  if (!/^[a-z]/.test(base)) base = 'style-' + base
  base = base.slice(0, 64).replace(/-+$/g, '')
  if (base === 'default') base = 'style-default'
  return base || 'style'
}

function haowStateUniqueId(seed, taken) {
  const used = Array.isArray(taken) ? new Set(taken) : taken
  if (seed !== 'default' && !used.has(seed)) return seed
  for (let suffix = 2; suffix < 100000; suffix += 1) {
    const tail = '-' + suffix
    const head = seed.slice(0, Math.max(1, 64 - tail.length)).replace(/-+$/g, '')
    const candidate = head + tail
    if (candidate !== 'default' && !used.has(candidate)) return candidate
  }
  throw new Error('无法为配置生成唯一 id')
}

// Host bridges signal "no host storage here" either with a boolean flag or a
// code. Anything else (for example an unreadable/corrupt file) is treated as
// unsafe-to-overwrite and never triggers the local fallback.
function haowStateUnavailable(error) {
  if (!error || typeof error !== 'object') return false
  if (error.unavailable === true) return true
  const code = error.code || (error.cause && error.cause.code)
  return code === 'HAOW_UNAVAILABLE' || code === 'HAOW_HOST_UNAVAILABLE' || code === 'HAOW_BRIDGE_UNAVAILABLE' || code === 'HOST_UNAVAILABLE' || code === 'BRIDGE_UNAVAILABLE'
}

export function viewStore(ctx, key, bridge) {
  const modes = haowStateModes
  const catalog = haowStateCatalog
  const fallbackKey = String(key == null ? 'haow:view:v1' : key) + ':v2'
  const listeners = new Set()
  const currentCache = { light: null, dark: null }

  let disposed = false
  const originals = { light: makeOriginal('light'), dark: makeOriginal('dark') }
  let saved = { light: [originals.light], dark: [originals.dark] }
  let settings = validateSettings(defaultSettings())
  let drafts = { light: null, dark: null }
  let ready = false
  let loading = true
  let error = null
  let notice = null
  let source = 'host'
  let temporary = false
  let readOnly = false
  let warnings = []
  let writeChain = Promise.resolve()
  let loadSeq = 0
  let revision = 0
  let snapshotObj = makeSnapshot()

  // ---------------------------------------------------------------- helpers

  function makeOriginal(mode) {
    const seed = defaultStyle(mode)
    let style
    try { style = validateStyle(seed) } catch { style = { ...seed } }
    return { ...style, id: 'default', mode }
  }

  function makeSnapshot() {
    revision += 1
    return {
      revision,
      settings: haowStateClone(settings),
      styles: { light: saved.light.slice(), dark: saved.dark.slice() },
      ready,
      loading,
      error,
      notice: notice ? { ...notice } : null,
      dirty: { light: Boolean(drafts.light), dark: Boolean(drafts.dark) },
      source,
      temporary,
      readOnly,
      warnings: warnings.slice(),
    }
  }

  function emit() {
    if (disposed) return
    snapshotObj = makeSnapshot()
    for (const listener of Array.from(listeners)) listener()
  }

  function refuse(reason, message, kind) {
    const text = message || reason
    notice = { kind: kind || 'error', code: reason, text }
    emit()
    return { ok: false, reason, error: text, message: text }
  }

  function plainFail(reason, message) {
    return { ok: false, reason, error: message, message }
  }

  function blockedResult() {
    if (disposed) return { reason: 'disposed', message: '视图已关闭。' }
    if (!ready) return { reason: 'not-ready', message: loading ? '配置仍在加载，请稍候。' : '配置尚未就绪。' }
    if (readOnly) return { reason: 'readonly', message: error ? '当前为只读状态：' + error : '当前为只读状态，无法保存修改。' }
    return null
  }

  function exclusive(task) {
    const run = writeChain.then(task, task).catch(err => {
      if (disposed) return { ok: false, reason: 'disposed', error: '视图已关闭。' }
      const message = haowStateError(err)
      notice = { kind: 'error', code: 'internal', text: '操作失败：' + message }
      emit()
      return { ok: false, reason: 'internal', error: message, message }
    })
    writeChain = run.then(() => undefined, () => undefined)
    return run
  }

  function flush() {
    return writeChain.then(() => undefined, () => undefined)
  }

  function baseOf(mode) {
    const active = settings.active[mode]
    return saved[mode].find(style => style.id === active) || saved[mode][0] || originals[mode]
  }

  function current(mode) {
    if (!modes.includes(mode)) return null
    const base = baseOf(mode)
    const draft = drafts[mode]
    if (draft && draft.id === base.id) {
      const cached = currentCache[mode]
      if (cached && cached.draft === draft && cached.base === base) return cached.style
      const style = { ...base, values: haowStateClone(draft.values) }
      currentCache[mode] = { draft, base, style }
      return style
    }
    currentCache[mode] = null
    return base
  }

  function effective(mode, path) {
    const style = current(mode)
    if (!style) return undefined
    try { return effectiveValue(style, path) } catch { return undefined }
  }

  function isDirty(mode) {
    return Boolean(drafts[mode])
  }

  function getLocalStorage() {
    try {
      const candidate = globalThis.localStorage
      if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') return candidate
    } catch { /* access to localStorage can throw in hardened browsers */ }
    return null
  }

  // v1 keys hold the old single shared preference object. We only read them,
  // and only when the storage we just loaded contains no v2 data at all.
  function planV1Migration(collected) {
    const result = { styles: { light: [], dark: [] }, migrated: false, attempted: false }
    const storage = getLocalStorage()
    if (!storage) return result
    let text
    try { text = storage.getItem(key) } catch (err) {
      collected.push('旧版 Haow 设置无法读取：' + haowStateError(err))
      return result
    }
    if (text == null || text === '') return result
    let raw
    try { raw = JSON.parse(text) } catch {
      collected.push('旧版 Haow 设置不是有效的 JSON，已原样保留且未迁移。')
      return result
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      collected.push('旧版 Haow 设置格式无法识别，已原样保留且未迁移。')
      return result
    }
    result.attempted = true
    for (const mode of modes) {
      let candidate
      try { candidate = migrateV1(haowStateClone(raw), mode) } catch (err) {
        collected.push('旧版 Haow 设置迁移失败（' + mode + '）：' + haowStateError(err))
        continue
      }
      if (candidate == null) continue
      let normalized
      try { normalized = validateStyle(candidate) } catch (err) {
        collected.push('旧版 Haow 设置迁移结果无效（' + mode + '）：' + haowStateError(err))
        continue
      }
      if (normalized.mode !== mode) {
        try { normalized = validateStyle({ ...normalized, mode }) } catch (err) {
          collected.push('旧版 Haow 设置迁移结果无效（' + mode + '）：' + haowStateError(err))
          continue
        }
      }
      if (!modes.includes(normalized.mode)) continue
      if (normalized.id === 'default') {
        collected.push('旧版 Haow 设置迁移结果占用了保留 id，已跳过（' + mode + '）。')
        continue
      }
      if (!normalized.values || Object.keys(normalized.values).length === 0) continue
      result.styles[mode].push(normalized)
      result.migrated = true
    }
    return result
  }

  function reconcileSettings(candidate, savedStyles) {
    let next = candidate
    const active = { ...candidate.active }
    let changed = false
    for (const mode of modes) {
      if (!savedStyles[mode].some(style => style.id === active[mode])) {
        active[mode] = 'default'
        changed = true
      }
    }
    if (changed) next = { ...next, active }
    const pins = (next.pins || []).filter(path => typeof path === 'string' && catalog.has(path))
    if (pins.length !== (next.pins || []).length) next = { ...next, pins }
    return next
  }

  function partitionUserStyles(list) {
    const out = { light: [], dark: [] }
    for (const style of list) {
      // Factory originals are always synthesized here and never read back.
      if (!style || style.id === 'default') continue
      if (!modes.includes(style.mode)) throw new Error('未知的外观模式：' + String(style && style.mode))
      if (out[style.mode].some(item => item.id === style.id)) throw new Error('配置 id 重复：' + style.mode + '/' + style.id)
      out[style.mode].push(style)
    }
    return out
  }

  // ---------------------------------------------------------- local fallback

  function localRecord(settingsValue, savedValue) {
    const styles = []
    for (const mode of modes) {
      for (const style of savedValue[mode]) {
        if (style.id !== 'default') styles.push(haowStateClone(style))
      }
    }
    return { version: 2, settings: haowStateClone(settingsValue), styles }
  }

  // Writes the whole fallback snapshot. localStorage failures degrade to
  // memory-only mode with a warning instead of losing the in-page edit.
  function persistLocal(nextSettings, nextSaved) {
    try {
      const storage = getLocalStorage()
      if (!storage) throw new Error('浏览器本地存储不可用')
      storage.setItem(fallbackKey, JSON.stringify(localRecord(nextSettings, nextSaved)))
      temporary = false
      return { ok: true, temporary: false }
    } catch (err) {
      temporary = true
      return { ok: true, temporary: true, warning: haowStateError(err) }
    }
  }

  function parseLocalRecord(text) {
    let raw
    try { raw = JSON.parse(text) } catch { throw new Error('本地回退数据不是有效的 JSON') }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('本地回退数据格式错误')
    if (raw.version !== 2) throw new Error('本地回退数据版本不受支持')
    if (!Array.isArray(raw.styles)) throw new Error('本地回退数据缺少风格列表')
    const settingsValue = validateSettings(raw.settings == null ? defaultSettings() : raw.settings)
    const styles = raw.styles.map(item => validateStyle(item)).filter(style => style.id !== 'default')
    return { settings: settingsValue, styles }
  }

  function localFallbackExists() {
    const storage = getLocalStorage()
    if (!storage) return false
    try { return storage.getItem(fallbackKey) != null } catch { return false }
  }

  function readLocalFallback() {
    const storage = getLocalStorage()
    if (!storage) return { exists: false }
    try {
      const text = storage.getItem(fallbackKey)
      if (text == null) return { exists: false }
      return { exists: true, text }
    } catch (err) {
      return { exists: false, error: haowStateError(err) }
    }
  }

  function hostReason(hostError) {
    if (!hostError) return '宿主存储不可用'
    const text = haowStateError(hostError)
    return text.length > 160 ? text.slice(0, 157) + '…' : text
  }

  // ------------------------------------------------------------------ loading

  function failReadOnly(caught, opts) {
    const label = (opts && opts.label) || '宿主配置'
    const message = '无法读取' + label + '：' + haowStateError(caught) + '。为避免覆盖已有数据，已暂停保存；请先备份或修复原文件，再重新加载。'
    saved = { light: [originals.light], dark: [originals.dark] }
    settings = validateSettings(defaultSettings())
    drafts = { light: null, dark: null }
    source = (opts && opts.source) || 'host'
    temporary = false
    readOnly = true
    error = message
    ready = true
    loading = false
    warnings = []
    // The shell renders snap.error as its own banner; keeping notice empty
    // here avoids showing the same load failure twice.
    notice = null
    emit()
    return { ok: false, reason: 'load-failed', error: message, readOnly: true }
  }

  async function adoptHost(result, opts) {
    if (!result || typeof result !== 'object') throw new Error('宿主返回了无效的配置数据')
    const collected = Array.isArray(result.warnings) ? result.warnings.map(item => String(item)) : []
    const rawSettings = result.settings == null ? defaultSettings() : result.settings
    const candidateSettings = validateSettings(rawSettings)
    if (result.styles != null && !Array.isArray(result.styles)) throw new Error('宿主配置的风格列表格式错误')
    const styles = (result.styles || []).map(item => validateStyle(item))
    const user = partitionUserStyles(styles)
    const nextSaved = {
      light: [originals.light, ...user.light],
      dark: [originals.dark, ...user.dark],
    }
    let nextSettings = reconcileSettings(candidateSettings, nextSaved)
    const defaults = validateSettings(defaultSettings())
    // A real settings.json is v2 data even when every value in it equals the
    // factory default: the user may have saved styles and then deleted them all
    // (the file now just says "active: default"). Without this flag the stale
    // v1 key or a leftover local fallback would be imported again after a
    // restart. Older bridges omit hasSettings; those keep the value heuristic.
    const hostHasData = result.hasSettings === true || user.light.length > 0 || user.dark.length > 0 || !haowStateEqual(candidateSettings, defaults)
    // The host is reachable and its store is still empty, but an earlier page
    // kept edits in the localStorage fallback. Rather than hiding that data,
    // copy it into the empty host store (and only then drop the fallback copy).
    // If the host rejects the write, the fallback stays the active source.
    let localPresent = false
    let localIgnoredNotice = null
    if (!hostHasData) {
      const local = readLocalFallback()
      localPresent = local.exists
      if (local.exists) {
        let record = null
        try { record = parseLocalRecord(local.text) } catch (err) {
          collected.push('发现无法解析的本地回退数据，未载入也未覆盖。')
          localIgnoredNotice = { kind: 'warn', code: 'fallback-ignored', text: '发现无法解析的本地回退数据，未载入也未覆盖；当前使用宿主配置。' }
        }
        let candidateLocal = null
        if (record) {
          try {
            const localUser = partitionUserStyles(record.styles)
            const localSaved = { light: [originals.light, ...localUser.light], dark: [originals.dark, ...localUser.dark] }
            const localSettings = reconcileSettings(record.settings, localSaved)
            const localHasData = localUser.light.length + localUser.dark.length > 0 || !haowStateEqual(localSettings, defaults)
            if (localHasData) candidateLocal = { saved: localSaved, settings: localSettings }
          } catch (err) {
            collected.push('发现无效的本地回退数据，未载入也未覆盖。')
            localIgnoredNotice = { kind: 'warn', code: 'fallback-ignored', text: '发现无效的本地回退数据，未载入也未覆盖；当前使用宿主配置。' }
          }
        }
        if (candidateLocal) {
          const written = []
          let ok = true
          for (const mode of modes) {
            for (const style of candidateLocal.saved[mode]) {
              if (style.id === 'default') continue
              try {
                await bridge.save(haowStateClone(style))
                written.push({ mode, id: style.id })
              } catch (err) {
                ok = false
                collected.push('本地回退配置写入宿主失败（' + mode + '/' + style.id + '）：' + haowStateError(err))
              }
            }
          }
          if (ok) {
            try { await bridge.saveSettings(haowStateClone(candidateLocal.settings)) } catch (err) {
              ok = false
              collected.push('本地回退配置的当前选择写入宿主失败：' + haowStateError(err))
            }
          }
          if (!ok) {
            // Leave the host store empty so a later attempt can promote again.
            for (const item of written) {
              try { await bridge.remove(item.mode, item.id) } catch (err) {
                collected.push('回滚宿主的临时写入失败（' + item.mode + '/' + item.id + '）：' + haowStateError(err))
              }
            }
          }
          saved = candidateLocal.saved
          settings = candidateLocal.settings
          drafts = { light: null, dark: null }
          source = ok ? 'host' : 'local'
          temporary = false
          readOnly = false
          error = null
          ready = true
          loading = false
          warnings = collected
          if (ok) {
            try {
              const storage = getLocalStorage()
              if (storage && typeof storage.removeItem === 'function') storage.removeItem(fallbackKey)
            } catch { /* a leftover backup is harmless: the host now wins */ }
            notice = { kind: 'info', code: 'promoted', text: '宿主存储已恢复，已把本地回退配置写入宿主存储。' }
          } else {
            notice = { kind: 'warn', code: 'local-fallback', text: '宿主存储已恢复但本地回退配置尚未写入宿主，继续使用本地回退配置。' }
          }
          emit()
          return { ok: true, source: ok ? 'host' : 'local', promoted: ok, warnings: collected.slice() }
        }
      }
    }
    let migratedCount = 0
    let migrationNotice = null
    let warningsBeforeMigration = collected.length
    if (!hostHasData && !localPresent) {
      const plan = planV1Migration(collected)
      if (plan.migrated) {
        const kept = { light: [], dark: [] }
        for (const mode of modes) {
          for (const style of plan.styles[mode]) {
            try {
              await bridge.save(haowStateClone(style))
              kept[mode].push(style)
              nextSaved[mode] = [...nextSaved[mode], style]
            } catch (err) {
              collected.push('旧版设置迁移写入失败（' + mode + '/' + style.id + '）：' + haowStateError(err))
            }
          }
        }
        migratedCount = kept.light.length + kept.dark.length
        if (migratedCount > 0) {
          const active = { ...nextSettings.active }
          for (const mode of modes) if (kept[mode].length > 0) active[mode] = kept[mode][0].id
          const migratedSettings = validateSettings({ ...nextSettings, active })
          try {
            await bridge.saveSettings(haowStateClone(migratedSettings))
            nextSettings = migratedSettings
          } catch (err) {
            collected.push('旧版设置已迁移为风格，但当前选择未能保存：' + haowStateError(err))
            nextSettings = { ...nextSettings, active }
          }
          migrationNotice = {
            kind: collected.length > warningsBeforeMigration ? 'warn' : 'info',
            code: 'migrated',
            text: '已从旧版 Haow 设置迁移出独立配置；原版与旧版数据保持原样。',
          }
        } else if (plan.attempted) {
          collected.push('旧版 Haow 设置未能写入，原数据保持原样。')
          migrationNotice = { kind: 'warn', code: 'migrated-failed', text: '旧版 Haow 设置未能迁移，原数据保持原样；当前使用默认配置。' }
        }
      }
      if (!migrationNotice && plan.attempted && collected.length > warningsBeforeMigration) {
        migrationNotice = { kind: 'warn', code: 'migrated-failed', text: '旧版 Haow 设置未能迁移，原数据保持原样。' }
      }
    }
    saved = nextSaved
    settings = nextSettings
    drafts = { light: null, dark: null }
    source = 'host'
    temporary = false
    readOnly = false
    error = null
    ready = true
    loading = false
    warnings = collected
    if (migrationNotice) notice = migrationNotice
    else if (localIgnoredNotice) notice = localIgnoredNotice
    else if (opts && opts.manual) notice = { kind: 'info', code: 'reloaded', text: '已重新加载已保存的配置。' }
    else if (opts && opts.external) notice = { kind: 'info', code: 'synced', text: '已同步其他窗口的配置修改。' }
    else notice = null
    emit()
    return { ok: true, migrated: migratedCount, warnings: collected.slice() }
  }

  function adoptLocalRecord(record, hostError, opts) {
    const user = partitionUserStyles(record.styles)
    const nextSaved = {
      light: [originals.light, ...user.light],
      dark: [originals.dark, ...user.dark],
    }
    const nextSettings = reconcileSettings(record.settings, nextSaved)
    saved = nextSaved
    settings = nextSettings
    drafts = { light: null, dark: null }
    source = 'local'
    temporary = false
    readOnly = false
    error = null
    ready = true
    loading = false
    warnings = []
    notice = {
      kind: 'warn',
      code: 'local-fallback',
      text: '宿主存储不可用（' + hostReason(hostError) + '），已启用本地浏览器存储回退；修改会保存在此浏览器中，不同步到其他设备。',
    }
    emit()
    return { ok: true, source: 'local', fallback: true, notice: notice.text }
  }

  function adoptMemoryOnly(collected, hostError, reason) {
    saved = { light: [originals.light], dark: [originals.dark] }
    settings = validateSettings(defaultSettings())
    drafts = { light: null, dark: null }
    source = 'local'
    temporary = true
    readOnly = false
    error = null
    ready = true
    loading = false
    warnings = collected
    notice = {
      kind: 'warn',
      code: 'memory-only',
      text: '宿主存储不可用（' + hostReason(hostError) + '），浏览器本地存储也无法使用' + (reason ? '（' + reason + '）' : '') + '；修改仅在当前页面有效，关闭后不会保留。',
    }
    emit()
    return { ok: true, source: 'local', fallback: true, temporary: true, notice: notice.text }
  }

  async function fallbackLocal(hostError, opts) {
    const collected = []
    const hostMsg = haowStateError(hostError)
    const storage = getLocalStorage()
    if (!storage) return adoptMemoryOnly(collected, hostError, '')
    let text = null
    try { text = storage.getItem(fallbackKey) } catch (err) {
      return adoptMemoryOnly(collected, hostError, '读取失败：' + haowStateError(err))
    }
    if (text != null) {
      let record
      try { record = parseLocalRecord(text) } catch (err) {
        return failReadOnly(new Error('本地回退配置无法解析：' + haowStateError(err)), { label: '本地回退配置', source: 'local' })
      }
      return adoptLocalRecord(record, hostError, opts)
    }
    // No v2 fallback record yet: this is the only other place v1 is migrated.
    let nextSaved = { light: [originals.light], dark: [originals.dark] }
    let nextSettings = validateSettings(defaultSettings())
    const before = collected.length
    const plan = planV1Migration(collected)
    let migratedCount = 0
    if (plan.migrated) {
      const kept = { light: [], dark: [] }
      for (const mode of modes) {
        for (const style of plan.styles[mode]) {
          kept[mode].push(style)
          nextSaved[mode] = [...nextSaved[mode], style]
        }
      }
      const active = { ...nextSettings.active }
      for (const mode of modes) if (kept[mode].length > 0) active[mode] = kept[mode][0].id
      nextSettings = validateSettings({ ...nextSettings, active })
      migratedCount = kept.light.length + kept.dark.length
    }
    saved = nextSaved
    settings = nextSettings
    drafts = { light: null, dark: null }
    source = 'local'
    temporary = false
    readOnly = false
    error = null
    ready = true
    loading = false
    warnings = collected
    if (migratedCount > 0) {
      const result = persistLocal(nextSettings, nextSaved)
      notice = temporary
        ? { kind: 'warn', code: 'migrated-temporary', text: '已从旧版 Haow 设置迁移出独立配置，但本地回退存储不可写，修改仅在当前页面有效。' }
        : { kind: 'info', code: 'migrated', text: '已从旧版 Haow 设置迁移出独立配置并保存在本地回退存储；原版与旧版数据保持原样。' }
      emit()
      return { ok: true, source: 'local', migrated: migratedCount, fallback: true, warnings: collected.slice(), warning: result.warning, notice: notice.text }
    }
    if (plan.attempted && collected.length > before) {
      notice = { kind: 'warn', code: 'local-fallback', text: '宿主存储不可用，已启用本地浏览器存储回退；旧版 Haow 设置未能完全迁移，原数据保持原样。' }
    } else {
      notice = { kind: 'warn', code: 'local-fallback', text: '宿主存储不可用（' + hostMsg + '），已启用本地浏览器存储回退；修改会保存在此浏览器中，不同步到其他设备。' }
    }
    emit()
    return { ok: true, source: 'local', fallback: true, warnings: collected.slice(), notice: notice.text }
  }

  async function doLoad(opts) {
    const seq = ++loadSeq
    loading = true
    if (!opts.initial) emit()
    const haveBridge = Boolean(bridge && typeof bridge.load === 'function')
    let hostResult = null
    let hostError = null
    if (haveBridge) {
      try { hostResult = await bridge.load() } catch (err) { hostError = err }
    } else {
      hostError = { code: 'HAOW_UNAVAILABLE', unavailable: true, message: '未提供宿主存储桥接' }
    }
    if (disposed) return { ok: false, reason: 'disposed', error: '视图已关闭。' }
    if (seq !== loadSeq) return { ok: false, reason: 'stale', error: '加载已被更新的请求取代。' }
    if (haveBridge && !hostError) {
      try { return await adoptHost(hostResult, opts) } catch (err) {
        return failReadOnly(err, { label: '宿主配置' })
      }
    }
    if (hostError && !haowStateUnavailable(hostError)) return failReadOnly(hostError, { label: '宿主配置' })
    return await fallbackLocal(hostError, opts)
  }

  // ------------------------------------------------------ internal persistence

  async function commitSettings(next) {
    if (source === 'host') {
      try { await bridge.saveSettings(haowStateClone(next)) } catch (err) {
        return refuse('write-failed', '保存设置失败：' + haowStateError(err))
      }
      settings = next
      return { ok: true, temporary: false }
    }
    const result = persistLocal(next, saved)
    settings = next
    return { ok: true, temporary: Boolean(result.temporary), warning: result.warning }
  }

  // ------------------------------------------------------------- public sync

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function snapshot() {
    return snapshotObj
  }

  function dismissNotice() {
    if (!notice) return false
    notice = null
    emit()
    return true
  }

  // ------------------------------------------------------------ public edits

  // value === undefined removes the override, restoring inheritance/defaults.
  // Every other value is validated through the schema before it becomes a
  // draft. This is synchronous and never writes to storage.
  function change(mode, path, value) {
    const stop = blockedResult()
    if (stop) return refuse(stop.reason, stop.message)
    if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
    if (typeof path !== 'string' || !catalog.has(path)) return refuse('unknown-field', '未知的设置项：' + String(path))
    const base = baseOf(mode)
    const draft = drafts[mode]
    const editedValues = draft && draft.id === base.id ? draft.values : base.values
    const candidate = { ...editedValues }
    if (value === undefined) {
      delete candidate[path]
    } else {
      const field = catalog.get(path).field
      // validateStyle drops invalid values silently; probe first so a bad value
      // from the editor is reported instead of looking like a reset.
      let accepted = false
      let resetToDefault = false
      if (field.type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
        const probe = validateStyle({ version: 2, id: 'haow-draft', name: 'Haow Draft', mode, values: { [path]: value } })
        accepted = Object.prototype.hasOwnProperty.call(probe.values, path)
        resetToDefault = !accepted
      } else if (field.type === 'boolean' && typeof value === 'boolean') {
        accepted = value !== field.default
        resetToDefault = !accepted
      } else if (field.type === 'select' && field.options.some(option => option.value === value)) {
        accepted = value !== field.default
        resetToDefault = !accepted
      } else if (field.type === 'font' && typeof value === 'string') {
        const probe = validateStyle({ version: 2, id: 'haow-draft', name: 'Haow Draft', mode, values: { [path]: value } })
        accepted = Object.prototype.hasOwnProperty.call(probe.values, path)
        resetToDefault = !accepted && value.trim() === ''
      } else if (field.type === 'color' && typeof value === 'string') {
        const probe = validateStyle({ version: 2, id: 'haow-draft', name: 'Haow Draft', mode, values: { [path]: value } })
        accepted = Object.prototype.hasOwnProperty.call(probe.values, path)
        resetToDefault = !accepted && value.trim() === ''
      }
      if (accepted) candidate[path] = haowStateClone(value)
      else if (resetToDefault) delete candidate[path]
      else return refuse('invalid-value', '该值无效：' + path)
    }
    let normalized
    try {
      normalized = validateStyle({ version: 2, id: 'haow-draft', name: 'Haow Draft', mode, values: candidate })
    } catch (err) {
      return refuse('invalid-value', '该值无效：' + haowStateError(err))
    }
    const nextValues = normalized.values
    if (haowStateEqual(nextValues, base.values)) drafts[mode] = null
    else drafts[mode] = { id: base.id, values: nextValues }
    emit()
    return { ok: true, dirty: Boolean(drafts[mode]), style: current(mode) }
  }

  function discard(mode) {
    if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
    if (!drafts[mode]) return { ok: true, discarded: false, style: current(mode) }
    drafts[mode] = null
    notice = { kind: 'info', code: 'discarded', text: '已放弃未保存的修改。' }
    emit()
    return { ok: true, discarded: true, style: current(mode) }
  }

  function switchStyle(mode, id, options) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
      const target = saved[mode].find(style => style.id === id)
      if (!target) return plainFail('missing', '找不到该配置。')
      if (settings.active[mode] === id) return { ok: true, unchanged: true, style: current(mode) }
      const force = Boolean(options && options.force)
      if (drafts[mode] && !force) return plainFail('dirty', '当前配置有未保存的修改，请先保存或放弃后再切换。')
      let next
      try { next = validateSettings({ ...settings, active: { ...settings.active, [mode]: id } }) } catch (err) {
        return refuse('invalid-settings', '无法切换：' + haowStateError(err))
      }
      const discarded = Boolean(drafts[mode])
      const result = await commitSettings(next)
      if (!result.ok) return result
      if (discarded) drafts[mode] = null
      if (result.temporary) notice = { kind: 'warn', code: 'settings-temporary', text: '已切换，但本地存储不可写，选择仅在当前页面有效。' }
      else notice = { kind: 'info', code: 'switched', text: '已切换到「' + target.name + '」。' }
      emit()
      return { ok: true, style: current(mode), discarded, temporary: Boolean(result.temporary), warning: result.warning }
    })
  }

  function save(mode, name) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
      const base = baseOf(mode)
      const draft = drafts[mode]
      if (!draft || draft.id !== base.id) return { ok: true, unchanged: true, style: base }
      if (base.id === 'default') {
        if (typeof name !== 'string' || !name.trim()) {
          return plainFail('needSaveAs', '出厂原版不能直接覆盖，请另存为新的配置。')
        }
        return await saveAsTask(mode, name, mode)
      }
      let payload
      try { payload = validateStyle({ ...base, values: haowStateClone(draft.values) }) } catch (err) {
        return refuse('invalid-style', '无法保存：' + haowStateError(err))
      }
      if (source === 'host') {
        try { await bridge.save(haowStateClone(payload)) } catch (err) {
          return refuse('write-failed', '保存失败：' + haowStateError(err))
        }
      }
      const nextSaved = {
        light: saved.light,
        dark: saved.dark,
        [mode]: saved[mode].map(style => style.id === payload.id ? payload : style),
      }
      let warning = null
      if (source !== 'host') {
        const result = persistLocal(settings, nextSaved)
        warning = result.warning || null
      }
      saved = nextSaved
      const newer = drafts[mode]
      if (newer && newer.id === base.id) drafts[mode] = haowStateEqual(newer.values, payload.values) ? null : { id: payload.id, values: newer.values }
      if (temporary) {
        notice = {
          kind: 'warn',
          code: 'saved-temporary',
          text: '配置已应用，但本地存储不可写' + (warning ? '（' + warning + '）' : '') + '，修改仅在当前页面有效。',
        }
      } else {
        notice = { kind: 'success', code: 'saved', text: '已保存风格「' + payload.name + '」。' }
      }
      emit()
      return { ok: true, style: payload, saved: true, temporary, warning: warning || undefined }
    })
  }

  // Shared by save() (first change to the factory original) and saveAs().
  // dest === mode duplicates/keeps the source layout; dest !== mode copies
  // only layout overrides (never color fields) into the other appearance.
  async function saveAsTask(mode, name, dest) {
    const srcStyle = current(mode)
    const srcBase = baseOf(mode)
    const values = dest === mode ? haowStateClone(srcStyle.values) : layoutValues(srcStyle)
    if (dest !== mode && drafts[dest]) {
      return plainFail('dirty', '另一个外观模式还有未保存的修改，请先保存或放弃后再复制排版。')
    }
    const taken = saved[dest].map(style => style.id)
    const id = haowStateUniqueId(haowStateSlug(name.trim()), taken)
    let payload
    try { payload = validateStyle({ version: 2, id, name: name.trim(), mode: dest, values }) } catch (err) {
      return refuse('invalid-style', '无法保存：' + haowStateError(err))
    }
    if (source === 'host') {
      try { await bridge.save(haowStateClone(payload)) } catch (err) {
        return refuse('write-failed', '另存失败：' + haowStateError(err))
      }
    }
    const nextSaved = {
      light: saved.light,
      dark: saved.dark,
      [dest]: [...saved[dest], payload],
    }
    let nextSettings
    try {
      nextSettings = validateSettings({ ...settings, active: { ...settings.active, [dest]: payload.id } })
    } catch (err) {
      // The payload was validated above, so this is only reachable if the
      // current settings are inconsistent. Keep the style that was written.
      saved = nextSaved
      return refuse('invalid-settings', '配置已写入，但当前选择无法更新：' + haowStateError(err))
    }
    let settingsSaved = true
    let warning = null
    if (source === 'host') {
      try { await bridge.saveSettings(haowStateClone(nextSettings)) } catch (err) {
        settingsSaved = false
        warning = haowStateError(err)
      }
    } else {
      const result = persistLocal(nextSettings, nextSaved)
      warning = result.warning || null
    }
    saved = nextSaved
    if (settingsSaved) settings = nextSettings
    const draft = drafts[mode]
    if (settingsSaved && dest === mode && draft && draft.id === srcBase.id) {
      drafts[mode] = haowStateEqual(draft.values, payload.values) ? null : { id: payload.id, values: draft.values }
    }
    if (warning) {
      notice = { kind: 'warn', code: settingsSaved ? 'saved-as-temporary' : 'saved-as-settings-failed', text: '已另存为「' + payload.name + '」，但当前选择未能保存：' + warning }
    } else if (dest !== mode) {
      notice = { kind: 'success', code: 'saved-as-copy', text: '已另存为「' + payload.name + '」，并复制到' + (dest === 'light' ? '日间' : '夜间') + '外观（仅排版，不含配色）。' }
    } else {
      notice = { kind: 'success', code: 'saved-as', text: '已另存为「' + payload.name + '」。' }
    }
    emit()
    return {
      ok: true,
      style: payload,
      selected: Boolean(settingsSaved),
      temporary: Boolean(temporary),
      warning: warning || undefined,
    }
  }

  function layoutValues(style) {
    const values = {}
    for (const path of Object.keys(style.values || {})) {
      const entry = catalog.get(path)
      if (!entry) continue
      if (entry.field.type === 'color') continue
      const value = style.values[path]
      if (haowStateEqual(value, entry.field.default)) continue
      values[path] = haowStateClone(value)
    }
    return values
  }

  function saveAs(mode, name, targetMode) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
      const dest = targetMode == null ? mode : targetMode
      if (!modes.includes(dest)) return refuse('mode', '未知的目标外观模式：' + String(dest))
      if (typeof name !== 'string' || !name.trim()) return plainFail('name-required', '请为另存的配置输入名称。')
      return await saveAsTask(mode, name, dest)
    })
  }

  function remove(mode, id, options) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (!modes.includes(mode)) return refuse('mode', '未知的外观模式：' + String(mode))
      if (id === 'default') return plainFail('original', '出厂原版不能删除。')
      const target = saved[mode].find(style => style.id === id)
      if (!target) return plainFail('missing', '找不到要删除的配置。')
      const force = Boolean(options && options.force)
      const isActive = settings.active[mode] === id
      if (isActive && drafts[mode] && !force) return plainFail('dirty', '当前配置有未保存的修改，请先保存或放弃后再删除。')
      if (source === 'host') {
        try { await bridge.remove(mode, id) } catch (err) {
          return refuse('write-failed', '删除失败：' + haowStateError(err))
        }
      }
      const nextSaved = {
        light: saved.light,
        dark: saved.dark,
        [mode]: saved[mode].filter(style => style.id !== id),
      }
      let nextSettings = settings
      let warning = null
      if (isActive) {
        try { nextSettings = validateSettings({ ...settings, active: { ...settings.active, [mode]: 'default' } }) } catch (err) {
          return refuse('invalid-settings', '无法删除：' + haowStateError(err))
        }
        if (source === 'host') {
          try { await bridge.saveSettings(haowStateClone(nextSettings)) } catch (err) { warning = haowStateError(err) }
        }
      }
      if (source !== 'host') {
        const result = persistLocal(nextSettings, nextSaved)
        if (result.temporary) warning = result.warning || '本地存储不可写'
      }
      saved = nextSaved
      settings = nextSettings
      if (isActive) drafts[mode] = null
      if (warning) {
        notice = { kind: 'warn', code: 'removed-settings-unsaved', text: '已删除配置「' + target.name + '」，但当前选择未能保存：' + warning }
      } else {
        notice = { kind: 'success', code: 'removed', text: '已删除配置「' + target.name + '」。' }
      }
      emit()
      return { ok: true, removed: { mode, id }, active: nextSettings.active[mode], warning: warning || undefined }
    })
  }

  function pin(path) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (typeof path !== 'string' || !catalog.has(path)) return refuse('unknown-field', '未知的设置项：' + String(path))
      const pinned = settings.pins.includes(path)
      const pins = pinned ? settings.pins.filter(item => item !== path) : [...settings.pins, path]
      let next
      try { next = validateSettings({ ...settings, pins }) } catch (err) {
        return refuse('invalid-settings', '无法固定该设置项：' + haowStateError(err))
      }
      const result = await commitSettings(next)
      if (!result.ok) return result
      const label = catalog.get(path).field.zh || path
      if (result.temporary) notice = { kind: 'warn', code: 'settings-temporary', text: '设置已应用，但本地存储不可写，仅在当前页面有效。' }
      else notice = { kind: 'success', code: 'pinned', text: next.pins.includes(path) ? '已固定「' + label + '」到右栏。' : '已取消固定「' + label + '」。' }
      emit()
      return { ok: true, pinned: next.pins.includes(path), pins: next.pins.slice(), temporary: Boolean(result.temporary) }
    })
  }

  function showPanel(value) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (typeof value !== 'boolean') return refuse('invalid-value', '显示开关必须是布尔值。')
      if (settings.panel === value) return { ok: true, unchanged: true, panel: value }
      let next
      try { next = validateSettings({ ...settings, panel: value }) } catch (err) {
        return refuse('invalid-settings', '无法保存显示设置：' + haowStateError(err))
      }
      const result = await commitSettings(next)
      if (!result.ok) return result
      if (result.temporary) notice = { kind: 'warn', code: 'settings-temporary', text: '设置已应用，但本地存储不可写，仅在当前页面有效。' }
      else notice = { kind: 'success', code: 'panel', text: value ? '已显示 HaoW 设置面板。' : '已隐藏 HaoW 设置面板。' }
      emit()
      return { ok: true, panel: next.panel, temporary: Boolean(result.temporary) }
    })
  }

  // Whether the appearance switcher is offered in the panel. An extra global
  // settings flag (default true) defined by the schema.
  function showSwitcher(value) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      if (typeof value !== 'boolean') return refuse('invalid-value', '切换器显示开关必须是布尔值。')
      if (settings.showSwitcher === value) return { ok: true, unchanged: true, showSwitcher: value }
      let next
      try { next = validateSettings({ ...settings, showSwitcher: value }) } catch (err) {
        return refuse('invalid-settings', '无法保存切换器设置：' + haowStateError(err))
      }
      const result = await commitSettings(next)
      if (!result.ok) return result
      if (result.temporary) notice = { kind: 'warn', code: 'settings-temporary', text: '设置已应用，但本地存储不可写，仅在当前页面有效。' }
      else notice = { kind: 'success', code: 'switcher', text: value ? '已显示外观切换器。' : '已隐藏外观切换器。' }
      emit()
      return { ok: true, showSwitcher: next.showSwitcher, unchanged: false, temporary: Boolean(result.temporary) }
    })
  }

  function importStyle(raw) {
    return exclusive(async () => {
      const stop = blockedResult()
      if (stop) return refuse(stop.reason, stop.message)
      let data = raw
      if (typeof raw === 'string') {
        try { data = JSON.parse(raw) } catch (err) {
          return refuse('invalid-json', '导入失败：不是有效的 JSON（' + haowStateError(err) + '）')
        }
      }
      if (data && typeof data === 'object' && !Array.isArray(data) && data.style && typeof data.style === 'object' && data.values === undefined) data = data.style
      if (!data || typeof data !== 'object' || Array.isArray(data)) return refuse('invalid-style', '导入失败：文件内容不是 Haow 风格配置。')
      let normalized
      try { normalized = validateStyle(data) } catch (err) {
        return refuse('invalid-style', '导入失败：' + haowStateError(err))
      }
      const mode = normalized.mode
      if (!modes.includes(mode)) return refuse('invalid-style', '导入失败：未知的外观模式。')
      const taken = saved[mode].map(style => style.id)
      let payload = normalized
      let renamed = false
      if (normalized.id === 'default' || taken.includes(normalized.id)) {
        const id = haowStateUniqueId(haowStateSlug(normalized.name || 'style'), taken)
        try { payload = validateStyle({ ...normalized, id }) } catch (err) {
          return refuse('invalid-style', '导入失败：' + haowStateError(err))
        }
        renamed = true
      }
      const wasDirty = Boolean(drafts[mode])
      const willSwitch = !wasDirty && settings.active[mode] !== payload.id
      if (source === 'host') {
        try { await bridge.save(haowStateClone(payload)) } catch (err) {
          return refuse('write-failed', '导入失败：无法写入存储（' + haowStateError(err) + '）')
        }
      }
      const nextSaved = {
        light: saved.light,
        dark: saved.dark,
        [mode]: [...saved[mode], payload],
      }
      let nextSettings = settings
      if (willSwitch) {
        try { nextSettings = validateSettings({ ...settings, active: { ...settings.active, [mode]: payload.id } }) } catch (err) {
          nextSettings = { ...settings, active: { ...settings.active, [mode]: payload.id } }
        }
      }
      let settingsSaved = true
      let warning = null
      if (source === 'host') {
        if (willSwitch) {
          try { await bridge.saveSettings(haowStateClone(nextSettings)) } catch (err) {
            settingsSaved = false
            warning = haowStateError(err)
          }
        }
      } else {
        const result = persistLocal(nextSettings, nextSaved)
        warning = result.warning || null
      }
      saved = nextSaved
      if (settingsSaved) settings = nextSettings
      let kind = 'success'
      let text
      if (warning) {
        kind = 'warn'
        text = '已导入风格「' + payload.name + '」，但状态未能完全保存：' + warning
      } else if (wasDirty) {
        kind = 'info'
        text = '已导入风格「' + payload.name + '」；当前有未保存的修改，未自动切换。'
      } else if (renamed) {
        text = '已导入风格「' + payload.name + '」（id 冲突，已自动分配新 id：' + payload.id + '）。'
      } else {
        text = '已导入风格「' + payload.name + '」。'
      }
      notice = { kind, code: 'imported', text }
      emit()
      return {
        ok: true,
        style: payload,
        renamed,
        selected: Boolean(willSwitch && settingsSaved),
        temporary: Boolean(temporary),
        warnings: warning ? [warning] : [],
        warning: warning || undefined,
      }
    })
  }

  function exportStyle(mode, id) {
    if (!modes.includes(mode)) return null
    let style
    if (id == null) style = current(mode)
    else style = saved[mode].find(item => item.id === id) || null
    if (!style) return null
    return JSON.stringify(style, null, 2)
  }

  function reload(options) {
    return exclusive(async () => {
      const force = Boolean(options && options.force)
      if (drafts.light || drafts.dark) {
        if (!force) return plainFail('dirty', '有未保存的修改，请先保存或放弃后再重新加载。')
        drafts = { light: null, dark: null }
      }
      return await doLoad({ manual: true })
    })
  }

  function refreshExternal() {
    return exclusive(async () => {
      if (disposed) return { ok: false, reason: 'disposed', error: '视图已关闭。' }
      if (loading) return { ok: false, reason: 'loading' }
      if (drafts.light || drafts.dark) {
        notice = { kind: 'warn', code: 'external-pending', text: '检测到其他窗口的修改；当前有未保存的草稿，未自动刷新。' }
        emit()
        return plainFail('dirty', '当前有未保存的修改，未自动刷新。')
      }
      return await doLoad({ external: true })
    })
  }

  // ------------------------------------------------------ listeners / start

  function attachListeners() {
    const cleanups = []
    try {
      if (bridge && typeof bridge.subscribe === 'function') {
        const off = bridge.subscribe(() => { refreshExternal() })
        if (typeof off === 'function') cleanups.push(off)
      }
    } catch { /* cross-window notifications are optional */ }
    try {
      if (typeof globalThis.addEventListener === 'function') {
        const onStorage = event => {
          if (source === 'local' && event && event.key === fallbackKey) refreshExternal()
        }
        globalThis.addEventListener('storage', onStorage)
        cleanups.push(() => globalThis.removeEventListener('storage', onStorage))
      }
    } catch { /* storage events are optional */ }
    return () => {
      for (const cleanup of cleanups) {
        try { cleanup() } catch { /* ignore */ }
      }
    }
  }

  const cleanupListeners = attachListeners()
  if (ctx && typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => {
        disposed = true
        cleanupListeners()
        listeners.clear()
      })
    } catch { /* non-Cordis contexts simply skip lifecycle cleanup */ }
  }

  exclusive(() => doLoad({ initial: true }))

  return {
    subscribe,
    snapshot,
    current,
    change,
    switchStyle,
    setActive: switchStyle,
    save,
    saveAs,
    discard,
    remove,
    pin,
    showPanel,
    showSwitcher,
    importStyle,
    exportStyle,
    exportCurrent: mode => exportStyle(mode),
    reload,
    refresh: refreshExternal,
    flush,
    effective,
    isDirty,
    dismissNotice,
    clearNotice: dismissNotice,
  }
}
