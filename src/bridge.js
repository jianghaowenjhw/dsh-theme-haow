// Haow client bridge: talks to the host style store over DSH's generic
// Connection RPC channel (/haow). No HTTP port, no session binding and no
// browser globals at module load. The host entry shares HAOW_RPC from here.
import { validateSettings, validateStyle } from './schema.js'

// Wire contract shared with src/storage.js. The channel and endpoint names use
// only characters accepted by DSH's Connection RPC registry.
export const HAOW_RPC = Object.freeze({ channel: '/haow', methods: Object.freeze({ load: 'load', save: 'save', saveSettings: 'saveSettings', remove: 'remove' }) })

const haowBridgeChannelName = 'haow:storage:v1'
const haowBridgeIdPattern = /^[a-z][a-z0-9-]{0,63}$/
const haowBridgeModes = ['light', 'dark']

function haowBridgeError(code, message, details, cause) {
  const error = new Error(message)
  error.name = 'HaowStorageError'
  error.code = code
  if (details !== undefined) error.details = details
  if (cause !== undefined) error.cause = cause
  return error
}

function haowBridgeMessage(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}

function haowBridgeCheckTarget(mode, id) {
  if (typeof mode !== 'string' || !haowBridgeModes.includes(mode) || typeof id !== 'string' || !haowBridgeIdPattern.test(id)) {
    throw haowBridgeError('haow/invalid-target', '样式目标无效：mode 必须是 light/dark，id 必须是小写字母开头的字母数字短横线组合。')
  }
  if (id === 'default') throw haowBridgeError('haow/reserved-id', '内置原版 default 不能保存或删除，请另存为用户风格。')
}

/**
 * Create the client half of Haow's profile storage.
 * Safe to call synchronously from register(): it performs no I/O until one of
 * the four storage methods is invoked, and looks up DSH's Connection service
 * lazily through ctx.get('connection'). The client plugin must still declare
 * 'connection' in its Cordis inject list so apply waits for that service.
 * @param ctx - client plugin context (Cordis).
 * @returns load/save/saveSettings/remove plus optional subscribe/dispose.
 */
export function createBridge(ctx) {
  const origin = 'haow-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  const listeners = new Set()
  let port

  function ensurePort() {
    if (port !== undefined) return port
    try {
      const Constructor = typeof globalThis === 'undefined' ? undefined : globalThis.BroadcastChannel
      if (typeof Constructor !== 'function') return undefined
      const created = new Constructor(haowBridgeChannelName)
      if (created && typeof created.unref === 'function') created.unref()
      created.onmessage = event => {
        const data = event && event.data
        if (!data || data.type !== 'haow:changed' || data.origin === origin) return
        for (const listener of [...listeners]) {
          try { listener() } catch (error) {
            if (typeof console !== 'undefined' && console && typeof console.error === 'function') console.error('Haow: storage change listener failed', error)
          }
        }
      }
      port = created
    } catch {
      port = undefined
    }
    return port
  }

  function closePort() {
    const closing = port
    port = undefined
    if (closing === undefined) return
    try { closing.onmessage = null } catch { /* the port may already be closed */ }
    try { closing.close() } catch { /* the port may already be closed */ }
  }

  function announce() {
    const channel = ensurePort()
    if (channel === undefined) return
    try { channel.postMessage({ type: 'haow:changed', origin }) } catch { /* the local save already succeeded; other windows miss one refresh */ }
  }

  function connection() {
    try {
      return ctx && typeof ctx.get === 'function' ? ctx.get('connection') : undefined
    } catch {
      return undefined
    }
  }

  async function call(method, payload) {
    const active = connection()
    if (!active || !active.rpc || typeof active.rpc.call !== 'function') {
      throw haowBridgeError('HAOW_HOST_UNAVAILABLE', 'Haow 宿主存储不可用：DSH Connection 服务尚未就绪。')
    }
    let result
    try {
      result = await active.rpc.call(HAOW_RPC.channel, method, payload)
    } catch (cause) {
      throw haowBridgeError('HAOW_HOST_UNAVAILABLE', 'Haow 宿主存储连接失败：' + haowBridgeMessage(cause), undefined, cause)
    }
    if (result && result.ok === true) return result.value
    const failure = result && result.error
    if (failure && typeof failure === 'object') {
      const code = typeof failure.code === 'string' && failure.code ? failure.code : 'haow/internal'
      const message = typeof failure.message === 'string' && failure.message ? failure.message : 'Haow 宿主存储请求失败。'
      throw haowBridgeError(code, message, failure.details)
    }
    throw haowBridgeError('haow/internal', 'Haow 宿主返回了无法识别的响应。')
  }

  return {
    /** Load the persisted settings and user styles. Never includes the factory default style. */
    async load() {
      return await call(HAOW_RPC.methods.load, null)
    },

    /** Validate and persist a complete Style, resolving to the normalized style that was written. */
    async save(style) {
      let normalized
      try { normalized = validateStyle(style) } catch (error) {
        throw haowBridgeError('haow/invalid-style', '样式无效：' + haowBridgeMessage(error), undefined, error)
      }
      if (normalized.id === 'default') throw haowBridgeError('haow/reserved-id', '内置原版 default 不能保存，请另存为用户风格。')
      const written = await call(HAOW_RPC.methods.save, { style: normalized })
      announce()
      return written === undefined ? normalized : written
    },

    /** Validate and persist the complete settings document, resolving to the normalized settings. */
    async saveSettings(settings) {
      let normalized
      try { normalized = validateSettings(settings) } catch (error) {
        throw haowBridgeError('haow/invalid-settings', '设置无效：' + haowBridgeMessage(error), undefined, error)
      }
      const written = await call(HAOW_RPC.methods.saveSettings, { settings: normalized })
      announce()
      return written === undefined ? normalized : written
    },

    /** Delete one user style. Missing files are already removed; the built-in default is protected. */
    async remove(mode, id) {
      haowBridgeCheckTarget(mode, id)
      await call(HAOW_RPC.methods.remove, { mode, id })
      announce()
    },

    /**
     * Optional cross-window notification. Fires when another window commits a
     * storage change (BroadcastChannel). Returns an idempotent unsubscribe.
     * @param listener - called without arguments after another window saved.
     */
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {}
      listeners.add(listener)
      ensurePort()
      let active = true
      return () => {
        if (!active) return
        active = false
        listeners.delete(listener)
        if (listeners.size === 0) closePort()
      }
    },

    /** Release the optional BroadcastChannel. State may call it on view teardown. */
    dispose() {
      listeners.clear()
      closePort()
    },
  }
}
