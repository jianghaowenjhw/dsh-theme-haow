// Host-side persistence for Haow v2 styles. Data lives only in the current DSH
// profile: <profile>/haow/settings.json and
// <profile>/haow/styles/<id>.<mode>.json. Nothing is created until a save RPC
// succeeds; load never writes. Every read and write is validated with the
// shared schema, symlinked or non-regular targets are refused, corrupt files
// are never overwritten, and writes are serialized and atomic.
import { randomBytes } from 'node:crypto'
import { promises as haowFs } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultSettings, validateSettings, validateStyle } from './schema.js'
import { HAOW_RPC } from './bridge.js'

const haowStoreStyleLimit = 256 * 1024
const haowStoreSettingsLimit = 64 * 1024
const haowStoreRequestLimit = 1024 * 1024
const haowStoreIdPattern = /^[a-z][a-z0-9-]{0,63}$/
const haowStoreModes = ['light', 'dark']
const haowStoreFilenamePattern = /^([a-z][a-z0-9-]{0,63})\.(light|dark)\.json$/
const haowStoreTempPrefix = '.haow-tmp-'

/** Typed failure returned by the RPC handler as {ok:false,error:{code,message,details}}. */
export class HaowStorageError extends Error {
  constructor(code, message, details, cause) {
    super(message)
    this.name = 'HaowStorageError'
    this.code = code
    if (details !== undefined) this.details = details
    if (cause !== undefined) this.cause = cause
  }
}

function haowStoreIsObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function haowStoreMessage(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}

function haowStoreIo(action, error) {
  if (error instanceof HaowStorageError) return error
  return new HaowStorageError('haow/io-error', action + '失败：' + haowStoreMessage(error), {}, error)
}

function haowStoreUnsafe(message) {
  return new HaowStorageError('haow/unsafe-path', message)
}

function haowStoreBytes(text) {
  return Buffer.byteLength(text, 'utf8')
}

function haowStoreStripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function haowStoreSerialize(value) {
  return JSON.stringify(value, null, 2) + '\n'
}

/** lstat that only treats a missing entry (or non-directory parent) as absent. */
async function haowStoreLstat(target) {
  try {
    return await haowFs.lstat(target)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return undefined
    throw haowStoreIo('读取文件状态', error)
  }
}

/**
 * Read a regular file without following links. Missing => undefined.
 * Non-regular entries are unsafe; oversized files fail before the whole file is read.
 */
async function haowStoreReadText(target, limit, label) {
  const stat = await haowStoreLstat(target)
  if (stat === undefined) return undefined
  if (stat.isSymbolicLink() || !stat.isFile()) throw haowStoreUnsafe(label + ' 不是普通文件（可能是链接或目录），已拒绝访问。')
  if (stat.size > limit) throw new HaowStorageError('haow/too-large', label + ' 超过 ' + limit + ' 字节上限，已拒绝读取。')
  let handle
  try {
    handle = await haowFs.open(target, 'r')
  } catch (error) {
    throw haowStoreIo('读取 ' + label, error)
  }
  try {
    const opened = await handle.stat()
    if (!opened.isFile()) throw haowStoreUnsafe(label + ' 不是普通文件，已拒绝访问。')
    if (opened.size > limit) throw new HaowStorageError('haow/too-large', label + ' 超过 ' + limit + ' 字节上限，已拒绝读取。')
    const bytes = await handle.readFile()
    if (bytes.byteLength > limit) throw new HaowStorageError('haow/too-large', label + ' 超过 ' + limit + ' 字节上限，已拒绝读取。')
    return bytes.toString('utf8')
  } catch (error) {
    throw haowStoreIo('读取 ' + label, error)
  } finally {
    try { await handle.close() } catch { /* the handle is unusable after a failed read */ }
  }
}

/** Ensure a real directory exists. Links and non-directories are refused before mkdir. */
async function haowStoreEnsureDir(dir, label) {
  let stat = await haowStoreLstat(dir)
  if (stat === undefined) {
    try { await haowFs.mkdir(dir, { recursive: true, mode: 0o700 }) } catch (error) { throw haowStoreIo('创建 ' + label, error) }
    stat = await haowStoreLstat(dir)
  }
  if (stat === undefined || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw haowStoreUnsafe(label + ' 不是安全的普通目录（可能是链接或文件），已拒绝写入。')
  }
}

/** Write through a same-directory temp file, fsync it, then rename over the target. */
async function haowStoreAtomicWrite(dir, target, text, label) {
  const temp = join(dir, haowStoreTempPrefix + process.pid + '-' + randomBytes(8).toString('hex') + '.json')
  let opened = false
  try {
    const handle = await haowFs.open(temp, 'wx', 0o600)
    opened = true
    try {
      await handle.writeFile(text, 'utf8')
      await handle.sync()
    } finally {
      try { await handle.close() } catch { /* keep the original write error */ }
    }
    await haowFs.rename(temp, target)
  } catch (error) {
    if (opened) {
      try { await haowFs.unlink(temp) } catch { /* temp cleanup is best effort */ }
    }
    throw haowStoreIo('写入 ' + label, error)
  }
}

/** Parse and validate a stored style; returns {style} or {reason} without touching disk. */
function haowStoreParseStoredStyle(text, expectedId, expectedMode) {
  let raw
  try { raw = JSON.parse(haowStoreStripBom(text)) } catch (error) { return { reason: '不是有效的 JSON（' + haowStoreMessage(error) + '）' } }
  let style
  try { style = validateStyle(raw) } catch (error) { return { reason: '未通过配置校验（' + haowStoreMessage(error) + '）' } }
  if (style.id !== expectedId || style.mode !== expectedMode) return { reason: '文件内部的 id/mode 与文件名不一致' }
  if (style.id === 'default') return { reason: '使用了保留的 id default' }
  return { style }
}

function haowStoreNormalizeStyle(raw) {
  let style
  try { style = validateStyle(raw) } catch (error) { throw new HaowStorageError('haow/invalid-style', '样式无效：' + haowStoreMessage(error), {}, error) }
  if (style.id === 'default') throw new HaowStorageError('haow/reserved-id', '内置原版 default 不会写入磁盘，请另存为用户风格。')
  return style
}

function haowStoreNormalizeSettings(raw) {
  try { return validateSettings(raw) } catch (error) { throw new HaowStorageError('haow/invalid-settings', '设置无效：' + haowStoreMessage(error), {}, error) }
}

function haowStoreCheckTarget(mode, id) {
  if (typeof mode !== 'string' || !haowStoreModes.includes(mode) || typeof id !== 'string' || !haowStoreIdPattern.test(id)) {
    throw new HaowStorageError('haow/invalid-target', '样式目标无效：mode 必须是 light/dark，id 必须是小写字母开头的字母数字短横线组合。')
  }
  if (id === 'default') throw new HaowStorageError('haow/reserved-id', '内置原版 default 不能删除。')
}

// Returns { settings, exists }. `exists` records that a real, valid
// settings.json was read, even when every value in it equals the defaults.
// The client uses that fact to tell "never saved" apart from "settings were
// saved and later reset", so old v1 or fallback data is not imported again.
async function haowStoreReadSettings(root) {
  const rootStat = await haowStoreLstat(root)
  if (rootStat === undefined) return { settings: defaultSettings(), exists: false }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw haowStoreUnsafe('Haow 数据目录不是安全的普通目录（可能是链接或文件），已拒绝访问。')
  const target = join(root, 'settings.json')
  let text
  try {
    text = await haowStoreReadText(target, haowStoreSettingsLimit, 'settings.json')
  } catch (error) {
    if (error instanceof HaowStorageError && error.code === 'haow/too-large') throw new HaowStorageError('haow/corrupt-settings', 'settings.json 过大，已拒绝读取；文件保持原样。', {}, error)
    throw error
  }
  if (text === undefined) return { settings: defaultSettings(), exists: false }
  let raw
  try {
    raw = JSON.parse(haowStoreStripBom(text))
  } catch (error) {
    throw new HaowStorageError('haow/corrupt-settings', 'settings.json 不是有效的 JSON，已拒绝加载；文件保持原样。（' + haowStoreMessage(error) + '）', {}, error)
  }
  try {
    return { settings: validateSettings(raw), exists: true }
  } catch (error) {
    throw new HaowStorageError('haow/corrupt-settings', 'settings.json 未通过校验，已拒绝加载；文件保持原样。（' + haowStoreMessage(error) + '）', {}, error)
  }
}

async function haowStoreReadStyles(root) {
  const styles = []
  const warnings = []
  const rootStat = await haowStoreLstat(root)
  if (rootStat === undefined) return { styles, warnings }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw haowStoreUnsafe('Haow 数据目录不是安全的普通目录（可能是链接或文件），已拒绝访问。')
  const dir = join(root, 'styles')
  const dirStat = await haowStoreLstat(dir)
  if (dirStat === undefined) return { styles, warnings }
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    warnings.push('styles 不是安全的普通目录（可能是链接或文件），已跳过读取；其中的文件保持原样。')
    return { styles, warnings }
  }
  let names
  try { names = await haowFs.readdir(dir) } catch (error) { throw haowStoreIo('读取 styles 目录', error) }
  names.sort()
  for (const name of names) {
    const match = haowStoreFilenamePattern.exec(name)
    if (match === null) continue
    const id = match[1]
    const mode = match[2]
    if (id === 'default') {
      warnings.push('styles/' + name + ' 使用了保留的 id default，已忽略；文件保持原样。')
      continue
    }
    const target = join(dir, name)
    let text
    try {
      text = await haowStoreReadText(target, haowStoreStyleLimit, 'styles/' + name)
    } catch (error) {
      warnings.push('styles/' + name + ' 无法读取，已跳过：' + haowStoreMessage(error))
      continue
    }
    if (text === undefined) continue
    const parsed = haowStoreParseStoredStyle(text, id, mode)
    if (parsed.reason !== undefined) {
      warnings.push('styles/' + name + ' 已损坏，已跳过：' + parsed.reason + '。文件保持原样。')
      continue
    }
    styles.push(parsed.style)
  }
  styles.sort((a, b) => a.mode === b.mode ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : (a.mode < b.mode ? -1 : 1))
  return { styles, warnings }
}

async function haowStoreLoad(root) {
  const stored = await haowStoreReadSettings(root)
  const settings = stored.settings
  const loaded = await haowStoreReadStyles(root)
  const present = { light: new Set(), dark: new Set() }
  for (const style of loaded.styles) present[style.mode].add(style.id)
  for (const mode of haowStoreModes) {
    const id = settings.active[mode]
    if (id !== 'default' && !present[mode].has(id)) {
      // Report, do not rewrite: the client reconciles its active selection in memory and
      // existing v2 data must stay recognisable so v1 migration is not re-run.
      loaded.warnings.push('当前' + (mode === 'light' ? '日间' : '夜间') + '外观指向的风格「' + id + '」不存在或已损坏，将在界面中回退为原版。')
    }
  }
  return { settings, styles: loaded.styles, warnings: loaded.warnings, hasSettings: stored.exists }
}

async function haowStoreWriteStyle(root, style) {
  const filename = style.id + '.' + style.mode + '.json'
  const label = 'styles/' + filename
  await haowStoreEnsureDir(root, 'Haow 数据目录')
  const dir = join(root, 'styles')
  await haowStoreEnsureDir(dir, 'styles 目录')
  const target = join(dir, filename)
  if (!target.startsWith(root + sep)) throw haowStoreUnsafe('样式路径超出 Haow 数据目录，已拒绝写入。')
  const existing = await haowStoreLstat(target)
  if (existing !== undefined) {
    if (existing.isSymbolicLink() || !existing.isFile()) throw haowStoreUnsafe(label + ' 不是普通文件（可能是链接或目录），已拒绝覆盖。')
    let text
    try {
      text = await haowStoreReadText(target, haowStoreStyleLimit, label)
    } catch (error) {
      if (error instanceof HaowStorageError && (error.code === 'haow/io-error' || error.code === 'haow/unsafe-path')) throw error
      throw new HaowStorageError('haow/corrupt-style', label + ' 已损坏，已拒绝覆盖；请先移除或修复该文件。', {}, error)
    }
    if (text !== undefined) {
      const parsed = haowStoreParseStoredStyle(text, style.id, style.mode)
      if (parsed.reason !== undefined) throw new HaowStorageError('haow/corrupt-style', label + ' 已损坏（' + parsed.reason + '），已拒绝覆盖；请先移除或修复该文件。')
    }
  }
  const text = haowStoreSerialize(style)
  if (haowStoreBytes(text) > haowStoreStyleLimit) throw new HaowStorageError('haow/too-large', '样式数据超过 ' + haowStoreStyleLimit + ' 字节上限，未写入。')
  await haowStoreAtomicWrite(dir, target, text, label)
  return style
}

async function haowStoreWriteSettings(root, settings) {
  await haowStoreEnsureDir(root, 'Haow 数据目录')
  const target = join(root, 'settings.json')
  const existing = await haowStoreLstat(target)
  if (existing !== undefined) {
    if (existing.isSymbolicLink() || !existing.isFile()) throw haowStoreUnsafe('settings.json 不是普通文件（可能是链接或目录），已拒绝覆盖。')
    try {
      await haowStoreReadSettings(root)
    } catch (error) {
      if (error instanceof HaowStorageError && error.code === 'haow/corrupt-settings') {
        throw new HaowStorageError('haow/corrupt-settings', 'settings.json 已损坏，已拒绝覆盖；文件保持原样。（' + error.message + '）', {}, error)
      }
      throw error
    }
  }
  const text = haowStoreSerialize(settings)
  if (haowStoreBytes(text) > haowStoreSettingsLimit) throw new HaowStorageError('haow/too-large', '设置数据超过 ' + haowStoreSettingsLimit + ' 字节上限，未写入。')
  await haowStoreAtomicWrite(root, target, text, 'settings.json')
  return settings
}

async function haowStoreRemove(root, mode, id) {
  const rootStat = await haowStoreLstat(root)
  if (rootStat === undefined) return
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw haowStoreUnsafe('Haow 数据目录不是安全的普通目录（可能是链接或文件），已拒绝删除。')
  const dir = join(root, 'styles')
  const dirStat = await haowStoreLstat(dir)
  if (dirStat === undefined) return
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw haowStoreUnsafe('styles 不是安全的普通目录（可能是链接或文件），已拒绝删除。')
  const filename = id + '.' + mode + '.json'
  const target = join(dir, filename)
  const stat = await haowStoreLstat(target)
  if (stat === undefined) return
  if (stat.isSymbolicLink() || !stat.isFile()) throw haowStoreUnsafe('styles/' + filename + ' 不是普通文件（可能是链接或目录），已拒绝删除。')
  try {
    await haowFs.unlink(target)
  } catch (error) {
    if (error && error.code === 'ENOENT') return
    throw haowStoreIo('删除样式文件', error)
  }
}

/**
 * Create a profile-scoped style store rooted at one absolute directory
 * (normally <profile>/haow). All methods validate their inputs; load never
 * creates the directory, and only a successful save creates files.
 * @param root - absolute Haow data directory.
 * @returns {{load: Function, save: Function, saveSettings: Function, remove: Function}} store.
 *   load() resolves to {settings, styles, warnings, hasSettings}; hasSettings is
 *   true when a real settings.json was read, even if all its values are defaults.
 */
export function createStorage(root) {
  if (typeof root !== 'string' || root.trim() === '' || !isAbsolute(root)) throw new TypeError('Haow storage: root must be an absolute directory path')
  const base = resolve(root)
  let tail = Promise.resolve()
  function enqueue(task) {
    const run = tail.then(task, task)
    tail = run.then(() => undefined, () => undefined)
    return run
  }
  return {
    load() { return enqueue(() => haowStoreLoad(base)) },
    save(style) {
      let normalized
      try { normalized = haowStoreNormalizeStyle(style) } catch (error) { return Promise.reject(error) }
      return enqueue(() => haowStoreWriteStyle(base, normalized))
    },
    saveSettings(settings) {
      let normalized
      try { normalized = haowStoreNormalizeSettings(settings) } catch (error) { return Promise.reject(error) }
      return enqueue(() => haowStoreWriteSettings(base, normalized))
    },
    remove(mode, id) {
      try { haowStoreCheckTarget(mode, id) } catch (error) { return Promise.reject(error) }
      return enqueue(() => haowStoreRemove(base, mode, id))
    },
  }
}

function haowStoreOk(value) {
  return { ok: true, value }
}

function haowStoreFail(code, message, details) {
  return { ok: false, error: { code, message, details: haowStoreIsObject(details) ? details : {} } }
}

function haowStoreCheckPayload(payload, keys) {
  if (!haowStoreIsObject(payload)) throw new HaowStorageError('haow/invalid-request', 'Haow RPC 请求体无效。')
  const own = Object.keys(payload)
  if (own.length !== keys.length || !keys.every(key => Object.prototype.hasOwnProperty.call(payload, key))) {
    throw new HaowStorageError('haow/invalid-request', 'Haow RPC 请求包含缺失或意外的字段。')
  }
}

function haowStoreGuardRequest(payload) {
  let text
  try { text = JSON.stringify(payload) } catch (error) { throw new HaowStorageError('haow/invalid-request', 'Haow RPC 请求无法序列化。', {}, error) }
  if (typeof text !== 'string' || haowStoreBytes(text) > haowStoreRequestLimit) throw new HaowStorageError('haow/too-large', 'Haow RPC 请求超过 1 MiB 上限。')
}

/**
 * Build the RPC handler for DSH's Connection channel. The caller owns endpoint
 * naming and registration; this handler accepts only an owner Peer, whitelists
 * the four methods and their payload fields, and maps failures to coded results.
 * @param getStore - returns (or resolves) the store for the current profile.
 * @returns ConnectionRpcHandler-compatible async function.
 */
export function createHaowRpcHandler(getStore) {
  if (typeof getStore !== 'function') throw new TypeError('Haow storage: getStore must be a function')
  return async function haowStorageRpcHandler(endpoint, payload, signal, peer) {
    try {
      const principal = peer && peer.principal
      if (!principal || principal.kind !== 'owner') return haowStoreFail('haow/forbidden', '只有已认证的本机所有者可以读写 Haow 样式。', {})
      const methods = HAOW_RPC.methods
      if (endpoint !== methods.load && endpoint !== methods.save && endpoint !== methods.saveSettings && endpoint !== methods.remove) {
        throw new HaowStorageError('haow/invalid-request', '未知的 Haow RPC 方法：' + String(endpoint) + '。')
      }
      const store = await getStore()
      if (endpoint === methods.load) {
        if (payload !== null && payload !== undefined) throw new HaowStorageError('haow/invalid-request', 'load 不需要参数。')
        return haowStoreOk(await store.load())
      }
      if (endpoint === methods.save) {
        haowStoreCheckPayload(payload, ['style'])
        haowStoreGuardRequest(payload)
        return haowStoreOk(await store.save(payload.style))
      }
      if (endpoint === methods.saveSettings) {
        haowStoreCheckPayload(payload, ['settings'])
        haowStoreGuardRequest(payload)
        return haowStoreOk(await store.saveSettings(payload.settings))
      }
      if (endpoint === methods.remove) {
        haowStoreCheckPayload(payload, ['mode', 'id'])
        haowStoreGuardRequest(payload)
        await store.remove(payload.mode, payload.id)
        return haowStoreOk(null)
      }
      throw new HaowStorageError('haow/invalid-request', '未知的 Haow RPC 方法：' + String(endpoint) + '。')
    } catch (error) {
      if (error instanceof HaowStorageError) return haowStoreFail(error.code, error.message, error.details)
      if (error && typeof error.code === 'string' && error.code.startsWith('haow/')) return haowStoreFail(error.code, haowStoreMessage(error), error.details)
      return haowStoreFail('haow/internal', haowStoreMessage(error), {})
    }
  }
}

/**
 * Resolve the current profile directory without guessing a home path.
 * Order: the launcher-owned `profileContext.dir` service (the same source DSH's
 * own per-profile stores use), the Loader's profile resolution, the launch
 * config directory carried by ctx.baseUrl, then the DSH_PROFILE_DIR fact.
 */
function haowStoreProfileDir(ctx) {
  const candidates = []
  try { candidates.push(ctx && typeof ctx.get === 'function' ? ctx.get('profileContext')?.dir : undefined) } catch { /* optional service */ }
  try { candidates.push(ctx && typeof ctx.get === 'function' ? ctx.get('pluginPackages')?.resolution?.profileDir : undefined) } catch { /* optional service */ }
  try {
    if (ctx && typeof ctx.baseUrl === 'string' && ctx.baseUrl.startsWith('file:')) candidates.push(fileURLToPath(new URL('.', ctx.baseUrl)))
  } catch { /* baseUrl is optional */ }
  candidates.push(typeof process !== 'undefined' && process.env ? process.env.DSH_PROFILE_DIR : undefined)
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '' && isAbsolute(candidate)) return resolve(candidate)
  }
  throw new HaowStorageError('haow/no-profile', '无法确定当前 DSH profile 目录，Haow 样式未读写任何文件。')
}

/**
 * Register the profile style store on the host plugin context.
 * Waits (through ctx.inject) for DSH's Connection and WebServer services, then
 * registers the authenticated /haow channel; the registration is owned by the
 * plugin context and removed with it. The data root is resolved lazily on the
 * first RPC and is never touched during import or plugin activation.
 * @param ctx - host plugin context (Cordis).
 */
export function registerHaowStorage(ctx) {
  if (!ctx || typeof ctx.inject !== 'function') throw new TypeError('Haow storage: a Cordis context is required')
  let cachedRoot
  let cachedStore
  const getStore = () => {
    const root = join(haowStoreProfileDir(ctx), 'haow')
    if (cachedStore === undefined || cachedRoot !== root) {
      cachedRoot = root
      cachedStore = createStorage(root)
    }
    return cachedStore
  }
  const handler = createHaowRpcHandler(getStore)
  ctx.inject(['connection', 'webServer'], (scope) => {
    scope.connection.rpc.handle(HAOW_RPC.channel, handler)
  })
}
