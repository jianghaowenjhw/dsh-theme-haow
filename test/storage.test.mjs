// Storage/bridge tests use only project-local temporary directories under
// test/.tmp-storage-*; they never read or write the real DSH profile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createStorage, createHaowRpcHandler, registerHaowStorage, HaowStorageError } from '../src/storage.js'
import { createBridge, HAOW_RPC } from '../src/bridge.js'
import { viewStore } from '../src/preferences.js'
import { defaultSettings, validateStyle, validateSettings } from '../src/schema.js'
import { apply } from '../index.js'

const testDir = fileURLToPath(new URL('.', import.meta.url))

async function tempProfile(t) {
  const base = await mkdtemp(join(testDir, '.tmp-storage-'))
  t.after(async () => { await rm(base, { recursive: true, force: true }) })
  const profileDir = join(base, 'profile')
  await mkdir(profileDir, { recursive: true })
  return { base, profileDir, root: join(profileDir, 'haow') }
}

function makeStyle(id = 'calm', mode = 'light', values = {}, name = '静读 ' + id) {
  return validateStyle({ version: 2, id, name, mode, values })
}

function makeSettings(overrides = {}) {
  return validateSettings({ ...defaultSettings(), ...overrides })
}

async function expectCode(promise, code) {
  let caught
  try { await promise } catch (error) { caught = error }
  assert.ok(caught, 'expected rejection with code ' + code)
  assert.equal(caught.code, code, 'unexpected error: ' + (caught && caught.message))
  return caught
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

test('fresh load returns defaults without creating any directory or file', async (t) => {
  const { root } = await tempProfile(t)
  assert.equal(existsSync(root), false)
  const storage = createStorage(root)
  const result = await storage.load()
  assert.deepEqual(result, { settings: defaultSettings(), styles: [], warnings: [], hasSettings: false })
  assert.equal(existsSync(root), false)
  assert.equal(existsSync(join(root, 'settings.json')), false)

  const again = await storage.load()
  assert.notEqual(again.settings, result.settings)

  assert.throws(() => createStorage('relative/haow'), TypeError)
  assert.throws(() => createStorage(''), TypeError)
  assert.throws(() => createStorage(42), TypeError)
})

test('save and load round-trip user styles per mode; built-in default is reserved and never stored', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)

  const lightInput = { version: 2, id: 'calm', name: '静读', mode: 'light', values: { 'base.size': 999, 'p.color': 'red', 'base.lineHeight': 1.9 } }
  const savedLight = await storage.save(lightInput)
  assert.deepEqual(savedLight, validateStyle(lightInput))
  assert.equal(savedLight.values['base.size'], 26, 'schema clamps the value')
  assert.equal(savedLight.values['p.color'], undefined, 'schema drops invalid values')
  assert.equal(savedLight.values['base.lineHeight'], 1.9)

  const lightPath = join(root, 'styles', 'calm.light.json')
  assert.ok(existsSync(lightPath))
  assert.deepEqual(await readJson(lightPath), savedLight)
  assert.equal(existsSync(join(root, 'settings.json')), false, 'saving a style does not create settings.json')
  assert.equal(existsSync(join(root, 'styles', 'default.light.json')), false)
  assert.deepEqual(await readdir(join(root, 'styles')), ['calm.light.json'])

  const dark = makeStyle('night', 'dark', { 'base.size': 17, 'quote.color': '#abcdef' })
  await storage.save(dark)

  const loaded = await storage.load()
  assert.deepEqual(loaded.settings, defaultSettings())
  assert.deepEqual(loaded.warnings, [])
  assert.equal(loaded.hasSettings, false, 'saving only styles never creates settings.json')
  assert.equal(loaded.styles.length, 2)
  assert.deepEqual(loaded.styles.find(item => item.mode === 'dark'), dark)
  assert.deepEqual(loaded.styles.find(item => item.id === 'calm' && item.mode === 'light'), savedLight)

  // First-time save of a style creates its file; no `default` file can ever be written.
  const rawDefault = { version: 2, id: 'default', name: '青笺', mode: 'light', values: { 'base.size': 19 } }
  await expectCode(storage.save(rawDefault), 'haow/reserved-id')
  assert.equal(existsSync(join(root, 'styles', 'default.light.json')), false)

  // Invalid style structure is rejected before any write (typed error).
  const invalid = await expectCode(storage.save({ version: 1, id: 'old', name: 'old', mode: 'light', values: {} }), 'haow/invalid-style')
  assert.ok(invalid instanceof HaowStorageError)
  await expectCode(storage.save({ version: 2, id: 'Bad ID', name: 'bad', mode: 'light', values: {} }), 'haow/invalid-style')
  await expectCode(storage.save(null), 'haow/invalid-style')
  assert.deepEqual((await readdir(join(root, 'styles'))).sort(), ['calm.light.json', 'night.dark.json'])

  // Overwriting a valid user style is allowed and atomic; no temp files remain.
  const updated = await storage.save(makeStyle('calm', 'light', { 'base.size': 21 }))
  assert.equal(updated.values['base.size'], 21)
  assert.deepEqual(await readJson(lightPath), updated)
  assert.deepEqual((await readdir(join(root, 'styles'))).sort(), ['calm.light.json', 'night.dark.json'])
  const loadedAgain = await storage.load()
  assert.equal(loadedAgain.styles.find(item => item.id === 'calm' && item.mode === 'light').values['base.size'], 21)
})

test('settings round-trip, validation and corrupt settings are never overwritten', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)
  const calm = await storage.save(makeStyle('calm', 'light', { 'base.size': 19 }))

  const rawSettings = { version: 2, active: { light: 'calm', dark: 'default' }, pins: ['base.size', 'not.a.path', 'base.size'], panel: true, showSwitcher: false }
  const saved = await storage.saveSettings(rawSettings)
  assert.deepEqual(saved, validateSettings(rawSettings))
  assert.deepEqual(saved.pins, ['base.size'])
  assert.deepEqual(await readJson(join(root, 'settings.json')), saved)

  const loaded = await storage.load()
  assert.deepEqual(loaded.settings, saved)
  assert.deepEqual(loaded.warnings, [])
  assert.equal(loaded.hasSettings, true)
  assert.deepEqual(loaded.styles, [calm])
  assert.deepEqual(await readdir(root).then(names => names.sort()), ['settings.json', 'styles'])

  // Invalid settings are rejected and leave the existing file untouched.
  const before = await readFile(join(root, 'settings.json'), 'utf8')
  await expectCode(storage.saveSettings({ version: 1 }), 'haow/invalid-settings')
  await expectCode(storage.saveSettings({ ...saved, pins: 'base.size' }), 'haow/invalid-settings')
  assert.equal(await readFile(join(root, 'settings.json'), 'utf8'), before)

  // Corrupt settings: load fails with a typed error and saveSettings refuses to clobber.
  const brokenText = '{"version": 2, "active": '
  await writeFile(join(root, 'settings.json'), brokenText, 'utf8')
  const loadError = await expectCode(storage.load(), 'haow/corrupt-settings')
  assert.match(loadError.message, /settings\.json/)
  const saveError = await expectCode(storage.saveSettings(makeSettings()), 'haow/corrupt-settings')
  assert.match(saveError.message, /拒绝覆盖/)
  assert.equal(await readFile(join(root, 'settings.json'), 'utf8'), brokenText)

  // Structurally invalid JSON is also corrupt, not a silent reset.
  await writeFile(join(root, 'settings.json'), JSON.stringify({ version: 2, active: { light: 7, dark: 'default' } }), 'utf8')
  await expectCode(storage.load(), 'haow/corrupt-settings')

  // Oversized settings file is corrupt too and is left untouched.
  const big = '{"version":2}' + ' '.repeat(70 * 1024)
  await writeFile(join(root, 'settings.json'), big, 'utf8')
  await expectCode(storage.load(), 'haow/corrupt-settings')
  await expectCode(storage.saveSettings(makeSettings()), 'haow/corrupt-settings')
  assert.equal((await readFile(join(root, 'settings.json'), 'utf8')).length, big.length)

  // A style save still works because it targets a different, healthy file.
  const other = await storage.save(makeStyle('other', 'dark', { 'base.size': 16 }))
  assert.deepEqual(await readJson(join(root, 'styles', 'other.dark.json')), other)

  // Remove the broken file explicitly; the next settings save succeeds.
  await rm(join(root, 'settings.json'))
  const recovered = await storage.saveSettings(makeSettings({ panel: true }))
  assert.equal(recovered.panel, true)
  assert.deepEqual((await storage.load()).settings, recovered)
})

test('hasSettings marks a real settings.json even at default values; 0/false overrides survive deletion and restart', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)

  // Explicit falsy overrides are real values, not missing keys.
  const lightFalsy = await storage.save(makeStyle('falsy-light', 'light', {
    'image.gap': 0, 'base.a2ui': false, 'th.px': 0, 'table.stripe': false, 'h1.weight': '400',
  }))
  const darkFalsy = await storage.save(makeStyle('falsy-dark', 'dark', {
    'image.gap': 0, 'base.fullWidth': false, 'th.lineHeight': 1.1,
  }))
  assert.equal(lightFalsy.values['image.gap'], 0)
  assert.equal(lightFalsy.values['base.a2ui'], false)
  assert.equal(lightFalsy.values['th.px'], 0)
  assert.equal(lightFalsy.values['table.stripe'], false)
  assert.equal(lightFalsy.values['h1.weight'], '400')
  assert.equal(darkFalsy.values['image.gap'], 0)
  assert.equal(darkFalsy.values['base.fullWidth'], false)
  assert.equal(darkFalsy.values['th.lineHeight'], 1.1)

  // Styles alone do not create settings.json.
  let loaded = await storage.load()
  assert.equal(loaded.hasSettings, false)
  assert.deepEqual(loaded.settings, defaultSettings())
  assert.deepEqual(loaded.styles, [darkFalsy, lightFalsy])
  assert.equal(existsSync(join(root, 'settings.json')), false)
  const reloadedLight = loaded.styles.find(style => style.id === 'falsy-light')
  assert.equal(Object.hasOwn(reloadedLight.values, 'image.gap'), true)
  assert.equal(reloadedLight.values['image.gap'], 0)
  assert.equal(Object.hasOwn(reloadedLight.values, 'th.px'), true)
  assert.equal(reloadedLight.values['th.px'], 0)
  assert.equal(reloadedLight.values['base.a2ui'], false)

  // Writing settings whose values all equal the defaults still creates a real
  // settings.json, and hasSettings must say so.
  await storage.saveSettings(defaultSettings())
  assert.equal(existsSync(join(root, 'settings.json')), true)
  loaded = await storage.load()
  assert.equal(loaded.hasSettings, true)
  assert.deepEqual(loaded.settings, defaultSettings())
  assert.deepEqual(loaded.styles, [darkFalsy, lightFalsy])

  // False settings values round-trip and still count as existing settings.
  await storage.saveSettings(makeSettings({ showSwitcher: false, panel: false }))
  loaded = await storage.load()
  assert.equal(loaded.hasSettings, true)
  assert.equal(loaded.settings.showSwitcher, false)
  assert.equal(loaded.settings.panel, false)
  assert.equal(loaded.settings.active.light, 'default')

  // Deleting every personal style and resetting settings leaves only the
  // defaults, but settings.json remains and a second instance sees hasSettings.
  await storage.remove('light', 'falsy-light')
  await storage.remove('dark', 'falsy-dark')
  await storage.saveSettings(defaultSettings())
  const restarted = createStorage(root)
  const afterDelete = await restarted.load()
  assert.deepEqual(afterDelete, { settings: defaultSettings(), styles: [], warnings: [], hasSettings: true })
  assert.equal(existsSync(join(root, 'settings.json')), true)
  assert.deepEqual(await readJson(join(root, 'settings.json')), defaultSettings())

  // Removing the file really does go back to "never saved".
  await rm(join(root, 'settings.json'))
  const noFile = await storage.load()
  assert.equal(noFile.hasSettings, false)
  assert.deepEqual(noFile.settings, defaultSettings())
  assert.deepEqual(noFile.warnings, [])
  assert.deepEqual(noFile.styles, [])
})

test('corrupt or foreign style files are skipped with warnings, never overwritten, while healthy files load', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)
  const dir = join(root, 'styles')
  await mkdir(dir, { recursive: true })

  const good = makeStyle('good', 'light', { 'base.size': 20 })
  await writeFile(join(dir, 'good.light.json'), JSON.stringify(good, null, 2), 'utf8')
  await writeFile(join(dir, 'broken.light.json'), '{not json', 'utf8')
  const mismatch = makeStyle('other', 'dark', { 'base.size': 18 })
  await writeFile(join(dir, 'mismatch.dark.json'), JSON.stringify(mismatch), 'utf8')
  const wrongMode = makeStyle('wrongmode', 'dark', { 'base.size': 18 })
  await writeFile(join(dir, 'wrongmode.light.json'), JSON.stringify(wrongMode), 'utf8')
  const oldVersion = { version: 1, id: 'oldstyle', name: 'old', mode: 'light', values: {} }
  await writeFile(join(dir, 'oldstyle.light.json'), JSON.stringify(oldVersion), 'utf8')
  const reserved = { version: 2, id: 'default', name: '冒充原版', mode: 'light', values: {} }
  await writeFile(join(dir, 'default.light.json'), JSON.stringify(reserved), 'utf8')
  await writeFile(join(dir, 'notes.txt'), 'ignore me', 'utf8')
  await writeFile(join(dir, '.haow-tmp-123.json'), '{stale temp', 'utf8')

  const loaded = await storage.load()
  assert.deepEqual(loaded.styles, [good])
  assert.equal(loaded.warnings.length, 5)
  for (const name of ['broken.light.json', 'mismatch.dark.json', 'wrongmode.light.json', 'oldstyle.light.json', 'default.light.json']) {
    assert.ok(loaded.warnings.some(line => line.includes(name)), 'warning mentions ' + name + ': ' + loaded.warnings.join(' | '))
  }
  assert.ok(!loaded.warnings.some(line => line.includes('notes.txt') || line.includes('.haow-tmp-123.json')))

  // A corrupt target is refused, byte-for-byte, until it is explicitly removed.
  const brokenBefore = await readFile(join(dir, 'broken.light.json'), 'utf8')
  await expectCode(storage.save(makeStyle('broken', 'light', { 'base.size': 18 })), 'haow/corrupt-style')
  assert.equal(await readFile(join(dir, 'broken.light.json'), 'utf8'), brokenBefore)
  await expectCode(storage.save(makeStyle('mismatch', 'dark', { 'base.size': 18 })), 'haow/corrupt-style')
  await expectCode(storage.save(makeStyle('wrongmode', 'light', { 'base.size': 18 })), 'haow/corrupt-style')
  await expectCode(storage.save(makeStyle('oldstyle', 'light', { 'base.size': 18 })), 'haow/corrupt-style')
  assert.equal(existsSync(join(dir, 'broken.light.json')), true)
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith('.json') && !name.startsWith('.')).sort(),
    ['broken.light.json', 'default.light.json', 'good.light.json', 'mismatch.dark.json', 'oldstyle.light.json', 'wrongmode.light.json'])

  // Explicit removal of a corrupt file is allowed; the user style can then be saved normally.
  await storage.remove('light', 'broken')
  assert.equal(existsSync(join(dir, 'broken.light.json')), false)
  const written = await storage.save(makeStyle('broken', 'light', { 'base.size': 18 }))
  assert.deepEqual(await readJson(join(dir, 'broken.light.json')), written)

  // A healthy style file is not affected by its corrupt neighbours.
  assert.deepEqual(await readJson(join(dir, 'good.light.json')), good)
})

test('dangling active style references are reported as warnings without rewriting settings.json', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)
  await storage.save(makeStyle('good', 'dark', { 'base.size': 18 }))
  await storage.saveSettings(makeSettings({ active: { light: 'ghost', dark: 'good' } }))
  const settingsPath = join(root, 'settings.json')
  const before = await readFile(settingsPath, 'utf8')

  const loaded = await storage.load()
  // The store reports the dangling reference and leaves the validated settings
  // untouched; state reconciles its in-memory active selection so existing v2
  // data is still recognised as v2 data (v1 migration only applies without v2 data).
  assert.deepEqual(loaded.settings.active, { light: 'ghost', dark: 'good' })
  assert.ok(loaded.warnings.some(line => line.includes('ghost') && line.includes('回退')))
  assert.equal(await readFile(settingsPath, 'utf8'), before, 'load never rewrites settings.json')

  // A corrupt file referenced as active is reported too, with the file warning.
  await writeFile(join(root, 'styles', 'sick.light.json'), '{oops', 'utf8')
  await storage.saveSettings(makeSettings({ active: { light: 'sick', dark: 'good' } }))
  const again = await storage.load()
  assert.deepEqual(again.settings.active, { light: 'sick', dark: 'good' })
  assert.equal(again.settings.active.dark, 'good')
  assert.ok(again.warnings.some(line => line.includes('sick.light.json')))
  assert.ok(again.warnings.some(line => line.includes('sick') && line.includes('回退')))
})

test('remove is idempotent for user styles, protects default, and rejects traversal or invalid targets', async (t) => {
  const { root, profileDir } = await tempProfile(t)
  const storage = createStorage(root)

  // Removing from a missing root is a successful no-op and creates nothing.
  await storage.remove('light', 'absent')
  assert.equal(existsSync(root), false)

  await storage.save(makeStyle('calm', 'light', { 'base.size': 20 }))
  await storage.save(makeStyle('calm', 'dark', { 'base.size': 20 }))
  await storage.save(makeStyle('keep', 'light', { 'base.size': 20 }))

  await storage.remove('light', 'calm')
  assert.equal(existsSync(join(root, 'styles', 'calm.light.json')), false)
  assert.equal(existsSync(join(root, 'styles', 'calm.dark.json')), true, 'the other mode is isolated')
  await storage.remove('light', 'calm')
  assert.equal((await storage.load()).styles.length, 2)

  await expectCode(storage.remove('light', 'default'), 'haow/reserved-id')
  await expectCode(storage.remove('dark', 'default'), 'haow/reserved-id')
  for (const [mode, id] of [['Light', 'calm'], ['light', '../escape'], ['light', 'a/b'], ['light', 'a\\b'], ['light', 'Bad'], ['light', ''], ['light', 'a'.repeat(65)], [null, 'calm'], ['light', 7]]) {
    await expectCode(storage.remove(mode, id), 'haow/invalid-target')
  }

  // A malicious style id cannot escape the styles directory.
  await expectCode(storage.save({ version: 2, id: '../escape', name: 'x', mode: 'light', values: {} }), 'haow/invalid-style')
  const outside = join(profileDir, 'escape.light.json')
  await writeFile(outside, 'untouched', 'utf8')
  await storage.remove('light', 'escape')
  assert.equal(await readFile(outside, 'utf8'), 'untouched', 'remove never leaves the styles directory')
  assert.deepEqual((await storage.load()).styles.map(item => item.id + '.' + item.mode).sort(), ['calm.dark', 'keep.light'])
})

test('writes are serialized and leave no temp files behind', async (t) => {
  const { root } = await tempProfile(t)
  const storage = createStorage(root)
  const ids = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8']
  const pending = ids.map((id, index) => storage.save(makeStyle(id, index % 2 === 0 ? 'light' : 'dark', { 'base.size': 16 + index * 0.5 })))
  const first = storage.save(makeStyle('calm', 'light', { 'base.size': 19 }))
  const second = storage.save(makeStyle('calm', 'light', { 'base.size': 22 }))
  await Promise.all([...pending, first, second])
  assert.equal((await storage.load()).styles.length, ids.length + 1)
  const final = (await storage.load()).styles.find(item => item.id === 'calm')
  assert.equal(final.values['base.size'], 22, 'later queued write wins')

  const settingsA = storage.saveSettings(makeSettings({ panel: true }))
  const settingsB = storage.saveSettings(makeSettings({ panel: false }))
  await Promise.all([settingsA, settingsB])
  assert.equal((await storage.load()).settings.panel, false)

  const rootNames = (await readdir(root)).sort()
  assert.deepEqual(rootNames, ['settings.json', 'styles'])
  const styleNames = await readdir(join(root, 'styles'))
  assert.equal(styleNames.length, ids.length + 1)
  assert.ok(styleNames.every(name => name.endsWith('.json') && !name.startsWith('.')))
  for (const name of styleNames) {
    const text = await readFile(join(root, 'styles', name), 'utf8')
    assert.doesNotThrow(() => JSON.parse(text))
  }
})

test('unsafe links and non-regular paths are refused for reads, writes and deletes', async (t) => {
  const { base, root } = await tempProfile(t)

  // A. The data directory itself is a junction -> everything is refused.
  const outside = join(base, 'outside')
  await mkdir(join(outside, 'styles'), { recursive: true })
  const outsideStyle = makeStyle('leak', 'light', { 'base.size': 18 })
  await writeFile(join(outside, 'styles', 'leak.light.json'), JSON.stringify(outsideStyle), 'utf8')
  await writeFile(join(outside, 'settings.json'), JSON.stringify(makeSettings({ panel: true })), 'utf8')
  const linkedRoot = join(base, 'linked-haow')
  await symlink(outside, linkedRoot, process.platform === 'win32' ? 'junction' : 'dir')
  const linkedStorage = createStorage(linkedRoot)
  await expectCode(linkedStorage.load(), 'haow/unsafe-path')
  await expectCode(linkedStorage.save(makeStyle('newone', 'light', { 'base.size': 18 })), 'haow/unsafe-path')
  await expectCode(linkedStorage.saveSettings(makeSettings()), 'haow/unsafe-path')
  await expectCode(linkedStorage.remove('light', 'leak'), 'haow/unsafe-path')
  assert.equal(existsSync(join(outside, 'styles', 'newone.light.json')), false)
  assert.deepEqual(JSON.parse(await readFile(join(outside, 'settings.json'), 'utf8')), makeSettings({ panel: true }))
  assert.equal(existsSync(join(outside, 'styles', 'leak.light.json')), true)

  // B. A real data directory whose styles directory is a junction to outside.
  const realRoot = join(base, 'real-haow')
  await mkdir(realRoot, { recursive: true })
  const outsideStyles = join(base, 'outside-styles')
  await mkdir(outsideStyles, { recursive: true })
  await writeFile(join(outsideStyles, 'leak.light.json'), JSON.stringify(outsideStyle), 'utf8')
  await symlink(outsideStyles, join(realRoot, 'styles'), process.platform === 'win32' ? 'junction' : 'dir')
  const bStore = createStorage(realRoot)
  const bLoaded = await bStore.load()
  assert.deepEqual(bLoaded.styles, [], 'files behind a linked styles directory are not read')
  assert.ok(bLoaded.warnings.some(line => line.includes('styles') && line.includes('跳过')))
  await expectCode(bStore.save(makeStyle('newone', 'light', { 'base.size': 18 })), 'haow/unsafe-path')
  await expectCode(bStore.remove('light', 'leak'), 'haow/unsafe-path')
  assert.equal(existsSync(join(outsideStyles, 'newone.light.json')), false)
  assert.equal(existsSync(join(outsideStyles, 'leak.light.json')), true)

  // C. settings.json is a directory or a link -> refused, never followed or replaced.
  const cRoot = join(base, 'settings-dir-haow')
  await mkdir(join(cRoot, 'settings.json'), { recursive: true })
  const cStore = createStorage(cRoot)
  await expectCode(cStore.load(), 'haow/unsafe-path')
  await expectCode(cStore.saveSettings(makeSettings()), 'haow/unsafe-path')
  assert.equal(existsSync(join(cRoot, 'settings.json')), true)

  const dRoot = join(base, 'settings-link-haow')
  await mkdir(dRoot, { recursive: true })
  const targetSettings = join(base, 'outside-settings.json')
  const targetText = JSON.stringify(makeSettings({ panel: true }))
  await writeFile(targetSettings, targetText, 'utf8')
  let fileLinkMade = false
  try {
    await symlink(targetSettings, join(dRoot, 'settings.json'), 'file')
    fileLinkMade = true
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP', 'EINVAL', 'UNKNOWN'].includes(error && error.code)) throw error
    t.diagnostic('file symlinks are not permitted here; settings link case skipped (' + (error && error.code) + ')')
  }
  if (fileLinkMade) {
    const dStore = createStorage(dRoot)
    await expectCode(dStore.load(), 'haow/unsafe-path')
    await expectCode(dStore.saveSettings(makeSettings()), 'haow/unsafe-path')
    assert.equal(await readFile(targetSettings, 'utf8'), targetText)
  }

  // D. A style target that is a directory (or any non-regular entry) is refused.
  const eRoot = join(base, 'target-dir-haow')
  await mkdir(join(eRoot, 'styles', 'blocked.light.json'), { recursive: true })
  const eStore = createStorage(eRoot)
  await expectCode(eStore.save(makeStyle('blocked', 'light', { 'base.size': 18 })), 'haow/unsafe-path')
  await expectCode(eStore.remove('light', 'blocked'), 'haow/unsafe-path')
  assert.equal(existsSync(join(eRoot, 'styles', 'blocked.light.json')), true)

  // E. Data root exists as a regular file rather than a directory.
  const fRoot = join(base, 'root-file')
  await writeFile(fRoot, 'not a directory', 'utf8')
  const fStore = createStorage(fRoot)
  await expectCode(fStore.load(), 'haow/unsafe-path')
  await expectCode(fStore.save(makeStyle('x', 'light', { 'base.size': 18 })), 'haow/unsafe-path')
  assert.equal(await readFile(fRoot, 'utf8'), 'not a directory')
})

test('RPC handler: owner-only, channel wiring, payload whitelist and typed failures', async (t) => {
  const { profileDir, root } = await tempProfile(t)
  assert.equal(existsSync(root), false)

  let injected = null
  let channel = null
  let handler = null
  const owner = { principal: { kind: 'owner' } }
  const guest = { principal: { kind: 'guest' } }
  const api = { principal: { kind: 'api' } }
  const fakeCtx = {
    get(name) { return name === 'pluginPackages' ? { resolution: { profileDir } } : undefined },
    inject(deps, callback) {
      injected = deps
      callback({ connection: { rpc: { handle(name, fn) { channel = name; handler = fn; return async () => {} } } } })
    },
  }

  // Importing the host entry and applying it must not create the data directory yet.
  apply(fakeCtx)
  assert.deepEqual(injected, ['connection', 'webServer'])
  assert.equal(typeof handler, 'function')
  assert.equal(channel, '/haow')
  assert.equal(channel, HAOW_RPC.channel)
  assert.equal(existsSync(root), false, 'plugin activation creates nothing')

  // Non-owner peers (and a missing peer) are refused for every method, including reads.
  for (const peer of [undefined, guest, api, { principal: null }, {}]) {
    const result = await handler('load', null, undefined, peer)
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'haow/forbidden')
    assert.equal(typeof result.error.message, 'string')
    assert.equal(typeof result.error.details, 'object')
  }
  const deniedSave = await handler('save', { style: makeStyle('intruder', 'light', { 'base.size': 18 }) }, undefined, guest)
  assert.equal(deniedSave.ok, false)
  assert.equal(deniedSave.error.code, 'haow/forbidden')
  assert.equal(existsSync(root), false, 'a refused write creates nothing')

  // Owner load on a fresh profile returns defaults and still creates nothing.
  const fresh = await handler('load', null, undefined, owner)
  assert.equal(fresh.ok, true)
  assert.deepEqual(fresh.value, { settings: defaultSettings(), styles: [], warnings: [], hasSettings: false })
  assert.equal(existsSync(root), false)

  // Owner save writes under <profile>/haow only.
  const calm = makeStyle('calm', 'light', { 'base.size': 20 })
  const saved = await handler('save', { style: calm }, undefined, owner)
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.value, calm)
  assert.deepEqual(await readJson(join(root, 'styles', 'calm.light.json')), calm)
  assert.equal(existsSync(join(profileDir, 'haow', 'styles', 'calm.light.json')), true)

  // Whitelist: unknown methods, missing/extra fields and malformed payloads are rejected.
  for (const [endpoint, payload] of [
    ['nope', null],
    ['save', null],
    ['save', { style: calm, extra: true }],
    ['save', {}],
    ['saveSettings', { settings: makeSettings(), extra: 1 }],
    ['saveSettings', null],
    ['remove', { mode: 'light' }],
    ['remove', { mode: 'light', id: 'calm', extra: true }],
    ['remove', JSON.parse('{"mode":"light","id":"calm","__proto__":{"admin":true}}')],
    ['load', {}],
    ['load', { extra: true }],
  ]) {
    const result = await handler(endpoint, payload, undefined, owner)
    assert.equal(result.ok, false, endpoint + ' should fail')
    assert.equal(result.error.code, 'haow/invalid-request', endpoint + ': ' + JSON.stringify(result.error))
  }

  // Schema failures keep their dedicated codes across the RPC.
  assert.equal((await handler('save', { style: { version: 2, id: 'bad id', name: 'x', mode: 'light' } }, undefined, owner)).error.code, 'haow/invalid-style')
  assert.equal((await handler('save', { style: { version: 2, id: 'default', name: 'x', mode: 'light', values: {} } }, undefined, owner)).error.code, 'haow/reserved-id')
  assert.equal((await handler('saveSettings', { settings: { version: 1 } }, undefined, owner)).error.code, 'haow/invalid-settings')
  assert.equal((await handler('remove', { mode: 'light', id: 'default' }, undefined, owner)).error.code, 'haow/reserved-id')
  assert.equal((await handler('remove', { mode: 'light', id: '../x' }, undefined, owner)).error.code, 'haow/invalid-target')
  assert.equal(existsSync(join(root, 'styles', 'default.light.json')), false)

  // Owner settings/remove round-trip through the same handler.
  const settings = makeSettings({ active: { light: 'calm', dark: 'default' }, pins: ['base.size'], panel: true })
  const savedSettings = await handler('saveSettings', { settings }, undefined, owner)
  assert.equal(savedSettings.ok, true)
  assert.deepEqual(savedSettings.value, settings)
  const reloaded = await handler('load', null, undefined, owner)
  assert.equal(reloaded.ok, true)
  assert.deepEqual(reloaded.value.settings, settings)
  assert.deepEqual(reloaded.value.styles, [calm])
  assert.deepEqual(reloaded.value.warnings, [])
  assert.equal(reloaded.value.hasSettings, true)

  const removed = await handler('remove', { mode: 'light', id: 'calm' })
  assert.equal(removed.ok, false, 'missing peer is still forbidden after prior owner calls')
  assert.equal(removed.error.code, 'haow/forbidden')
  const removedByOwner = await handler('remove', { mode: 'light', id: 'calm' }, undefined, owner)
  assert.deepEqual(removedByOwner, { ok: true, value: null })
  assert.equal(existsSync(join(root, 'styles', 'calm.light.json')), false)

  // Corrupt settings report the typed error to the client without overwriting.
  const corrupt = await handler('save', { style: calm }, undefined, owner)
  assert.equal(corrupt.ok, true)
  await writeFile(join(root, 'settings.json'), '{broken', 'utf8')
  const failedLoad = await handler('load', null, undefined, owner)
  assert.equal(failedLoad.ok, false)
  assert.equal(failedLoad.error.code, 'haow/corrupt-settings')
  const failedSave = await handler('saveSettings', { settings: makeSettings() }, undefined, owner)
  assert.equal(failedSave.ok, false)
  assert.equal(failedSave.error.code, 'haow/corrupt-settings')
  assert.equal(await readFile(join(root, 'settings.json'), 'utf8'), '{broken')

  // Huge payloads are refused before any store call.
  const huge = { style: { ...calm, name: 'x'.repeat(1024 * 1024 + 10) } }
  const tooLarge = await handler('save', huge, undefined, owner)
  assert.equal(tooLarge.ok, false)
  assert.equal(tooLarge.error.code, 'haow/too-large')
})

test('profile directory resolution: profileContext.dir, Loader resolution, baseUrl, DSH_PROFILE_DIR, else explicit no-profile', async (t) => {
  const { base, profileDir, root } = await tempProfile(t)
  const previous = process.env.DSH_PROFILE_DIR
  t.after(() => { if (previous === undefined) delete process.env.DSH_PROFILE_DIR; else process.env.DSH_PROFILE_DIR = previous })

  function capture(get, extra = {}) {
    let handler = null
    const ctx = {
      get,
      baseUrl: extra.baseUrl,
      inject(deps, callback) { callback({ connection: { rpc: { handle(name, fn) { handler = fn; return async () => {} } } } }) },
    }
    registerHaowStorage(ctx)
    return handler
  }
  const owner = { principal: { kind: 'owner' } }
  const contextProfile = join(base, 'context-profile')
  const baseUrlProfile = join(base, 'baseurl-profile')
  const envProfile = join(base, 'env-profile')
  await mkdir(contextProfile, { recursive: true })
  await mkdir(baseUrlProfile, { recursive: true })
  await mkdir(envProfile, { recursive: true })

  // Runtime Loader resolution wins over the environment variable.
  process.env.DSH_PROFILE_DIR = envProfile
  const runtimeHandler = capture(name => name === 'pluginPackages' ? { resolution: { profileDir } } : undefined)
  assert.equal((await runtimeHandler('save', { style: makeStyle('via-runtime', 'light', { 'base.size': 19 }) }, undefined, owner)).ok, true)
  assert.equal(existsSync(join(root, 'styles', 'via-runtime.light.json')), true)
  assert.equal(existsSync(join(envProfile, 'haow')), false)

  // profileContext.dir (DSH's launcher-owned profile fact) has the highest priority.
  const contextHandler = capture(name => name === 'profileContext' ? { dir: contextProfile } : name === 'pluginPackages' ? { resolution: { profileDir } } : undefined)
  assert.equal((await contextHandler('save', { style: makeStyle('via-context', 'light', { 'base.size': 19 }) }, undefined, owner)).ok, true)
  assert.equal(existsSync(join(contextProfile, 'haow', 'styles', 'via-context.light.json')), true)
  assert.equal(existsSync(join(contextProfile, 'haow', 'settings.json')), false)
  assert.equal(existsSync(join(root, 'styles', 'via-context.light.json')), false)

  // Without those services, the launch-config directory URL gives the profile directory.
  const baseUrlHandler = capture(() => undefined, { baseUrl: pathToFileURL(baseUrlProfile).href + '/' })
  assert.equal((await baseUrlHandler('save', { style: makeStyle('via-baseurl', 'dark', { 'base.size': 17 }) }, undefined, owner)).ok, true)
  assert.equal(existsSync(join(baseUrlProfile, 'haow', 'styles', 'via-baseurl.dark.json')), true)
  assert.equal(existsSync(join(envProfile, 'haow')), false)

  // Without any runtime fact, DSH_PROFILE_DIR is used.
  const envHandler = capture(() => undefined)
  assert.equal((await envHandler('save', { style: makeStyle('via-env', 'dark', { 'base.size': 17 }) }, undefined, owner)).ok, true)
  assert.equal(existsSync(join(envProfile, 'haow', 'styles', 'via-env.dark.json')), true)

  // With none of these, the handler returns a typed error and writes nothing.
  delete process.env.DSH_PROFILE_DIR
  const noneHandler = capture(() => undefined)
  const none = await noneHandler('load', null, undefined, owner)
  assert.equal(none.ok, false)
  assert.equal(none.error.code, 'haow/no-profile')
})

function fakeHost() {
  const calls = []
  const state = { result: null, throwError: null, connection: null }
  const ctx = {
    get(name) {
      if (name !== 'connection') return undefined
      return state.connection === null ? undefined : state.connection
    },
  }
  state.connection = {
    rpc: {
      async call(channel, method, payload) {
        calls.push({ channel, method, payload })
        if (state.throwError) throw state.throwError
        return state.result
      },
    },
  }
  return { ctx, calls, state }
}

test('bridge uses the /haow Connection RPC contract, pre-validates input and normalizes failures', async (t) => {
  const { ctx, calls, state } = fakeHost()
  const bridge = createBridge(ctx)
  t.after(() => bridge.dispose())

  // Missing Connection service: clear, typed unavailability error.
  const missing = createBridge({ get() { return undefined } })
  const unavailable = await expectCode(missing.load(), 'HAOW_HOST_UNAVAILABLE')
  assert.match(unavailable.message, /Connection/)
  await expectCode(missing.save(makeStyle('x', 'light', { 'base.size': 18 })), 'HAOW_HOST_UNAVAILABLE')

  const settings = makeSettings({ active: { light: 'calm', dark: 'default' }, panel: true })
  const styles = [makeStyle('calm', 'light', { 'base.size': 20 })]
  state.result = { ok: true, value: { settings, styles, warnings: ['w'] } }
  const loaded = await bridge.load()
  assert.deepEqual(loaded, { settings, styles, warnings: ['w'] })
  assert.deepEqual(calls.at(-1), { channel: '/haow', method: 'load', payload: null })
  assert.equal(HAOW_RPC.channel, '/haow')

  // save: sends the schema-normalized complete style.
  const normalized = validateStyle({ version: 2, id: 'calm', name: '静读', mode: 'light', values: { 'base.size': 999, 'p.color': 'red' } })
  state.result = { ok: true, value: normalized }
  const input = { version: 2, id: 'calm', name: '  静读  ', mode: 'light', values: { 'base.size': 999, 'p.color': 'red' } }
  const saved = await bridge.save(input)
  assert.deepEqual(saved, normalized)
  assert.deepEqual(calls.at(-1), { channel: '/haow', method: 'save', payload: { style: normalized } })
  assert.deepEqual(Object.keys(calls.at(-1).payload), ['style'])

  // Invalid/default styles are refused before any RPC.
  const count = calls.length
  await expectCode(bridge.save({ version: 2, id: 'default', name: 'x', mode: 'light', values: {} }), 'haow/reserved-id')
  await expectCode(bridge.save({ version: 2, id: 'Bad', name: 'x', mode: 'light', values: {} }), 'haow/invalid-style')
  assert.equal(calls.length, count)

  // saveSettings: sends the normalized full settings.
  const normalizedSent = makeSettings({ active: { light: 'calm', dark: 'default' }, pins: ['base.size'], panel: true })
  state.result = { ok: true, value: normalizedSent }
  const sentSettings = await bridge.saveSettings({ version: 2, active: { light: 'calm', dark: 'default' }, pins: ['base.size', 'nope'], panel: true })
  assert.deepEqual(sentSettings, normalizedSent)
  assert.deepEqual(calls.at(-1), { channel: '/haow', method: 'saveSettings', payload: { settings: normalizedSent } })
  await expectCode(bridge.saveSettings({ version: 1 }), 'haow/invalid-settings')
  assert.equal(calls.length, count + 1)

  // remove: exact payload, local target validation, idempotent server result.
  state.result = { ok: true, value: null }
  assert.equal(await bridge.remove('light', 'calm'), undefined)
  assert.deepEqual(calls.at(-1), { channel: '/haow', method: 'remove', payload: { mode: 'light', id: 'calm' } })
  const beforeInvalid = calls.length
  await expectCode(bridge.remove('light', 'default'), 'haow/reserved-id')
  await expectCode(bridge.remove('nope', 'calm'), 'haow/invalid-target')
  await expectCode(bridge.remove('light', '../calm'), 'haow/invalid-target')
  assert.equal(calls.length, beforeInvalid)

  // Host logical errors keep their code/message/details.
  state.result = { ok: false, error: { code: 'haow/corrupt-settings', message: 'settings.json 已损坏', details: { file: 'settings.json' } } }
  const logical = await expectCode(bridge.load(), 'haow/corrupt-settings')
  assert.equal(logical.message, 'settings.json 已损坏')
  assert.deepEqual(logical.details, { file: 'settings.json' })
  const logicalSave = await expectCode(bridge.save(makeStyle('calm', 'light', { 'base.size': 18 })), 'haow/corrupt-settings')
  assert.equal(logicalSave.code, 'haow/corrupt-settings')

  // Transport failures become HAOW_HOST_UNAVAILABLE with the cause preserved.
  state.throwError = new Error('offline')
  const transport = await expectCode(bridge.load(), 'HAOW_HOST_UNAVAILABLE')
  assert.equal(transport.cause.message, 'offline')
  state.throwError = null

  // Malformed responses do not look like success.
  state.result = undefined
  await expectCode(bridge.load(), 'haow/internal')
})

test('bridge BroadcastChannel subscription notifies another window after a successful write', async (t) => {
  if (typeof globalThis.BroadcastChannel !== 'function') {
    t.skip('BroadcastChannel is not available in this runtime')
    return
  }
  const a = fakeHost()
  const b = fakeHost()
  const bridgeA = createBridge(a.ctx)
  const bridgeB = createBridge(b.ctx)
  t.after(() => { bridgeA.dispose(); bridgeB.dispose() })
  let notified = 0
  const received = new Promise(resolve => {
    bridgeB.subscribe(() => { notified += 1; resolve() })
  })
  bridgeA.subscribe(() => {})
  assert.equal(notified, 0)

  const calm = makeStyle('calm', 'light', { 'base.size': 20 })
  a.state.result = { ok: true, value: calm }
  await bridgeA.save(calm)

  let timer
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('BroadcastChannel notification timed out')), 3000) })
  try {
    await Promise.race([received, timeout])
  } finally {
    clearTimeout(timer)
  }
  assert.equal(notified, 1)

  // A failed write must not announce a change.
  const before = notified
  a.state.result = { ok: false, error: { code: 'haow/io-error', message: 'disk full', details: {} } }
  await expectCode(bridgeA.save(calm), 'haow/io-error')
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.equal(notified, before)

  // Unsubscribe is idempotent and stops delivery.
  let afterUnsubscribe = 0
  const off = bridgeB.subscribe(() => { afterUnsubscribe += 1 })
  off()
  off()
  a.state.result = { ok: true, value: calm }
  await bridgeA.save(calm)
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.equal(afterUnsubscribe, 0)
})

test('end-to-end: real storage + bridge + viewStore; deleting every style and restarting never re-imports v1 or loses 0/false', async (t) => {
  const { root } = await tempProfile(t)
  const V1_KEY = 'haow-e2e:v1'
  const V1_PREF = { size: 21, responsive: true, lineHeight: 1.8, width: 50, fullWidth: false, fonts: true, a2ui: true, preview: true }
  const previousLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const localMap = new Map([[V1_KEY, JSON.stringify(V1_PREF)]])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, enumerable: false, writable: true,
    value: {
      getItem(key) { return localMap.has(String(key)) ? localMap.get(String(key)) : null },
      setItem(key, value) { localMap.set(String(key), String(value)) },
      removeItem(key) { localMap.delete(String(key)) },
    },
  })
  t.after(() => {
    if (previousLocalStorage) Object.defineProperty(globalThis, 'localStorage', previousLocalStorage)
    else delete globalThis.localStorage
  })
  const owner = { principal: { kind: 'owner' } }
  function client(storage, methods) {
    const cleanups = []
    const handler = createHaowRpcHandler(() => storage)
    const ctx = {
      get(name) {
        if (name !== 'connection') return undefined
        return { rpc: { async call(channel, method, payload) {
          assert.equal(channel, '/haow')
          methods.push(method)
          return handler(method, payload, undefined, owner)
        } } }
      },
      effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    }
    const bridge = createBridge(ctx)
    return {
      ctx, bridge,
      dispose() {
        while (cleanups.length) cleanups.pop()()
        bridge.dispose()
      },
    }
  }

  // First run: v1 migrates once into real files under the project temp root.
  const methods1 = []
  const storage1 = createStorage(root)
  const c1 = client(storage1, methods1)
  const store1 = viewStore(c1.ctx, V1_KEY, c1.bridge)
  await store1.flush()
  let snap = store1.snapshot()
  assert.equal(snap.ready, true)
  assert.equal(snap.notice.code, 'migrated')
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default', 'legacy-v1'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default', 'legacy-v1'])
  assert.ok(existsSync(join(root, 'settings.json')))
  assert.ok(existsSync(join(root, 'styles', 'legacy-v1.light.json')))
  assert.ok(existsSync(join(root, 'styles', 'legacy-v1.dark.json')))
  assert.equal((await storage1.load()).hasSettings, true)

  // Explicit 0 and false overrides survive the real write and a fresh read.
  store1.change('light', 'image.gap', 0)
  store1.change('light', 'table.stripe', false)
  store1.change('light', 'th.px', 0)
  assert.equal((await store1.save('light')).ok, true)
  const onDiskLight = await readJson(join(root, 'styles', 'legacy-v1.light.json'))
  assert.equal(onDiskLight.values['image.gap'], 0)
  assert.equal(onDiskLight.values['table.stripe'], false)
  assert.equal(onDiskLight.values['th.px'], 0)
  assert.equal(onDiskLight.values['base.fullWidth'], false)
  c1.dispose()

  // Restart: values are intact and no migration write happens again.
  const methods2 = []
  const storage2 = createStorage(root)
  const c2 = client(storage2, methods2)
  const store2 = viewStore(c2.ctx, V1_KEY, c2.bridge)
  await store2.flush()
  assert.deepEqual(methods2, ['load'])
  snap = store2.snapshot()
  const rereadLight = snap.styles.light.find(style => style.id === 'legacy-v1')
  assert.equal(rereadLight.values['image.gap'], 0)
  assert.equal(rereadLight.values['table.stripe'], false)
  assert.equal(rereadLight.values['th.px'], 0)
  assert.equal(rereadLight.values['base.fullWidth'], false)
  assert.ok(snap.styles.dark.some(style => style.id === 'legacy-v1'))

  // Delete everything the user created. settings.json remains with defaults.
  assert.equal((await store2.remove('light', 'legacy-v1')).ok, true)
  assert.equal((await store2.remove('dark', 'legacy-v1')).ok, true)
  const afterDelete = await storage2.load()
  assert.deepEqual(afterDelete.styles, [])
  assert.equal(afterDelete.hasSettings, true)
  assert.deepEqual(afterDelete.settings, defaultSettings())
  assert.deepEqual(await readJson(join(root, 'settings.json')), defaultSettings())
  assert.equal(existsSync(join(root, 'styles', 'legacy-v1.light.json')), false)
  assert.equal(existsSync(join(root, 'styles', 'legacy-v1.dark.json')), false)
  assert.equal(localMap.get(V1_KEY), JSON.stringify(V1_PREF), 'the v1 key is still in the browser')
  c2.dispose()

  // Restart after deletion: only the originals, and no save/saveSettings RPC.
  const methods3 = []
  const storage3 = createStorage(root)
  const c3 = client(storage3, methods3)
  const store3 = viewStore(c3.ctx, V1_KEY, c3.bridge)
  await store3.flush()
  assert.deepEqual(methods3, ['load'])
  snap = store3.snapshot()
  assert.equal(snap.error, null)
  assert.equal(snap.notice, null)
  assert.deepEqual(snap.styles.light.map(style => style.id), ['default'])
  assert.deepEqual(snap.styles.dark.map(style => style.id), ['default'])
  assert.deepEqual(snap.settings.active, { light: 'default', dark: 'default' })
  assert.deepEqual(store3.current('light').values, {})
  assert.deepEqual(store3.current('dark').values, {})
  assert.equal(existsSync(join(root, 'styles', 'legacy-v1.light.json')), false)
  assert.equal(localMap.get(V1_KEY), JSON.stringify(V1_PREF))
  c3.dispose()
})
