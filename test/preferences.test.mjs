// Tests for the Haow v2 client editing state.
//
// Everything here is pure code: an in-memory host bridge that speaks the same
// contract as src/bridge.js (schema-validated load/save/saveSettings/remove and
// an optional subscribe) plus an in-memory localStorage adapter. Nothing reads
// or writes a real profile, no DOM or React is involved, and no dependency is
// installed.
import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { viewStore } from '../src/preferences.js'
import {
  blocks, defaultStyle, defaultSettings, validateStyle, validateSettings, effectiveValue, migrateV1,
} from '../src/schema.js'

const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const MEM_KEY = 'haow-state-test:view:v1'
const FALLBACK_KEY = MEM_KEY + ':v2'

// --------------------------------------------------------------- environment

const ORIGINAL_LOCAL_STORAGE = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
function setLocalStorage(value) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, enumerable: false, writable: true, value })
}
setLocalStorage(undefined)
beforeEach(() => { setLocalStorage(undefined) })
after(() => {
  if (ORIGINAL_LOCAL_STORAGE) Object.defineProperty(globalThis, 'localStorage', ORIGINAL_LOCAL_STORAGE)
  else delete globalThis.localStorage
})

function memoryStorage(seed) {
  const map = new Map(Object.entries(seed || {}))
  let getError = null
  let setError = null
  return {
    getItem(key) { if (getError) throw getError; return map.has(String(key)) ? map.get(String(key)) : null },
    setItem(key, value) { if (setError) throw setError; map.set(String(key), String(value)) },
    removeItem(key) { map.delete(String(key)) },
    _map: map,
    failGet(error) { getError = error },
    failSet(error) { setError = error },
  }
}

function makeCtx() {
  const disposers = []
  return {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') disposers.push(cleanup)
    },
    dispose() {
      while (disposers.length) {
        const cleanup = disposers.pop()
        try { cleanup() } catch { /* ignore */ }
      }
    },
  }
}

function createHost(initial = {}) {
  const data = {
    settings: validateSettings(initial.settings ? clone(initial.settings) : defaultSettings()),
    styles: (initial.styles || []).map(style => validateStyle(clone(style))),
    warnings: Array.isArray(initial.warnings) ? initial.warnings.slice() : [],
    // Mirrors host storage: a real settings.json exists once saveSettings has
    // written it, even when it later contains only default values.
    hasSettings: initial.hasSettings === true,
  }
  const calls = { load: 0, save: [], saveSettings: [], remove: [] }
  const failures = { load: null, save: null, saveSettings: null, remove: null }
  const listeners = new Set()
  let saveGate = null
  const bridge = {
    async load() {
      calls.load += 1
      if (failures.load) throw failures.load
      return { settings: clone(data.settings), styles: clone(data.styles), warnings: data.warnings.slice(), hasSettings: data.hasSettings }
    },
    async save(style) {
      const normalized = validateStyle(style)
      calls.save.push(clone(style))
      if (failures.save) throw failures.save
      if (saveGate) await saveGate.promise
      if (normalized.id === 'default') {
        const error = new Error('Haow storage: the factory original cannot be saved')
        error.code = 'haow/reserved-id'
        throw error
      }
      data.styles = data.styles
        .filter(item => !(item.mode === normalized.mode && item.id === normalized.id))
        .concat([normalized])
      return clone(normalized)
    },
    async saveSettings(settings) {
      calls.saveSettings.push(clone(settings))
      if (failures.saveSettings) throw failures.saveSettings
      const normalized = validateSettings(settings)
      data.settings = clone(normalized)
      data.hasSettings = true
      return clone(normalized)
    },
    async remove(mode, id) {
      calls.remove.push({ mode, id })
      if (failures.remove) throw failures.remove
      data.styles = data.styles.filter(item => !(item.mode === mode && item.id === id))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  return {
    data, calls, failures, bridge, listeners,
    pauseSave() {
      let release
      const promise = new Promise(resolve => { release = resolve })
      saveGate = { promise }
      return {
        release() { saveGate = null; release() },
      }
    },
    // Simulate BroadcastChannel delivery to other windows (the real bridge
    // never notifies the window that performed the write).
    notifyOthers(skip = 0) {
      for (const listener of Array.from(listeners).slice(skip)) listener()
    },
  }
}

async function ready(store) {
  await store.flush()
  const snap = store.snapshot()
  assert.equal(snap.ready, true, 'store should be ready after flush')
  return snap
}

// ---------------------------------------------------------------- fixtures

const colorPaths = new Set()
for (const block of blocks) {
  for (const field of block.fields) {
    if (field.type === 'color') colorPaths.add(block.id + '.' + field.key)
  }
}

const PATH = {
  size: 'base.size',
  baseLineHeight: 'base.lineHeight',
  a2ui: 'base.a2ui',
  pFont: 'p.zhFont',
  pAlign: 'p.align',
  pLineHeight: 'p.lineHeight',
  pColor: 'p.color',
  linkColor: 'link.color',
  quoteBorder: 'quote.borderColor',
  gap: 'image.gap',
  h1Size: 'h1.size',
  h2Size: 'h2.size',
}

function styleOf(mode, id, name, values) {
  return validateStyle({ version: 2, id, name, mode, values })
}

const WARM_VALUES = {
  'base.size': 20,
  'base.lineHeight': 1.8,
  'base.a2ui': false,
  'p.zhFont': 'LXGW WenKai',
  'p.lineHeight': 2.05,
  'p.align': 'justify',
  'link.color': '#123456',
  'quote.borderColor': '#abcdef',
}
const warmLight = styleOf('light', 'warm', '暖纸', WARM_VALUES)
const inkDark = styleOf('dark', 'ink', '墨夜', {
  'base.size': 19, 'h1.size': 1.9, 'link.color': '#ff8800', 'codeBlock.background': '#102030',
})
const coolLight = styleOf('light', 'cool', '清简', { 'base.size': 17, 'h2.size': 1.6, 'base.fullWidth': false })
const defaultLight = styleOf('light', 'default', '青笺', {})
const defaultDark = styleOf('dark', 'default', '松烟', {})

const V1_RAW = {
  size: 20, responsive: false, lineHeight: 1.8, width: 50,
  fullWidth: false, fonts: false, a2ui: false, preview: false,
}

function unavailableHost(message) {
  const error = new Error(message || '宿主存储不可用')
  error.code = 'HAOW_HOST_UNAVAILABLE'
  return error
}

// =================================================================== loading

test('load: host styles are split per mode with one factory original each; snapshots stay stable', async () => {
  const host = createHost({
    settings: {
      ...defaultSettings(),
      active: { light: 'warm', dark: 'ink' },
      pins: ['base.size', 'p.color', 'not.a.path', 'p.color'],
      panel: true,
      showSwitcher: false,
    },
    styles: [warmLight, inkDark],
  })
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)

  const before = store.snapshot()
  assert.equal(before.ready, false)
  assert.equal(before.loading, true)
  assert.equal(before.error, null)
  assert.deepEqual(before.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(before.styles.dark.map(style => style.id), ['default'])
  assert.equal(store.current('light').id, 'default')

  let calls = 0
  const unsubscribe = store.subscribe(() => { calls += 1 })
  const snap = await ready(store)
  assert.ok(calls >= 1)
  assert.equal(host.calls.load, 1)
  assert.equal(snap.error, null)
  assert.equal(snap.notice, null)
  assert.equal(snap.loading, false)
  assert.equal(snap.readOnly, false)
  assert.equal(snap.source, 'host')
  assert.equal(snap.temporary, false)
  assert.deepEqual(snap.dirty, { light: false, dark: false })
  assert.deepEqual(snap.warnings, [])
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'warm'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default', 'ink'])
  assert.equal(snap.styles.light[0].name, '青笺')
  assert.equal(snap.styles.dark[0].name, '松烟')
  assert.deepEqual(snap.styles.light[0].values, {})
  assert.deepEqual(snap.styles.light[0], defaultLight)
  assert.deepEqual(snap.styles.dark[0], defaultDark)
  assert.notEqual(snap.styles.light[0], snap.styles.dark[0])
  assert.deepEqual(snap.styles.light[1], warmLight)
  assert.deepEqual(snap.settings.active, { light: 'warm', dark: 'ink' })
  assert.deepEqual(snap.settings.pins, ['base.size', 'p.color'])
  assert.equal(snap.settings.panel, true)
  assert.equal(snap.settings.showSwitcher, false)

  assert.equal(store.snapshot(), snap)
  assert.equal(store.current('light'), store.current('light'))
  assert.equal(store.current('light').id, 'warm')
  assert.deepEqual(store.current('light').values, warmLight.values)
  assert.equal(store.current('dark').id, 'ink')
  assert.equal(store.current('nope'), null)

  const result = store.change('light', PATH.size, 21)
  assert.equal(result.ok, true)
  assert.equal(calls, 2)
  assert.notEqual(store.snapshot(), snap)
  // Earlier snapshots and their style objects are not mutated by later edits.
  assert.equal(snap.dirty.light, false)
  assert.equal(snap.styles.light[1].values['base.size'], 20)
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light').values['base.size'], 21)
  assert.equal(host.calls.save.length, 0)
  unsubscribe()
  ctx.dispose()
})

test('load: factory originals are always present, even when the host returns reserved ids', async () => {
  const host = createHost({ styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  // Simulate a tolerant bridge that also shipped the factory originals.
  host.bridge.load = async () => ({ settings: defaultSettings(), styles: [warmLight, defaultLight, inkDark, defaultDark] })
  const snap = await ready(store)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'warm'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default', 'ink'])
  assert.equal(store.current('dark').id, 'default')
})

test('load: host warnings are surfaced and missing active ids fall back to the original in memory', async () => {
  const host = createHost({
    settings: { ...defaultSettings(), active: { light: 'ghost', dark: 'ink' } },
    styles: [inkDark],
    warnings: ['styles/broken.light.json 已跳过'],
  })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.deepEqual(snap.warnings, ['styles/broken.light.json 已跳过'])
  assert.deepEqual(snap.settings.active, { light: 'default', dark: 'ink' })
  assert.equal(snap.error, null)
  assert.equal(snap.readOnly, false)
  assert.equal(host.calls.saveSettings.length, 0)
})

// ==================================================================== change

test('change: edits are synchronous in-memory drafts with schema cleaning; no disk writes happen', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  let result = store.change('light', PATH.size, 21.26)
  assert.equal(result.ok, true)
  assert.equal(result.dirty, true)
  assert.equal(store.current('light').values['base.size'], 21.5) // clamped to step 0.5 from min 14
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.snapshot().dirty.dark, false)
  assert.equal(store.current('dark').id, 'default')
  assert.equal(host.calls.save.length, 0)

  // Removing an override restores inheritance/defaults, not the saved override.
  result = store.change('light', PATH.size, undefined)
  assert.equal(result.ok, true)
  assert.equal(Object.hasOwn(store.current('light').values, 'base.size'), false)
  assert.equal(effectiveValue(store.current('light'), 'base.size'), 18)
  assert.equal(store.snapshot().dirty.light, true) // relative to saved warm (base.size 20)

  // Setting the saved value again clears the draft.
  store.change('light', PATH.size, 20)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.current('light'), store.snapshot().styles.light[1])

  // p.lineHeight inherits base.lineHeight when not overridden.
  store.change('light', PATH.pLineHeight, 2.1234)
  assert.equal(store.current('light').values['p.lineHeight'], 2.125)
  assert.equal(effectiveValue(store.current('light'), 'p.lineHeight'), 2.125)
  store.change('light', PATH.pLineHeight, undefined)
  assert.equal(Object.hasOwn(store.current('light').values, 'p.lineHeight'), false)
  assert.equal(effectiveValue(store.current('light'), 'p.lineHeight'), 1.8)

  // Explicit 0 is a real override, not a missing value.
  store.change('dark', PATH.gap, 0)
  assert.equal(store.current('dark').values['image.gap'], 0)
  assert.equal(effectiveValue(store.current('dark'), 'image.gap'), 0)
  assert.equal(store.snapshot().dirty.dark, true)
  store.change('dark', PATH.gap, undefined)
  assert.equal(store.snapshot().dirty.dark, false)

  // A value equal to the field default is dropped by the schema => reset.
  store.change('dark', PATH.a2ui, false)
  assert.equal(store.current('dark').values['base.a2ui'], false)
  assert.equal(store.snapshot().dirty.dark, true)
  store.change('dark', PATH.a2ui, true)
  assert.equal(Object.hasOwn(store.current('dark').values, 'base.a2ui'), false)
  assert.equal(store.snapshot().dirty.dark, false)

  // A saved override can be removed even when the factory default differs.
  store.change('light', PATH.pAlign, undefined)
  assert.equal(Object.hasOwn(store.current('light').values, 'p.align'), false)
  assert.equal(effectiveValue(store.current('light'), 'p.align'), 'start')
  assert.equal(store.snapshot().dirty.light, true)
  store.change('light', PATH.pAlign, 'justify')
  assert.equal(store.snapshot().dirty.light, true) // p.lineHeight is still removed
  store.change('light', PATH.pLineHeight, 2.05)
  assert.equal(store.snapshot().dirty.light, false)

  // Select and font helpers that clean to the default mean reset.
  store.change('light', PATH.pFont, '   ')
  assert.equal(Object.hasOwn(store.current('light').values, 'p.zhFont'), false)
  assert.equal(store.snapshot().dirty.light, true)
  store.change('light', PATH.pFont, 'LXGW WenKai')
  assert.equal(store.snapshot().dirty.light, false)

  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
})

test('change: invalid values, unknown paths and bad modes are rejected without changing the draft', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)
  store.change('light', PATH.size, 21)
  const currentBefore = store.current('light')
  const dirtyBefore = store.snapshot().dirty.light

  const invalid = [
    [PATH.size, 'big'],
    [PATH.size, Number.NaN],
    [PATH.size, Number.POSITIVE_INFINITY],
    [PATH.a2ui, 'false'],
    [PATH.pAlign, 'middle'],
    [PATH.pFont, 'bad;font'],
    [PATH.pFont, 'x'.repeat(129)],
    [PATH.pColor, 'red'],
    [PATH.pColor, 123],
    [PATH.pLineHeight, null],
  ]
  for (const [path, value] of invalid) {
    const result = store.change('light', path, value)
    assert.equal(result.ok, false, 'expected rejection for ' + path + ' = ' + String(value))
    assert.equal(result.reason, 'invalid-value')
    assert.ok(result.error)
    assert.equal(store.snapshot().notice.kind, 'error')
    assert.equal(store.snapshot().notice.code, 'invalid-value')
    assert.equal(store.current('light'), currentBefore)
    assert.equal(store.snapshot().dirty.light, dirtyBefore)
    assert.equal(store.snapshot().dirty.dark, false)
  }

  let result = store.change('light', 'not.a.real.path', 1)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'unknown-field')

  result = store.change('light', 'no.such.field', 1)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'unknown-field')

  result = store.change('sepia', PATH.size, 20)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'mode')
  assert.equal(store.snapshot().notice.code, 'mode')

  assert.equal(store.current('light').values['base.size'], 21)
  assert.equal(host.calls.save.length, 0)
})

test('change: null-default inherited fields, weight selects and new pin paths follow the schema', async () => {
  const host = createHost({})
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  // Inherited font: '' means "follow the parent" and is not stored.
  let result = store.change('light', 'th.zhFont', '')
  assert.equal(result.ok, true)
  assert.equal(result.dirty, false)
  assert.deepEqual(store.current('light').values, {})
  result = store.change('light', 'th.zhFont', 'Source Han Serif SC')
  assert.equal(result.ok, true)
  assert.equal(store.current('light').values['th.zhFont'], 'Source Han Serif SC')
  assert.equal(effectiveValue(store.current('light'), 'th.zhFont'), 'Source Han Serif SC')
  store.change('light', 'th.zhFont', undefined)
  assert.equal(effectiveValue(store.current('light'), 'th.zhFont'), '')

  // td.zhFont inherits table.zhFont; an explicit override wins, '' returns to it.
  store.change('light', 'table.zhFont', 'LXGW WenKai')
  assert.equal(effectiveValue(store.current('light'), 'td.zhFont'), 'LXGW WenKai')
  store.change('light', 'td.zhFont', 'Noto Serif SC')
  assert.equal(effectiveValue(store.current('light'), 'td.zhFont'), 'Noto Serif SC')
  store.change('light', 'td.zhFont', '')
  assert.equal(Object.hasOwn(store.current('light').values, 'td.zhFont'), false)
  assert.equal(effectiveValue(store.current('light'), 'td.zhFont'), 'LXGW WenKai')
  result = store.change('light', 'td.zhFont', 'bad;font')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-value')

  // Null-default numbers: any finite number in range is an explicit override,
  // even when it equals the currently inherited value or is zero.
  store.change('light', 'table.size', 1.1)
  result = store.change('light', 'th.size', 1.1)
  assert.equal(result.ok, true)
  assert.equal(store.current('light').values['th.size'], 1.1)
  assert.equal(effectiveValue(store.current('light'), 'th.size'), 1.1)
  result = store.change('light', 'th.px', 0)
  assert.equal(result.ok, true)
  assert.equal(store.current('light').values['th.px'], 0)
  assert.equal(effectiveValue(store.current('light'), 'th.px'), 0)
  store.change('light', 'th.px', 13.5)
  assert.equal(store.current('light').values['th.px'], 13.5)
  store.change('light', 'th.px', undefined)
  assert.equal(Object.hasOwn(store.current('light').values, 'th.px'), false)
  assert.equal(effectiveValue(store.current('light'), 'th.px'), 0) // table.px default 0
  result = store.change('light', 'th.lineHeight', null)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-value')

  // Weight selects accept option strings; 'auto' is the default => reset.
  result = store.change('light', 'h1.weight', '700')
  assert.equal(result.ok, true)
  assert.equal(store.current('light').values['h1.weight'], '700')
  assert.equal(effectiveValue(store.current('light'), 'h1.weight'), '700')
  result = store.change('light', 'h1.weight', 'bold')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-value')
  result = store.change('light', 'h1.weight', 'auto')
  assert.equal(result.ok, true)
  assert.equal(Object.hasOwn(store.current('light').values, 'h1.weight'), false)

  // New paths can be pinned.
  result = await store.pin('th.paddingX')
  assert.equal(result.ok, true)
  assert.ok(store.snapshot().settings.pins.includes('th.paddingX'))
  assert.equal(host.calls.save.length, 0)
})

// ====================================================================== save

test('save: the factory original is editable as a draft but can only be saved as a new named style', async () => {
  const host = createHost({})
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  store.change('light', PATH.size, 20)
  assert.equal(store.current('light').id, 'default')
  assert.equal(store.snapshot().dirty.light, true)

  let result = await store.save('light')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'needSaveAs')
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(store.snapshot().dirty.light, true)

  result = await store.save('light', '   ')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'needSaveAs')
  assert.equal(host.calls.save.length, 0)

  result = await store.save('light', '我的阅读')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'style')
  assert.equal(result.style.name, '我的阅读')
  assert.equal(result.style.mode, 'light')
  assert.deepEqual(result.style.values, { 'base.size': 20 })
  assert.equal(host.calls.save.length, 1)
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(host.data.settings.active.light, 'style')
  assert.equal(host.data.settings.active.dark, 'default')
  assert.deepEqual(host.data.styles.map(style => [style.mode, style.id]), [['light', 'style']])
  let snap = store.snapshot()
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'style'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.dirty, { light: false, dark: false })
  assert.equal(snap.settings.active.light, 'style')
  assert.equal(store.current('light').id, 'style')
  assert.equal(snap.notice.kind, 'success')
  assert.equal(snap.notice.code, 'saved-as')
  assert.equal(snap.styles.light[0].values['base.size'], undefined) // original untouched

  // Saving an existing user style updates it in place.
  store.change('light', PATH.size, 22)
  assert.equal(store.snapshot().dirty.light, true)
  result = await store.save('light')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'style')
  assert.equal(result.style.name, '我的阅读')
  assert.deepEqual(result.style.values, { 'base.size': 22 })
  assert.equal(host.calls.save.length, 2)
  assert.equal(host.calls.saveSettings.length, 1) // active id did not change
  assert.equal(host.data.styles.length, 1)
  assert.equal(host.data.styles[0].values['base.size'], 22)
  snap = store.snapshot()
  assert.equal(snap.dirty.light, false)
  assert.equal(snap.notice.kind, 'success')
  assert.equal(snap.notice.code, 'saved')
  assert.equal(store.current('light').values['base.size'], 22)

  // Saving with nothing to save is a harmless no-op.
  result = await store.save('light')
  assert.equal(result.ok, true)
  assert.equal(result.unchanged, true)
  assert.equal(host.calls.save.length, 2)
  assert.equal(host.calls.saveSettings.length, 1)
})

test('save: an edit made while a save is in flight stays dirty over the newly saved baseline', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)
  store.change('light', PATH.size, 22)
  const gate = host.pauseSave()
  const pending = store.save('light')
  await new Promise(resolve => setImmediate(resolve)) // let the save task reach the paused bridge
  assert.equal(host.calls.save.length, 1)
  assert.equal(host.calls.save[0].values['base.size'], 22)
  store.change('light', PATH.size, 23) // newer edit while the write is in flight
  gate.release()
  const result = await pending
  assert.equal(result.ok, true)
  assert.equal(host.data.styles[0].values['base.size'], 22)
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light').values['base.size'], 23)
  assert.equal(store.snapshot().styles.light[1].values['base.size'], 22)
  await store.save('light')
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(host.data.styles[0].values['base.size'], 23)
})

test('save: the other appearance mode is completely isolated', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'ink' } }, styles: [warmLight, inkDark] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)
  store.change('dark', PATH.size, 21)
  await store.save('dark')
  assert.equal(host.data.styles.find(style => style.mode === 'dark').values['base.size'], 21)
  assert.equal(host.data.styles.find(style => style.mode === 'light').values['base.size'], 20)
  assert.equal(store.current('light').values['base.size'], 20)
  assert.deepEqual(store.snapshot().dirty, { light: false, dark: false })
})

// ==================================================================== saveAs

test('saveAs: always creates a new user style with a unique legal id and selects it', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  store.change('light', PATH.h1Size, 2.2)
  let result = await store.saveAs('light', 'My Reading!')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'my-reading')
  assert.equal(result.style.name, 'My Reading!')
  assert.equal(result.style.mode, 'light')
  assert.equal(result.style.values['h1.size'], 2.2)
  assert.equal(result.style.values['base.size'], 20) // inherited from the saved warm draft baseline
  assert.equal(result.selected, true)
  assert.equal(host.calls.save.length, 1)
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(host.data.settings.active.light, 'my-reading')
  assert.equal(store.snapshot().dirty.light, false)
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm', 'my-reading'])
  assert.equal(store.snapshot().styles.light[1].values['h1.size'], undefined) // original warm untouched
  assert.equal(store.snapshot().notice.kind, 'success')
  assert.equal(store.snapshot().notice.code, 'saved-as')

  result = await store.saveAs('light', 'My Reading!')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'my-reading-2')
  assert.equal(host.data.settings.active.light, 'my-reading-2')
  assert.equal(store.snapshot().dirty.light, false)
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm', 'my-reading', 'my-reading-2'])

  // Non-ASCII names still produce a legal id.
  result = await store.saveAs('light', '夜读 231')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'style-231')
  assert.match(result.style.id, /^[a-z][a-z0-9-]{0,63}$/)
  assert.equal(result.style.name, '夜读 231')

  result = await store.saveAs('light', 'default')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'style-default')

  // Rejections never write.
  const savesBefore = host.calls.save.length
  const settingsBefore = host.calls.saveSettings.length
  result = await store.saveAs('light', '')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'name-required')
  assert.ok(result.error)
  result = await store.saveAs('light', '   ')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'name-required')
  result = await store.saveAs('light', 'x'.repeat(81))
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-style')
  assert.ok(result.error)
  assert.equal(store.snapshot().notice.kind, 'error')
  result = await store.saveAs('light', 'bad\u0001name')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-style')
  result = await store.saveAs('light', 'Ok', 'sepia')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'mode')
  result = await store.saveAs('sepia', 'Ok')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'mode')
  assert.equal(host.calls.save.length, savesBefore)
  assert.equal(host.calls.saveSettings.length, settingsBefore)
})

test('saveAs to the other mode copies layout overrides only (never colors) and selects the copy', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  // Draft edits from both groups: one layout, two colors.
  store.change('light', PATH.h2Size, 1.85)
  store.change('light', PATH.linkColor, '#00aa88')
  store.change('light', PATH.pColor, '#222222')
  assert.equal(store.current('light').values['link.color'], '#00aa88')

  let result = await store.saveAs('light', '夜间排版', 'dark')
  assert.equal(result.ok, true)
  assert.equal(result.style.mode, 'dark')
  assert.equal(result.style.name, '夜间排版')
  assert.equal(result.style.id, 'style')
  assert.equal(result.selected, true)
  assert.equal(host.data.settings.active.dark, 'style')
  assert.equal(host.data.settings.active.light, 'warm')
  assert.equal(Object.keys(result.style.values).some(path => colorPaths.has(path)), false)
  for (const path of Object.keys(result.style.values)) {
    assert.notEqual(colorPaths.has(path), true, path + ' must not be copied across modes')
  }
  assert.equal(result.style.values['base.size'], 20)
  assert.equal(result.style.values['base.lineHeight'], 1.8)
  assert.equal(result.style.values['base.a2ui'], false)
  assert.equal(result.style.values['p.zhFont'], 'LXGW WenKai')
  assert.equal(result.style.values['p.lineHeight'], 2.05)
  assert.equal(result.style.values['p.align'], 'justify')
  assert.equal(result.style.values['h2.size'], 1.85)
  assert.equal(effectiveValue(result.style, 'link.color'), '')
  assert.equal(effectiveValue(result.style, 'p.color'), '')
  assert.equal(effectiveValue(result.style, 'quote.borderColor'), '')
  let snap = store.snapshot()
  assert.equal(snap.styles.dark[0].id, 'default')
  assert.equal(snap.styles.dark[0].values['link.color'], undefined)
  assert.equal(snap.styles.dark[1].id, 'style')
  assert.equal(store.current('dark').id, 'style')
  // The light draft is the source of the copy and remains a draft.
  assert.equal(snap.dirty.light, true)
  assert.equal(snap.dirty.dark, false)
  assert.equal(store.current('light').values['link.color'], '#00aa88')
  assert.equal(snap.notice.kind, 'success')
  assert.equal(snap.notice.code, 'saved-as-copy')

  // Same-mode save as keeps the colors (they belong to that mode).
  const copy = await store.saveAs('light', '浅色副本')
  assert.equal(copy.ok, true)
  assert.equal(copy.style.mode, 'light')
  assert.equal(copy.style.values['link.color'], '#00aa88')
  assert.equal(copy.style.values['p.color'], '#222222')
  assert.equal(copy.style.values['quote.borderColor'], '#abcdef')
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.snapshot().settings.active.light, copy.style.id)

  // A draft in the target mode blocks the copy instead of being silently lost.
  store.change('dark', PATH.size, 22.5)
  assert.equal(store.snapshot().dirty.dark, true)
  const savesBefore = host.calls.save.length
  const settingsBefore = host.calls.saveSettings.length
  const blocked = await store.saveAs('light', '又一份', 'dark')
  assert.equal(blocked.ok, false)
  assert.equal(blocked.reason, 'dirty')
  assert.ok(blocked.error)
  assert.equal(host.calls.save.length, savesBefore)
  assert.equal(host.calls.saveSettings.length, settingsBefore)
  assert.equal(store.snapshot().settings.active.dark, 'style')
  assert.equal(store.current('dark').values['base.size'], 22.5)
  assert.equal(store.snapshot().styles.dark.length, 2)

  store.discard('dark')
  const again = await store.saveAs('light', '又一份', 'dark')
  assert.equal(again.ok, true)
  assert.equal(again.style.mode, 'dark')
  assert.equal(Object.keys(again.style.values).some(path => colorPaths.has(path)), false)
  assert.equal(again.style.values['base.size'], 20)
  assert.equal(again.style.id, 'style-2')
  assert.equal(store.snapshot().settings.active.dark, 'style-2')
})

// ===================================================== switch / discard / dirty

test('switchStyle: dirty drafts block switching; discard or force allows it and persists the selection', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight, coolLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  store.change('light', PATH.size, 22)
  const snapWhileDirty = store.snapshot()
  let result = await store.switchStyle('light', 'cool')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'dirty')
  assert.ok(result.error)
  assert.equal(store.snapshot(), snapWhileDirty) // guarded switch changes nothing, not even a notice
  assert.equal(host.calls.saveSettings.length, 0)

  result = await store.switchStyle('light', 'nope')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing')
  assert.equal(host.calls.saveSettings.length, 0)

  const discarded = store.discard('light')
  assert.equal(discarded.ok, true)
  assert.equal(discarded.discarded, true)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.current('light').values['base.size'], 20)
  assert.equal(store.snapshot().notice.kind, 'info')
  assert.equal(store.snapshot().notice.code, 'discarded')

  result = await store.switchStyle('light', 'cool')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'cool')
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(host.data.settings.active.light, 'cool')
  assert.equal(store.snapshot().settings.active.light, 'cool')
  assert.equal(store.current('light').id, 'cool')
  assert.equal(store.snapshot().notice.code, 'switched')

  result = await store.switchStyle('light', 'cool')
  assert.equal(result.ok, true)
  assert.equal(result.unchanged, true)
  assert.equal(host.calls.saveSettings.length, 1)

  result = await store.switchStyle('light', 'default')
  assert.equal(result.ok, true)
  assert.equal(store.current('light').id, 'default')
  assert.deepEqual(store.current('light').values, {})
  assert.equal(host.data.settings.active.light, 'default')

  // force discards the draft and switches in one step (backup for the UI).
  store.change('light', PATH.size, 23)
  result = await store.switchStyle('light', 'warm', { force: true })
  assert.equal(result.ok, true)
  assert.equal(result.discarded, true)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.current('light').id, 'warm')
  assert.equal(store.current('light').values['base.size'], 20)
  assert.equal(host.data.settings.active.light, 'warm')

  result = await store.switchStyle('dark', 'ink')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing')
})

test('discard: restores the saved version for user styles and the factory original without touching storage', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  const clean = store.current('light')
  store.change('light', PATH.size, 23)
  store.change('light', PATH.linkColor, '')
  assert.equal(store.snapshot().dirty.light, true)
  let result = store.discard('light')
  assert.equal(result.ok, true)
  assert.equal(result.discarded, true)
  assert.equal(store.current('light'), clean)
  assert.deepEqual(store.current('light').values, warmLight.values)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.snapshot().notice.kind, 'info')
  assert.equal(store.snapshot().notice.code, 'discarded')

  // The factory original reverts to empty overrides (schema defaults).
  store.change('dark', PATH.a2ui, false)
  assert.equal(store.snapshot().dirty.dark, true)
  store.discard('dark')
  assert.deepEqual(store.current('dark').values, {})
  assert.equal(store.snapshot().dirty.dark, false)

  // Discarding without a draft is a silent no-op.
  const snap = store.snapshot()
  result = store.discard('dark')
  assert.equal(result.ok, true)
  assert.equal(result.discarded, false)
  assert.equal(store.snapshot(), snap)

  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(host.calls.remove.length, 0)
})

// ============================================================ pin and switches

test('pin, showPanel and showSwitcher persist settings immediately and reject bad input', async () => {
  const host = createHost({})
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.deepEqual(snap.settings.pins, [])
  assert.equal(snap.settings.panel, false)
  assert.equal(snap.settings.showSwitcher, true)

  let result = await store.pin(PATH.size)
  assert.equal(result.ok, true)
  assert.equal(result.pinned, true)
  assert.deepEqual(store.snapshot().settings.pins, ['base.size'])
  assert.deepEqual(host.data.settings.pins, ['base.size'])
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(store.snapshot().notice.kind, 'success')
  assert.equal(store.snapshot().notice.code, 'pinned')

  result = await store.pin(PATH.pColor)
  assert.equal(result.ok, true)
  assert.deepEqual(store.snapshot().settings.pins, ['base.size', 'p.color'])
  result = await store.pin(PATH.size)
  assert.equal(result.ok, true)
  assert.equal(result.pinned, false)
  assert.deepEqual(store.snapshot().settings.pins, ['p.color'])
  assert.deepEqual(host.data.settings.pins, ['p.color'])
  assert.equal(host.calls.saveSettings.length, 3)
  assert.equal(store.snapshot().notice.code, 'pinned')

  const settingsCalls = host.calls.saveSettings.length
  result = await store.pin('not.a.field')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'unknown-field')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(host.calls.saveSettings.length, settingsCalls)
  assert.deepEqual(store.snapshot().settings.pins, ['p.color'])

  result = await store.showPanel(true)
  assert.equal(result.ok, true)
  assert.equal(store.snapshot().settings.panel, true)
  assert.equal(host.data.settings.panel, true)
  assert.equal(host.calls.saveSettings.length, settingsCalls + 1)
  assert.equal(store.snapshot().notice.code, 'panel')
  result = await store.showPanel(true)
  assert.equal(result.ok, true)
  assert.equal(result.unchanged, true)
  assert.equal(host.calls.saveSettings.length, settingsCalls + 1)
  result = await store.showPanel('yes')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-value')
  assert.equal(store.snapshot().settings.panel, true)

  result = await store.showSwitcher(false)
  assert.equal(result.ok, true)
  assert.equal(result.showSwitcher, false)
  assert.equal(result.unchanged, false)
  assert.equal(store.snapshot().settings.showSwitcher, false)
  assert.equal(host.data.settings.showSwitcher, false)
  assert.equal(store.snapshot().settings.panel, true)
  assert.deepEqual(store.snapshot().settings.pins, ['p.color'])
  assert.equal(store.snapshot().notice.code, 'switcher')
  const afterSwitcherCalls = host.calls.saveSettings.length
  result = await store.showSwitcher(false)
  assert.equal(result.ok, true)
  assert.equal(result.unchanged, true)
  assert.equal(host.calls.saveSettings.length, afterSwitcherCalls)
  result = await store.showSwitcher(0)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-value')
  assert.equal(store.snapshot().settings.showSwitcher, false)
  assert.equal(host.calls.saveSettings.length, afterSwitcherCalls)

  // Write failures roll the in-memory change back and report the error.
  host.failures.saveSettings = new Error('disk full')
  result = await store.pin(PATH.size)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'write-failed')
  assert.match(store.snapshot().notice.text, /disk full/)
  assert.deepEqual(store.snapshot().settings.pins, ['p.color'])
  assert.deepEqual(host.data.settings.pins, ['p.color'])
  result = await store.showSwitcher(true)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.equal(store.snapshot().settings.showSwitcher, false)
  assert.equal(host.data.settings.showSwitcher, false)
  result = await store.showPanel(false)
  assert.equal(result.ok, false)
  assert.equal(store.snapshot().settings.panel, true)
  assert.equal(host.data.settings.panel, true)
  host.failures.saveSettings = null
  result = await store.pin(PATH.size)
  assert.equal(result.ok, true)
  assert.deepEqual(store.snapshot().settings.pins, ['p.color', 'base.size'])
  assert.deepEqual(host.data.settings.pins, ['p.color', 'base.size'])
})

// ===================================================================== remove

test('remove: protects the original and dirty active styles, falls back to default, and reports host failures', async () => {
  const host = createHost({
    settings: { ...defaultSettings(), active: { light: 'warm', dark: 'ink' } },
    styles: [warmLight, coolLight, inkDark],
  })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  let result = await store.remove('light', 'default')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'original')
  assert.equal(host.calls.remove.length, 0)
  assert.equal(store.snapshot().dirty.light, false)

  result = await store.remove('light', 'missing')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'missing')
  assert.equal(host.calls.remove.length, 0)

  // Removing a non-active style keeps the active selection and does not write settings.
  result = await store.remove('light', 'cool')
  assert.equal(result.ok, true)
  assert.equal(host.calls.remove.length, 1)
  assert.deepEqual(host.calls.remove[0], { mode: 'light', id: 'cool' })
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm'])
  assert.equal(store.snapshot().settings.active.light, 'warm')
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(store.snapshot().notice.kind, 'success')
  assert.equal(store.snapshot().notice.code, 'removed')

  // A dirty active style is protected unless the caller confirms with force.
  store.change('light', PATH.size, 22)
  result = await store.remove('light', 'warm')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'dirty')
  assert.ok(result.error)
  assert.equal(host.calls.remove.length, 1)
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm'])
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light').values['base.size'], 22)

  result = await store.remove('light', 'warm', { force: true })
  assert.equal(result.ok, true)
  assert.equal(result.active, 'default')
  assert.equal(host.calls.remove.length, 2)
  assert.deepEqual(host.data.styles.filter(style => style.mode === 'light').map(style => style.id), [])
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default'])
  assert.equal(store.snapshot().settings.active.light, 'default')
  assert.equal(host.data.settings.active.light, 'default')
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.snapshot().notice.kind, 'success')
  assert.equal(store.snapshot().notice.code, 'removed')

  // Host removal failure leaves the list and selection untouched.
  host.failures.remove = Object.assign(new Error('permission denied'), { code: 'haow/forbidden' })
  result = await store.remove('dark', 'ink')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'write-failed')
  assert.match(store.snapshot().notice.text, /permission denied/)
  assert.deepEqual(store.snapshot().styles.dark.map(style => style.id), ['default', 'ink'])
  assert.equal(store.snapshot().settings.active.dark, 'ink')
  assert.equal(host.calls.saveSettings.length, 1)
  host.failures.remove = null

  // If the style file was removed but persisting the fallback selection fails,
  // the deletion is reported as done with a warning and memory stays consistent.
  host.failures.saveSettings = new Error('settings readonly')
  result = await store.remove('dark', 'ink')
  assert.equal(result.ok, true)
  assert.ok(result.warning)
  assert.equal(result.active, 'default')
  assert.equal(store.snapshot().notice.kind, 'warn')
  assert.equal(store.snapshot().notice.code, 'removed-settings-unsaved')
  assert.deepEqual(store.snapshot().styles.dark.map(style => style.id), ['default'])
  assert.equal(store.snapshot().settings.active.dark, 'default')
  assert.equal(store.current('dark').id, 'default')
  assert.equal(host.data.settings.active.dark, 'ink') // stale on disk; reconciled on next load
  host.failures.saveSettings = null
  const reloaded = await store.reload()
  assert.equal(reloaded.ok, true)
  assert.equal(store.snapshot().settings.active.dark, 'default')
})

// ===================================================================== import

test('importStyle: validates JSON and structure, renames conflicting ids, never overwrites, and selects when safe', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  for (const raw of ['{', '[]', '"text"', 'null', JSON.stringify({ version: 1, id: 'a', name: 'A', mode: 'light', values: {} })]) {
    const bad = await store.importStyle(raw)
    assert.equal(bad.ok, false, 'should reject ' + raw)
    assert.ok(['invalid-json', 'invalid-style'].includes(bad.reason))
    assert.ok(bad.error)
    assert.equal(store.snapshot().notice.kind, 'error')
  }
  let result = await store.importStyle({ version: 2, id: 'Bad ID', name: 'Bad', mode: 'light', values: {} })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-style')
  result = await store.importStyle({ version: 2, id: 'valid', name: '', mode: 'light', values: {} })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-style')
  result = await store.importStyle({ version: 2, id: 'valid', name: 'Ok', mode: 'sepia', values: {} })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-style')
  assert.equal(host.calls.save.length, 0)
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm'])

  // Valid import as a JSON string; unknown/invalid fields are cleaned by the schema.
  const imported = JSON.stringify({
    version: 2, id: 'calm', name: 'Calm', mode: 'light',
    values: { 'base.size': 999, 'p.align': 'bogus', 'not.a.path': 1, 'base.a2ui': false },
  })
  result = await store.importStyle(imported)
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'calm')
  assert.equal(result.style.name, 'Calm')
  assert.equal(result.renamed, false)
  assert.equal(result.selected, true)
  assert.deepEqual(result.style.values, { 'base.size': 26, 'base.a2ui': false })
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm', 'calm'])
  assert.equal(store.snapshot().settings.active.light, 'calm')
  assert.equal(host.data.settings.active.light, 'calm')
  assert.equal(host.calls.save.length, 1)
  assert.equal(store.snapshot().notice.kind, 'success')
  assert.equal(store.snapshot().notice.code, 'imported')

  // An id conflict (or the reserved id) gets a new legal id; the existing style is untouched.
  result = await store.importStyle({ version: 2, id: 'warm', name: '导入的一份', mode: 'light', values: { 'base.size': 19 } })
  assert.equal(result.ok, true)
  assert.equal(result.renamed, true)
  assert.equal(result.style.id, 'style')
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), ['default', 'warm', 'calm', 'style'])
  assert.equal(store.snapshot().styles.light[1].values['base.size'], 20)
  assert.equal(result.style.values['base.size'], 19)
  assert.equal(store.snapshot().settings.active.light, 'style')
  assert.equal(store.snapshot().notice.kind, 'success')

  // Wrapper shape {style: {...}} is tolerated too.
  result = await store.importStyle({ style: { version: 2, id: 'wrapped', name: 'Wrapped', mode: 'dark', values: { 'h1.size': 2.1 } } })
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'wrapped')
  assert.equal(store.snapshot().settings.active.dark, 'wrapped')
  assert.deepEqual(store.snapshot().styles.dark.map(style => style.id), ['default', 'wrapped'])

  // The reserved id is renamed for imports too.
  result = await store.importStyle({ version: 2, id: 'default', name: 'Dark Copy', mode: 'dark', values: { 'base.size': 18.5 } })
  assert.equal(result.ok, true)
  assert.equal(result.renamed, true)
  assert.equal(result.style.id, 'dark-copy')
  assert.equal(store.snapshot().styles.dark.length, 3)

  // A dirty mode keeps its draft and selection; the import is stored but not selected.
  store.change('light', PATH.size, 21)
  const currentBefore = store.current('light')
  const savesBefore = host.calls.save.length
  result = await store.importStyle(JSON.stringify({ version: 2, id: 'extra', name: 'Extra', mode: 'light', values: { 'h2.size': 1.8 } }))
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'extra')
  assert.equal(result.selected, false)
  assert.equal(host.calls.save.length, savesBefore + 1)
  assert.equal(store.snapshot().settings.active.light, 'style')
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light'), currentBefore)
  assert.equal(store.snapshot().notice.kind, 'info')
  assert.equal(store.snapshot().notice.code, 'imported')
  assert.ok(store.snapshot().styles.light.some(style => style.id === 'extra'))

  // Host write failures never add the style to the list.
  host.failures.save = Object.assign(new Error('只读磁盘'), { code: 'haow/io-error' })
  const before = store.snapshot()
  result = await store.importStyle({ version: 2, id: 'fresh', name: 'Fresh', mode: 'light', values: { 'h3.size': 1.4 } })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.match(result.error, /只读磁盘/)
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'write-failed')
  assert.equal(store.snapshot().styles.light.some(style => style.id === 'fresh'), false)
  assert.equal(store.snapshot().notice !== before.notice, true)
  assert.equal(store.current('light'), currentBefore)
})

// ===================================================================== export

test('exportStyle: returns round-trippable JSON for the current draft or a saved style without mutating anything', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  store.change('light', PATH.size, 21.5)
  const exportedCurrent = store.exportStyle('light')
  assert.equal(typeof exportedCurrent, 'string')
  const current = JSON.parse(exportedCurrent)
  assert.deepEqual(current, store.current('light'))
  assert.equal(current.id, 'warm')
  assert.equal(current.values['base.size'], 21.5)
  assert.deepEqual(validateStyle(current), current)

  const exportedSaved = JSON.parse(store.exportStyle('light', 'warm'))
  assert.deepEqual(exportedSaved, warmLight)
  assert.equal(exportedSaved.values['base.size'], 20)

  const exportedOriginal = JSON.parse(store.exportStyle('light', 'default'))
  assert.equal(exportedOriginal.id, 'default')
  assert.deepEqual(exportedOriginal.values, {})

  assert.equal(store.exportStyle('light', 'missing'), null)
  assert.equal(store.exportStyle('sepia'), null)
  assert.equal(store.exportStyle('dark', 'ink'), null)
  assert.equal(JSON.parse(store.exportStyle('dark')).id, 'default')
  assert.deepEqual(JSON.parse(store.exportStyle('dark')).values, {})
  assert.equal(host.calls.save.length, 0)

  // Round trip into an empty store.
  const host2 = createHost({})
  const store2 = viewStore(makeCtx(), MEM_KEY, host2.bridge)
  await ready(store2)
  const result = await store2.importStyle(exportedCurrent)
  assert.equal(result.ok, true)
  assert.deepEqual(result.style, current)
  assert.equal(host2.data.settings.active.light, 'warm')
})

// ================================================================ v1 migration

test('v1 migration: only when there is no v2 data; old localStorage key and v2 data stay untouched', async () => {
  // Empty host + v1 preferences in the browser => migrate into two user styles.
  const storage = memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) })
  setLocalStorage(storage)
  const host = createHost({})
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)
  let snap = await ready(store)
  const expectedLight = migrateV1(V1_RAW, 'light')
  const expectedDark = migrateV1(V1_RAW, 'dark')
  assert.equal(expectedLight.id, 'legacy-v1')
  assert.equal(expectedLight.values['base.fullWidth'], false)
  assert.equal(host.calls.save.length, 2)
  assert.equal(host.calls.saveSettings.length, 1)
  assert.deepEqual(host.data.styles.map(style => [style.mode, style.id]), [['light', 'legacy-v1'], ['dark', 'legacy-v1']])
  assert.deepEqual(host.data.settings.active, { light: 'legacy-v1', dark: 'legacy-v1' })
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'legacy-v1'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default', 'legacy-v1'])
  assert.deepEqual(snap.styles.light[1], expectedLight)
  assert.deepEqual(snap.styles.dark[1], expectedDark)
  assert.equal(store.current('light').values['base.fullWidth'], false)
  assert.equal(store.current('light').values['base.fonts'], false)
  assert.equal(store.current('light').values['base.size'], 20)
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'migrated')
  assert.equal(snap.dirty.light, false)
  assert.deepEqual(snap.warnings, [])
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
  assert.equal(storage.getItem(FALLBACK_KEY), null)
  ctx.dispose()

  // Reloading the migrated host does not migrate again.
  const hostAgain = createHost({ settings: host.data.settings, styles: host.data.styles })
  const storeAgain = viewStore(makeCtx(), MEM_KEY, hostAgain.bridge)
  snap = await ready(storeAgain)
  assert.equal(hostAgain.calls.save.length, 0)
  assert.equal(hostAgain.calls.saveSettings.length, 0)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'legacy-v1'])
  assert.equal(snap.notice, null)
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
})

test('v1 migration: any existing v2 data (styles or settings) suppresses it', async () => {
  setLocalStorage(memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) }))
  let host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  let store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(host.calls.save.length, 0)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'warm'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.equal(snap.notice, null)

  setLocalStorage(memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) }))
  host = createHost({ settings: { ...defaultSettings(), panel: true } })
  store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  snap = await ready(store)
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(snap.settings.panel, true)
  assert.equal(snap.notice, null)
})

test('v1 migration: invalid or equivalent v1 data is left untouched and creates nothing', async () => {
  setLocalStorage(memoryStorage({ [MEM_KEY]: '{oops' }))
  let host = createHost({})
  let store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(host.calls.save.length, 0)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(snap.warnings.length, 1)
  assert.match(snap.warnings[0], /旧版/)
  assert.equal(globalThis.localStorage.getItem(MEM_KEY), '{oops')

  // Only unknown keys => migrateV1 returns null, nothing happens.
  const unknown = '{"theme":"dark"}'
  setLocalStorage(memoryStorage({ [MEM_KEY]: unknown }))
  host = createHost({})
  store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  snap = await ready(store)
  assert.equal(host.calls.save.length, 0)
  assert.deepEqual(snap.warnings, [])
  assert.equal(globalThis.localStorage.getItem(MEM_KEY), unknown)

  // v1 defaults that equal v2 defaults: fullWidth true => no overrides => no style.
  const equivalent = JSON.stringify({ size: 18, responsive: true, lineHeight: 1.68, width: 43, fullWidth: true, fonts: true, a2ui: true, preview: true })
  assert.deepEqual(migrateV1(equivalent, 'light').values, {})
  setLocalStorage(memoryStorage({ [MEM_KEY]: equivalent }))
  host = createHost({})
  store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  snap = await ready(store)
  assert.equal(host.calls.save.length, 0)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(snap.notice, null)
  assert.equal(globalThis.localStorage.getItem(MEM_KEY), equivalent)
})

test('v1 migration: a host write failure keeps the original data and reports a warning notice', async () => {
  const storage = memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) })
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.save = Object.assign(new Error('宿主写入失败'), { code: 'haow/io-error' })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(host.calls.save.length, 2)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'migrated-failed')
  assert.ok(snap.warnings.some(text => /迁移写入失败/.test(text)))
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
  assert.equal(host.data.styles.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
})

// ============================================================ local fallback

test('host unavailable: falls back to persistent localStorage with a clear notice, then reloads it', async () => {
  const storage = memoryStorage()
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.load = unavailableHost('connection lost')
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(snap.source, 'local')
  assert.equal(snap.temporary, false)
  assert.equal(snap.error, null)
  assert.equal(snap.readOnly, false)
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'local-fallback')
  assert.match(snap.notice.text, /宿主/)
  assert.match(snap.notice.text, /本地/)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)

  store.change('light', PATH.size, 19)
  let result = await store.save('light', '离线配置')
  assert.equal(result.ok, true)
  assert.equal(result.style.id, 'style')
  snap = store.snapshot()
  assert.equal(snap.dirty.light, false)
  assert.equal(snap.temporary, false)
  assert.equal(snap.notice.kind, 'success')
  assert.equal(snap.notice.code, 'saved-as')
  const record = JSON.parse(storage.getItem(FALLBACK_KEY))
  assert.equal(record.version, 2)
  assert.equal(record.settings.active.light, 'style')
  assert.equal(record.settings.active.dark, 'default')
  assert.equal(record.styles.length, 1)
  assert.equal(record.styles[0].mode, 'light')
  assert.equal(record.styles[0].name, '离线配置')
  assert.equal(record.styles[0].values['base.size'], 19)

  result = await store.pin(PATH.size)
  assert.equal(result.ok, true)
  assert.deepEqual(JSON.parse(storage.getItem(FALLBACK_KEY)).settings.pins, ['base.size'])
  result = await store.showSwitcher(false)
  assert.equal(result.ok, true)
  assert.equal(JSON.parse(storage.getItem(FALLBACK_KEY)).settings.showSwitcher, false)
  assert.equal(JSON.parse(storage.getItem(FALLBACK_KEY)).settings.active.light, 'style')
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  ctx.dispose()

  // A new page load with the host still missing restores the fallback data.
  const host2 = createHost({})
  host2.failures.load = unavailableHost('still offline')
  const ctx2 = makeCtx()
  const store2 = viewStore(ctx2, MEM_KEY, host2.bridge)
  const snap2 = await ready(store2)
  assert.equal(snap2.source, 'local')
  assert.equal(snap2.temporary, false)
  assert.equal(snap2.notice.code, 'local-fallback')
  assert.deepEqual(snap2.styles.light.map(style => style.id), ['default', 'style'])
  assert.equal(snap2.styles.light[1].name, '离线配置')
  assert.equal(store2.current('light').values['base.size'], 19)
  assert.deepEqual(snap2.settings.pins, ['base.size'])
  assert.equal(snap2.settings.showSwitcher, false)
  assert.equal(snap2.settings.active.light, 'style')
  ctx2.dispose()
})

test('host unavailable with local v1 data: migrates into the fallback store, not the host', async () => {
  const storage = memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) })
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.load = unavailableHost()
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(snap.source, 'local')
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'migrated')
  assert.deepEqual(snap.settings.active, { light: 'legacy-v1', dark: 'legacy-v1' })
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'legacy-v1'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default', 'legacy-v1'])
  assert.deepEqual(snap.styles.light[1], migrateV1(V1_RAW, 'light'))
  assert.deepEqual(snap.styles.dark[1], migrateV1(V1_RAW, 'dark'))
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  const record = JSON.parse(storage.getItem(FALLBACK_KEY))
  assert.deepEqual(record.settings.active, { light: 'legacy-v1', dark: 'legacy-v1' })
  assert.deepEqual(record.styles.map(style => style.mode + '/' + style.id).sort(), ['dark/legacy-v1', 'light/legacy-v1'])
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
})

test('local fallback: a failed fallback write degrades to memory-only with an explicit warning', async () => {
  const storage = memoryStorage()
  storage.failSet(new Error('quota exceeded'))
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.load = unavailableHost()
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(snap.source, 'local')
  assert.equal(snap.notice.code, 'local-fallback')
  assert.equal(snap.temporary, false) // nothing needed to be written yet

  store.change('light', PATH.size, 19)
  const result = await store.save('light', '内存配置')
  assert.equal(result.ok, true)
  assert.equal(result.temporary, true)
  snap = store.snapshot()
  assert.equal(snap.temporary, true)
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'saved-as-temporary')
  assert.match(snap.notice.text, /quota exceeded/)
  assert.equal(snap.dirty.light, false)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'style'])
  assert.equal(store.current('light').values['base.size'], 19)
  assert.equal(storage.getItem(FALLBACK_KEY), null)
  assert.equal(host.calls.save.length, 0)
  ctx.dispose()

  // The in-memory style was never persisted.
  const ctx2 = makeCtx()
  const store2 = viewStore(ctx2, MEM_KEY, host.bridge)
  const snap2 = await ready(store2)
  assert.deepEqual(snap2.styles.light.map(style => style.id), ['default'])
  ctx2.dispose()
})

test('local fallback: unreadable localStorage or a missing bridge falls back to memory-only with a notice', async () => {
  const storage = memoryStorage()
  storage.failGet(new Error('SecurityError'))
  storage.failSet(new Error('SecurityError'))
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.load = unavailableHost()
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(snap.source, 'local')
  assert.equal(snap.temporary, true)
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'memory-only')
  assert.equal(snap.ready, true)
  assert.equal(snap.readOnly, false)

  store.change('dark', PATH.size, 20)
  let result = await store.save('dark', '临时')
  assert.equal(result.ok, true)
  assert.equal(store.snapshot().temporary, true)
  assert.equal(store.snapshot().notice.code, 'saved-as-temporary')
  assert.deepEqual(store.snapshot().styles.dark.map(style => style.id), ['default', 'style'])
  assert.equal(store.snapshot().dirty.dark, false)
  assert.equal(host.calls.save.length, 0)

  // No localStorage at all: same graceful degradation.
  setLocalStorage(undefined)
  const host2 = createHost({})
  host2.failures.load = unavailableHost()
  const store2 = viewStore(makeCtx(), MEM_KEY, host2.bridge)
  snap = await ready(store2)
  assert.equal(snap.temporary, true)
  assert.equal(snap.notice.code, 'memory-only')
  assert.equal(snap.source, 'local')

  // A bridge without load() is treated as host-unavailable as well.
  setLocalStorage(memoryStorage())
  const ctx3 = makeCtx()
  const store3 = viewStore(ctx3, MEM_KEY, undefined)
  snap = await ready(store3)
  assert.equal(snap.source, 'local')
  assert.equal(snap.notice.code, 'local-fallback')
  let result3 = await store3.saveAs('light', '无桥回退')
  assert.equal(result3.ok, true)
  assert.equal(JSON.parse(globalThis.localStorage.getItem(FALLBACK_KEY)).styles[0].name, '无桥回退')
  ctx3.dispose()
})

test('damaged local fallback data is never overwritten: the store becomes read-only with an error', async () => {
  const corrupt = '{"version":2,"settings":'
  const storage = memoryStorage({ [FALLBACK_KEY]: corrupt })
  setLocalStorage(storage)
  const host = createHost({})
  host.failures.load = unavailableHost()
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(snap.ready, true)
  assert.equal(snap.readOnly, true)
  assert.equal(snap.source, 'local')
  assert.match(snap.error, /本地回退/)
  assert.match(snap.error, /暂停保存/)
  assert.equal(snap.notice, null) // the error banner is snap.error; no duplicate notice
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(snap.dirty.light, false)

  let result = store.change('light', PATH.size, 20)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'readonly')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'readonly')
  result = await store.saveAs('light', '新配置')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'readonly')
  result = await store.pin(PATH.size)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'readonly')
  result = await store.showPanel(true)
  assert.equal(result.ok, false)
  result = await store.showSwitcher(false)
  assert.equal(result.ok, false)
  result = await store.importStyle({ version: 2, id: 'x', name: 'X', mode: 'light', values: {} })
  assert.equal(result.ok, false)
  result = await store.remove('light', 'x')
  assert.equal(result.ok, false)
  result = await store.switchStyle('light', 'default')
  assert.equal(result.ok, false)
  assert.equal(storage.getItem(FALLBACK_KEY), corrupt)
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(host.calls.remove.length, 0)

  // Structurally invalid but parseable JSON is treated the same way.
  const invalidRecord = JSON.stringify({ version: 1, settings: defaultSettings(), styles: [] })
  setLocalStorage(memoryStorage({ [FALLBACK_KEY]: invalidRecord }))
  const host2 = createHost({})
  host2.failures.load = unavailableHost()
  const store2 = viewStore(makeCtx(), MEM_KEY, host2.bridge)
  const snap2 = await ready(store2)
  assert.equal(snap2.readOnly, true)
  assert.match(snap2.error, /本地回退/)
  assert.equal(snap2.notice, null)
  assert.equal(globalThis.localStorage.getItem(FALLBACK_KEY), invalidRecord)
})

// ======================================================== host recovery

test('deleted styles stay deleted: a real default-valued settings.json blocks re-importing v1 after restart, while 0/false overrides survived', async () => {
  const storage = memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) })
  setLocalStorage(storage)
  const host = createHost({})
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.deepEqual(snap.settings.active, { light: 'legacy-v1', dark: 'legacy-v1' })
  assert.equal(host.data.hasSettings, true, 'migration wrote settings.json')
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))

  // Add explicit falsy overrides (0 and false are real values) and save them.
  store.change('light', 'image.gap', 0)
  store.change('light', 'table.stripe', false)
  store.change('light', 'th.px', 0)
  assert.equal(store.current('light').values['image.gap'], 0)
  assert.equal(store.current('light').values['table.stripe'], false)
  assert.equal(store.current('light').values['th.px'], 0)
  let result = await store.save('light')
  assert.equal(result.ok, true)
  assert.equal(result.style.values['image.gap'], 0)
  assert.equal(result.style.values['table.stripe'], false)
  assert.equal(result.style.values['th.px'], 0)
  assert.equal(result.style.values['base.fullWidth'], false)
  const savedLight = host.data.styles.find(style => style.mode === 'light' && style.id === 'legacy-v1')
  assert.equal(savedLight.values['image.gap'], 0)
  assert.equal(savedLight.values['table.stripe'], false)
  assert.equal(savedLight.values['th.px'], 0)
  assert.equal(savedLight.values['base.fullWidth'], false)
  ctx.dispose()

  // Restart before deleting: the 0/false overrides come back intact.
  const reopened = createHost({ settings: host.data.settings, styles: host.data.styles, hasSettings: host.data.hasSettings })
  const ctx2 = makeCtx()
  const store2 = viewStore(ctx2, MEM_KEY, reopened.bridge)
  snap = await ready(store2)
  let loadedLight = snap.styles.light.find(style => style.id === 'legacy-v1')
  assert.equal(Object.hasOwn(loadedLight.values, 'image.gap'), true)
  assert.equal(loadedLight.values['image.gap'], 0)
  assert.equal(Object.hasOwn(loadedLight.values, 'table.stripe'), true)
  assert.equal(loadedLight.values['table.stripe'], false)
  assert.equal(Object.hasOwn(loadedLight.values, 'th.px'), true)
  assert.equal(loadedLight.values['th.px'], 0)
  assert.equal(loadedLight.values['base.fullWidth'], false)
  assert.equal(effectiveValue(loadedLight, 'th.px'), 0)
  assert.equal(reopened.calls.save.length, 0)
  assert.equal(reopened.calls.saveSettings.length, 0)
  assert.equal(snap.notice, null)

  // Delete both migrated styles. Each mode falls back to its original; the
  // settings file now contains only default values but still exists.
  result = await store2.remove('light', 'legacy-v1')
  assert.equal(result.ok, true)
  assert.equal(result.active, 'default')
  result = await store2.remove('dark', 'legacy-v1')
  assert.equal(result.ok, true)
  assert.equal(result.active, 'default')
  assert.deepEqual(reopened.data.styles, [])
  assert.deepEqual(reopened.data.settings.active, { light: 'default', dark: 'default' })
  assert.deepEqual(validateSettings(reopened.data.settings), validateSettings(defaultSettings()))
  assert.equal(reopened.data.hasSettings, true)
  assert.equal(reopened.calls.saveSettings.length, 2)
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW)) // v1 key still there
  ctx2.dispose()

  // Restart again. The old v1 key must NOT be migrated a second time.
  const afterRestart = createHost({ settings: reopened.data.settings, styles: reopened.data.styles, hasSettings: reopened.data.hasSettings })
  const ctx3 = makeCtx()
  const store3 = viewStore(ctx3, MEM_KEY, afterRestart.bridge)
  snap = await ready(store3)
  assert.equal(snap.error, null)
  assert.equal(snap.notice, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.settings.active, { light: 'default', dark: 'default' })
  assert.deepEqual(store3.current('light').values, {})
  assert.deepEqual(store3.current('dark').values, {})
  assert.equal(afterRestart.calls.save.length, 0)
  assert.equal(afterRestart.calls.saveSettings.length, 0)
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
  ctx3.dispose()
})

test('a real default-valued settings.json blocks a leftover local fallback and v1; loads without hasSettings keep the old behavior', async () => {
  const oldFallback = {
    version: 2,
    settings: validateSettings({ ...defaultSettings(), active: { light: 'old', dark: 'default' }, pins: ['base.size'] }),
    styles: [styleOf('light', 'old', '旧回退', { 'base.size': 19, 'base.a2ui': false, 'image.gap': 0 })],
  }
  const storage = memoryStorage({
    [FALLBACK_KEY]: JSON.stringify(oldFallback),
    [MEM_KEY]: JSON.stringify(V1_RAW),
  })
  setLocalStorage(storage)
  // A real settings.json with all-default values, and no personal styles.
  const host = createHost({ hasSettings: true })
  const ctx = makeCtx()
  const store = viewStore(ctx, MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(snap.source, 'host')
  assert.equal(snap.notice, null)
  assert.equal(snap.error, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.settings.active, { light: 'default', dark: 'default' })
  assert.deepEqual(snap.settings.pins, [])
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  // Neither the old fallback nor v1 is touched.
  assert.equal(storage.getItem(FALLBACK_KEY), JSON.stringify(oldFallback))
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW))
  ctx.dispose()

  // Older bridges omit hasSettings: the compatibility heuristic still adopts
  // (promotes) the leftover fallback when the host looks empty.
  const legacyHost = createHost({})
  const plainLoad = legacyHost.bridge.load
  legacyHost.bridge.load = async () => {
    const result = await plainLoad()
    delete result.hasSettings
    return result
  }
  const ctx2 = makeCtx()
  const store2 = viewStore(ctx2, MEM_KEY, legacyHost.bridge)
  snap = await ready(store2)
  assert.equal(snap.source, 'host')
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'promoted')
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'old'])
  assert.equal(snap.settings.active.light, 'old')
  assert.deepEqual(snap.settings.pins, ['base.size'])
  assert.equal(store2.current('light').values['image.gap'], 0)
  assert.equal(store2.current('light').values['base.a2ui'], false)
  assert.equal(legacyHost.calls.save.length, 1)
  assert.equal(legacyHost.calls.saveSettings.length, 1)
  assert.equal(storage.getItem(FALLBACK_KEY), null)
  assert.equal(storage.getItem(MEM_KEY), JSON.stringify(V1_RAW)) // v1 not migrated
  ctx2.dispose()
})

test('hasSettings true blocks v1 migration on a first load even with default settings and no styles', async () => {
  setLocalStorage(memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) }))
  const host = createHost({ hasSettings: true })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(snap.notice, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.settings.active, { light: 'default', dark: 'default' })
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(globalThis.localStorage.getItem(MEM_KEY), JSON.stringify(V1_RAW))

  // The same empty load with hasSettings false (or missing) still migrates.
  setLocalStorage(memoryStorage({ [MEM_KEY]: JSON.stringify(V1_RAW) }))
  const freshHost = createHost({ hasSettings: false })
  const freshStore = viewStore(makeCtx(), MEM_KEY, freshHost.bridge)
  const freshSnap = await ready(freshStore)
  assert.equal(freshSnap.notice.code, 'migrated')
  assert.deepEqual(freshSnap.styles.light.map(style => style.id), ['default', 'legacy-v1'])
  assert.equal(freshHost.calls.save.length, 2)
})

test('host recovery: a valid local fallback is promoted into an empty host and its local copy is cleared', async () => {
  const storage = memoryStorage()
  setLocalStorage(storage)
  const offline = createHost({})
  offline.failures.load = unavailableHost()
  const ctx1 = makeCtx()
  const store1 = viewStore(ctx1, MEM_KEY, offline.bridge)
  await ready(store1)
  store1.change('light', PATH.size, 20)
  let result = await store1.saveAs('light', '离线排版')
  assert.equal(result.ok, true)
  result = await store1.pin(PATH.pColor)
  assert.equal(result.ok, true)
  assert.ok(storage.getItem(FALLBACK_KEY))
  assert.equal(offline.calls.save.length, 0)
  ctx1.dispose()

  const host = createHost({})
  const store2 = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store2)
  assert.equal(snap.source, 'host')
  assert.equal(snap.temporary, false)
  assert.equal(snap.error, null)
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'promoted')
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'style'])
  assert.equal(snap.styles.light[1].name, '离线排版')
  assert.equal(store2.current('light').values['base.size'], 20)
  assert.equal(snap.settings.active.light, 'style')
  assert.deepEqual(snap.settings.pins, ['p.color'])
  assert.equal(host.calls.save.length, 1)
  assert.equal(host.calls.saveSettings.length, 1)
  assert.deepEqual(host.data.styles.map(style => style.mode + '/' + style.id), ['light/style'])
  assert.equal(host.data.settings.active.light, 'style')
  assert.deepEqual(host.data.settings.pins, ['p.color'])
  assert.equal(storage.getItem(FALLBACK_KEY), null)

  // The next load reads the host and shows no promotion notice.
  const again = createHost({ settings: host.data.settings, styles: host.data.styles })
  const store3 = viewStore(makeCtx(), MEM_KEY, again.bridge)
  const snap3 = await ready(store3)
  assert.equal(snap3.source, 'host')
  assert.equal(snap3.notice, null)
  assert.equal(store3.current('light').name, '离线排版')
})

test('host recovery: a failed promotion rolls back the partial host write and keeps the fallback for a retry', async () => {
  const storage = memoryStorage()
  setLocalStorage(storage)
  const offline = createHost({})
  offline.failures.load = unavailableHost()
  const ctx1 = makeCtx()
  const store1 = viewStore(ctx1, MEM_KEY, offline.bridge)
  await ready(store1)
  store1.change('light', PATH.size, 20)
  let result = await store1.saveAs('light', '离线排版')
  assert.equal(result.ok, true)
  ctx1.dispose()
  const savedFallback = storage.getItem(FALLBACK_KEY)
  assert.ok(savedFallback)

  const host = createHost({})
  host.failures.saveSettings = new Error('settings locked')
  const store2 = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store2)
  // The style write succeeded, then settings failed: the style is removed again.
  assert.equal(host.calls.save.length, 1)
  assert.equal(host.calls.saveSettings.length, 1)
  assert.equal(host.calls.remove.length, 1)
  assert.deepEqual(host.data.styles, [])
  assert.equal(host.data.settings.active.light, 'default')
  assert.equal(snap.source, 'local')
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'local-fallback')
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'style'])
  assert.equal(store2.current('light').name, '离线排版')
  assert.equal(storage.getItem(FALLBACK_KEY), savedFallback)
  assert.ok(snap.warnings.some(text => /settings locked/.test(text)))

  host.failures.saveSettings = null
  result = await store2.refresh()
  assert.equal(result.ok, true)
  snap = store2.snapshot()
  assert.equal(snap.source, 'host')
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'promoted')
  assert.deepEqual(host.data.styles.map(style => style.mode + '/' + style.id), ['light/style'])
  assert.equal(host.data.settings.active.light, 'style')
  assert.equal(storage.getItem(FALLBACK_KEY), null)
})

test('host recovery: a damaged local fallback is ignored with a warning, never overwritten, and the host stays writable', async () => {
  const corrupt = '{broken local record'
  const storage = memoryStorage({ [FALLBACK_KEY]: corrupt })
  setLocalStorage(storage)
  const host = createHost({})
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(snap.source, 'host')
  assert.equal(snap.readOnly, false)
  assert.equal(snap.error, null)
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'fallback-ignored')
  assert.ok(snap.warnings.some(text => /本地回退/.test(text)))
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(storage.getItem(FALLBACK_KEY), corrupt)
  assert.equal(host.calls.save.length, 0)

  const result = await store.saveAs('light', '宿主新配置')
  assert.equal(result.ok, true)
  assert.equal(host.data.styles.length, 1)
  assert.equal(host.calls.save.length, 1)
  assert.equal(storage.getItem(FALLBACK_KEY), corrupt) // untouched backup
})

test('host recovery: when the host already has v2 data it wins and the local fallback copy is left alone', async () => {
  const storage = memoryStorage()
  setLocalStorage(storage)
  const offline = createHost({})
  offline.failures.load = unavailableHost()
  const store1 = viewStore(makeCtx(), MEM_KEY, offline.bridge)
  await ready(store1)
  let result = await store1.saveAs('light', '离线排版')
  assert.equal(result.ok, true)
  const fallbackBefore = storage.getItem(FALLBACK_KEY)
  assert.ok(fallbackBefore)

  const host = createHost({ settings: { ...defaultSettings(), panel: true } })
  const store2 = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store2)
  assert.equal(snap.source, 'host')
  assert.equal(snap.notice, null)
  assert.equal(snap.settings.panel, true)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.equal(host.calls.save.length, 0)
  assert.equal(storage.getItem(FALLBACK_KEY), fallbackBefore)
  result = store2.dismissNotice()
  assert.equal(result, false)
})

// ============================================================== host failures

test('corrupt or unreadable host data makes the store read-only and blocks every write until reload succeeds', async () => {
  const host = createHost({})
  host.failures.load = Object.assign(new Error('settings.json 无法解析'), { code: 'haow/corrupt-settings' })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let snap = await ready(store)
  assert.equal(snap.readOnly, true)
  assert.equal(snap.error.includes('无法读取宿主配置'), true)
  assert.match(snap.error, /settings\.json 无法解析/)
  assert.match(snap.error, /暂停保存/)
  assert.equal(snap.notice, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.settings, validateSettings(defaultSettings()))
  assert.equal(host.calls.load, 1)

  assert.equal(store.change('light', PATH.size, 20).reason, 'readonly')
  assert.equal((await store.save('light')).reason, 'readonly')
  assert.equal((await store.save('light', 'Any')).reason, 'readonly')
  assert.equal((await store.saveAs('light', 'Any')).reason, 'readonly')
  assert.equal((await store.saveAs('light', 'Any', 'dark')).reason, 'readonly')
  assert.equal((await store.pin(PATH.size)).reason, 'readonly')
  assert.equal((await store.showPanel(true)).reason, 'readonly')
  assert.equal((await store.showSwitcher(false)).reason, 'readonly')
  assert.equal((await store.importStyle({ version: 2, id: 'x', name: 'X', mode: 'light', values: {} })).reason, 'readonly')
  assert.equal((await store.remove('light', 'warm')).reason, 'readonly')
  assert.equal((await store.switchStyle('light', 'warm')).reason, 'readonly')
  assert.equal(host.calls.save.length, 0)
  assert.equal(host.calls.saveSettings.length, 0)
  assert.equal(host.calls.remove.length, 0)
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'readonly')
  assert.equal(store.discard('light').discarded, false)
  assert.equal(store.dismissNotice(), true)
  assert.equal(store.snapshot().notice, null)
  assert.equal(store.snapshot().readOnly, true)

  // Fix the data and reload: the store becomes writable again.
  host.failures.load = null
  host.data.styles = [clone(warmLight)]
  host.data.settings = validateSettings({ ...defaultSettings(), active: { light: 'warm', dark: 'default' } })
  let result = await store.reload()
  assert.equal(result.ok, true)
  snap = store.snapshot()
  assert.equal(snap.readOnly, false)
  assert.equal(snap.error, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'warm'])
  assert.equal(store.current('light').id, 'warm')
  assert.equal(snap.notice.kind, 'info')
  assert.equal(snap.notice.code, 'reloaded')
  result = store.change('light', PATH.size, 21)
  assert.equal(result.ok, true)
  result = await store.save('light')
  assert.equal(result.ok, true)
  assert.equal(host.data.styles[0].values['base.size'], 21)
})

test('host failures: malformed load results are treated as corrupt and read-only', async () => {
  const host = createHost({})
  host.bridge.load = async () => ({
    settings: { version: 2, active: { light: 'default', dark: 'default' }, pins: 'not-an-array' },
    styles: [],
  })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  const snap = await ready(store)
  assert.equal(snap.readOnly, true)
  assert.match(snap.error, /无法读取宿主配置/)
  assert.match(snap.error, /暂停保存/)
  assert.equal(snap.notice, null)

  const host2 = createHost({})
  host2.bridge.load = async () => ({ settings: defaultSettings(), styles: 'nope' })
  const store2 = viewStore(makeCtx(), MEM_KEY, host2.bridge)
  const snap2 = await ready(store2)
  assert.equal(snap2.readOnly, true)
  assert.equal(snap2.notice, null)

  const host3 = createHost({})
  host3.bridge.load = async () => ({ settings: defaultSettings(), styles: [{ version: 2, id: 'Bad ID' }] })
  const store3 = viewStore(makeCtx(), MEM_KEY, host3.bridge)
  const snap3 = await ready(store3)
  assert.equal(snap3.readOnly, true)
  assert.equal(snap3.notice, null)
})

test('write failures: failed saves keep the draft and the previously committed style intact', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  store.change('light', PATH.size, 21.5)
  host.failures.save = Object.assign(new Error('EACCES: permission denied'), { code: 'haow/io-error' })
  let result = await store.save('light')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'write-failed')
  assert.match(store.snapshot().notice.text, /EACCES/)
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light').values['base.size'], 21.5)
  assert.equal(store.snapshot().styles.light[1].values['base.size'], 20)
  assert.equal(host.data.styles[0].values['base.size'], 20)
  assert.equal(host.calls.save.length, 1)

  // saveAs is also all-or-nothing in memory.
  const idsBefore = store.snapshot().styles.light.map(style => style.id)
  result = await store.saveAs('light', '失败副本')
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.deepEqual(store.snapshot().styles.light.map(style => style.id), idsBefore)
  assert.equal(store.snapshot().settings.active.light, 'warm')
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(host.calls.saveSettings.length, 0)

  host.failures.save = null
  result = await store.save('light')
  assert.equal(result.ok, true)
  assert.equal(host.data.styles[0].values['base.size'], 21.5)
  assert.equal(store.snapshot().dirty.light, false)
})

test('write failures: settings that cannot be persisted never silently become active', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight, coolLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)
  store.change('light', PATH.size, 22)
  host.failures.saveSettings = new Error('settings file locked')

  let result = await store.switchStyle('light', 'cool', { force: true })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'write-failed')
  assert.equal(store.snapshot().notice.kind, 'error')
  assert.equal(store.snapshot().notice.code, 'write-failed')
  assert.match(store.snapshot().notice.text, /settings file locked/)
  assert.equal(store.snapshot().settings.active.light, 'warm')
  assert.equal(store.current('light').id, 'warm')
  assert.equal(store.snapshot().dirty.light, true)
  assert.equal(store.current('light').values['base.size'], 22)
  assert.equal(host.data.settings.active.light, 'warm')

  host.failures.saveSettings = null
  result = await store.switchStyle('light', 'cool', { force: true })
  assert.equal(result.ok, true)
  assert.equal(store.snapshot().settings.active.light, 'cool')
  assert.equal(store.snapshot().dirty.light, false)
})

test('write failures: if a new style was written but selecting it fails, it stays listed without switching', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)
  store.change('light', PATH.size, 22)
  host.failures.saveSettings = new Error('cannot write settings')
  const result = await store.saveAs('light', '已写入但未选中')
  assert.equal(result.ok, true)
  assert.equal(result.selected, false)
  assert.ok(result.warning)
  assert.match(result.warning, /cannot write settings/)
  assert.equal(result.style.id, 'style')
  const snap = store.snapshot()
  assert.ok(snap.styles.light.some(style => style.id === 'style'))
  assert.equal(host.data.styles.some(style => style.id === 'style' && style.mode === 'light'), true)
  assert.equal(snap.settings.active.light, 'warm')
  assert.equal(store.current('light').values['base.size'], 22) // still the original warm draft
  assert.equal(snap.dirty.light, true)
  assert.equal(snap.notice.kind, 'warn')
  assert.equal(snap.notice.code, 'saved-as-settings-failed')
})

// =================================================================== reload

test('reload: unsaved drafts are protected unless forced; corrupt reload turns read-only and a later reload recovers', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  await ready(store)

  host.data.styles = [styleOf('light', 'warm', '暖纸', { ...WARM_VALUES, 'base.size': 16 })]
  store.change('light', PATH.size, 21.5)
  const dirtySnap = store.snapshot()
  let result = await store.reload()
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'dirty')
  assert.equal(store.snapshot(), dirtySnap) // nothing discarded and nothing reloaded
  assert.equal(store.current('light').values['base.size'], 21.5)
  assert.equal(store.snapshot().dirty.light, true)

  result = await store.reload({ force: true })
  assert.equal(result.ok, true)
  assert.equal(store.snapshot().dirty.light, false)
  assert.equal(store.current('light').values['base.size'], 16)
  assert.equal(store.snapshot().notice.kind, 'info')
  assert.equal(store.snapshot().notice.code, 'reloaded')

  // A reload that meets unreadable data becomes read-only; a later retry recovers.
  host.failures.load = Object.assign(new Error('磁盘暂时不可读'), { code: 'haow/io-error' })
  result = await store.reload()
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'load-failed')
  assert.equal(store.snapshot().readOnly, true)
  assert.equal(store.snapshot().notice, null)
  assert.match(store.snapshot().error, /磁盘暂时不可读/)
  assert.match(store.snapshot().error, /暂停保存/)
  assert.equal(store.change('light', PATH.size, 20).reason, 'readonly')

  host.failures.load = null
  result = await store.reload()
  assert.equal(result.ok, true)
  assert.equal(store.snapshot().readOnly, false)
  assert.equal(store.snapshot().error, null)
  assert.equal(store.current('light').values['base.size'], 16)
})

// ============================================================= cross-window

test('cross-window notifications refresh an idle store but never clobber an unsaved draft', async () => {
  const host = createHost({ settings: { ...defaultSettings(), active: { light: 'warm', dark: 'default' } }, styles: [warmLight] })
  const ctxA = makeCtx()
  const ctxB = makeCtx()
  const storeA = viewStore(ctxA, MEM_KEY, host.bridge)
  const storeB = viewStore(ctxB, MEM_KEY, host.bridge)
  await storeA.flush()
  await storeB.flush()
  assert.equal(storeA.snapshot().ready, true)
  assert.equal(storeB.snapshot().ready, true)
  assert.equal(host.listeners.size, 2)
  // No localStorage is installed here: host mode never touches it.
  assert.equal(storeA.snapshot().source, 'host')

  storeA.change('light', PATH.size, 22)
  const savedByA = await storeA.saveAs('light', '新排版')
  assert.equal(savedByA.ok, true)
  assert.equal(host.data.settings.active.light, savedByA.style.id)
  // Deliver the BroadcastChannel-like notification only to window B.
  host.notifyOthers(1)
  await storeB.flush()
  let snapB = storeB.snapshot()
  assert.ok(snapB.styles.light.some(style => style.id === savedByA.style.id))
  assert.equal(snapB.settings.active.light, savedByA.style.id)
  assert.equal(storeB.current('light').id, savedByA.style.id)
  assert.equal(snapB.notice.kind, 'info')
  assert.equal(snapB.notice.code, 'synced')

  // B has an unsaved draft: an external change must not replace it.
  storeB.change('light', PATH.size, 23)
  const draftB = storeB.current('light')
  const draftSnap = storeB.snapshot()
  storeA.change('light', PATH.h1Size, 2.2)
  const savedByA2 = await storeA.saveAs('light', '第三份')
  assert.equal(savedByA2.ok, true)
  host.notifyOthers(1)
  await storeB.flush()
  snapB = storeB.snapshot()
  assert.equal(snapB.dirty.light, true)
  assert.equal(storeB.current('light'), draftB)
  assert.equal(snapB.styles.light.some(style => style.name === '第三份'), false)
  assert.deepEqual(snapB.styles.light.map(style => style.id), draftSnap.styles.light.map(style => style.id))
  assert.equal(snapB.notice.kind, 'warn')
  assert.equal(snapB.notice.code, 'external-pending')

  // After discarding, an explicit refresh picks up the external style.
  storeB.discard('light')
  const refreshed = await storeB.refresh()
  assert.equal(refreshed.ok, true)
  snapB = storeB.snapshot()
  assert.equal(snapB.styles.light.some(style => style.name === '第三份'), true)
  assert.equal(snapB.notice.kind, 'info')
  assert.equal(snapB.notice.code, 'synced')
  assert.equal(snapB.dirty.light, false)

  // Disposing a view unsubscribes it and stops notifications.
  const beforeDispose = storeA.snapshot()
  ctxA.dispose()
  assert.equal(host.listeners.size, 1)
  host.notifyOthers(0)
  await storeA.flush()
  assert.equal(storeA.snapshot(), beforeDispose)
  assert.equal(storeB.snapshot().ready, true)
  ctxB.dispose()
  assert.equal(host.listeners.size, 0)
})

test('subscribers observe every change with fresh snapshots; unsubscribing stops delivery', async () => {
  const host = createHost({})
  const store = viewStore(makeCtx(), MEM_KEY, host.bridge)
  let first = 0
  let second = 0
  const offFirst = store.subscribe(() => { first += 1 })
  const offSecond = store.subscribe(() => { second += 1 })
  await ready(store)
  assert.equal(first, 1)
  assert.equal(second, 1)
  const snapA = store.snapshot()
  store.change('light', PATH.size, 20)
  assert.equal(first, 2)
  assert.equal(second, 2)
  const snapB = store.snapshot()
  assert.notEqual(snapA, snapB)
  assert.equal(snapA.revision < snapB.revision, true)
  offFirst()
  store.change('light', PATH.size, 21)
  assert.equal(first, 2)
  assert.equal(second, 3)
  offSecond()
  store.change('light', PATH.size, 22)
  assert.equal(second, 3)
  assert.equal(store.snapshot().revision > snapB.revision, true)
  offFirst() // idempotent
})
