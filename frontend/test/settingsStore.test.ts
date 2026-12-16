import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import {
  DEFAULT_SETTINGS,
  mergeSavedSettings,
  SETTINGS_STORAGE_KEY,
  useSettingsStore
} from '../src/store/SettingsStore.ts'

// JW-833: the JavaWiz-wide settings store, loaded from and saved to local storage.

const FIXTURE = { flag: true, choice: 'a', list: ['x'], nested: { n: 1 } }

test('saved values that are missing or not an object give the defaults', () => {
  for (const saved of [undefined, null, 'text', 5, []]) {
    assert.deepEqual(mergeSavedSettings(FIXTURE, saved), FIXTURE)
  }
})

test('saved values of the same kind replace the defaults', () => {
  const saved = { flag: false, choice: 'b', list: [], nested: { n: 2 } }
  assert.deepEqual(mergeSavedSettings(FIXTURE, saved), saved)
})

test('saved values of another kind keep the defaults', () => {
  assert.deepEqual(mergeSavedSettings(FIXTURE, { flag: 'no', list: 'x', nested: 5 }), FIXTURE)
})

test('unknown saved fields are dropped, also in nested objects', () => {
  assert.deepEqual(mergeSavedSettings(FIXTURE, { extra: 1 }), FIXTURE)
  assert.deepEqual(mergeSavedSettings(FIXTURE, { nested: { n: 'x', m: 2 } }), FIXTURE)
})

/** Replaces `localStorage` for one test; `getItem` and `setItem` can be made to throw. */
function fakeLocalStorage (initial: Record<string, string>, { throwOnGet = false, throwOnSet = false } = {}) {
  const values = new Map(Object.entries(initial))
  const storage = {
    getItem: (key: string) => { if (throwOnGet) throw new Error('blocked'); return values.get(key) ?? null },
    setItem: (key: string, value: string) => { if (throwOnSet) throw new Error('blocked'); values.set(key, value) }
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true })
  return values
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage
})

test('the store loads the defaults when the saved value is invalid JSON', () => {
  fakeLocalStorage({ [SETTINGS_STORAGE_KEY]: '{not json' })
  assert.deepEqual(useSettingsStore(createPinia()).hover, DEFAULT_SETTINGS.hover)
})

test('the store loads the defaults when local storage cannot be read', () => {
  fakeLocalStorage({}, { throwOnGet: true })
  assert.deepEqual(useSettingsStore(createPinia()).hover, DEFAULT_SETTINGS.hover)
})

test('the store loads the defaults when reading local storage itself throws', () => {
  // JW-900: browsers that block site data throw already when the page reads `localStorage`.
  Object.defineProperty(globalThis, 'localStorage', { get () { throw new Error('blocked') }, configurable: true })
  assert.deepEqual(useSettingsStore(createPinia()).hover, DEFAULT_SETTINGS.hover)
})

test('the store loads the defaults when there is no local storage', () => {
  assert.deepEqual(useSettingsStore(createPinia()).hover, DEFAULT_SETTINGS.hover)
})

test('the store saves the settings when they change', async () => {
  const values = fakeLocalStorage({})
  const store = useSettingsStore(createPinia())
  store.hover = { ...store.hover }
  await nextTick()
  assert.deepEqual(JSON.parse(values.get(SETTINGS_STORAGE_KEY) ?? 'null'), DEFAULT_SETTINGS)
})

test('changing the settings never changes the defaults', () => {
  // A control bound to a field of `hover` changes it in place; that must not reach DEFAULT_SETTINGS,
  // which other stores and later loads start from.
  const before = structuredClone(DEFAULT_SETTINGS)
  const changed = useSettingsStore(createPinia()).hover as Record<string, unknown>
  changed.probe = 1
  assert.deepEqual(DEFAULT_SETTINGS, before)
  assert.deepEqual(useSettingsStore(createPinia()).hover, before.hover)
})

test('the store keeps working when local storage cannot be written', async () => {
  fakeLocalStorage({}, { throwOnSet: true })
  const store = useSettingsStore(createPinia())
  store.hover = { ...store.hover }
  await nextTick()
  assert.deepEqual(store.hover, DEFAULT_SETTINGS.hover)
})

test('the hover setting for referenced objects defaults to Header', () => {
  assert.equal(DEFAULT_SETTINGS.hover.referencedObjectExtent, 'header')
})

test('a saved Full Object choice is loaded', () => {
  fakeLocalStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ hover: { referencedObjectExtent: 'fullObject' } }) })
  assert.equal(useSettingsStore(createPinia()).hover.referencedObjectExtent, 'fullObject')
})

test('the hover setting for reachable objects defaults to Directly Pointed', () => {
  assert.equal(DEFAULT_SETTINGS.hover.referencedObjectScope, 'direct')
})

test('a saved Transitive choice is loaded', () => {
  fakeLocalStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ hover: { referencedObjectScope: 'transitive' } }) })
  assert.equal(useSettingsStore(createPinia()).hover.referencedObjectScope, 'transitive')
})


test('the hover setting for what highlights referenced objects defaults to Variables and Fields', () => {
  assert.deepEqual(DEFAULT_SETTINGS.hover.referenceHighlightSources, ['variables'])
})

test('a saved choice of what highlights referenced objects is loaded', () => {
  fakeLocalStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ hover: { referenceHighlightSources: ['objects', 'methods'] } }) })
  assert.deepEqual(useSettingsStore(createPinia()).hover.referenceHighlightSources, ['objects', 'methods'])
})

// JW-335: the settings of every view's settings panel are saved in the same store.

/** Loads the store from the given local-storage values. */
function loadStore (initial: Record<string, string>) {
  fakeLocalStorage(initial)
  return useSettingsStore(createPinia())
}

test('every view has its settings with today\'s defaults when nothing is saved', () => {
  const store = loadStore({})
  assert.deepEqual(store.flowchart, {
    autoInline: true, useWidthLimit: false, widthLimit: 150, followActive: true, showValues: true, trueCaseLeft: true
  })
  assert.deepEqual(store.memory, {
    showDataStructureDetails: false, showDataStructureStatics: false, showDataStructureFields: true, showMemory: false
  })
  assert.deepEqual(store.history, { showFieldAssignments: true, showArrayInitialization: false, showObjectInitialization: false })
  assert.deepEqual(store.array, { showArgs: true, onlyCurrentStackFrame: false, highlightIndexes: false, indexLabels: [] })
  assert.deepEqual(store.list, { nextName: 'next', valName: 'val', prevName: 'prev', listClassNames: [], nodeClassNames: [] })
  assert.deepEqual(store.tree, {
    leftName: 'left', rightName: 'right', valueName: 'val', parentName: 'parent', treeClassNames: [], nodeClassNames: []
  })
})

// JW-856: the List View and Tree View classes the user ticked are saved; empty means detection decides.

test('the classes the user ticked in the List View and Tree View are saved and loaded again', async () => {
  const values = fakeLocalStorage({})
  const store = useSettingsStore(createPinia())
  store.list.listClassNames = ['HelloWorld$Chain']
  store.list.nodeClassNames = ['HelloWorld$Elem']
  store.tree.treeClassNames = ['HelloWorld$Forest']
  store.tree.nodeClassNames = ['HelloWorld$Knot']
  await nextTick()
  const reloaded = loadStore(Object.fromEntries(values))
  assert.deepEqual(reloaded.list.listClassNames, ['HelloWorld$Chain'])
  assert.deepEqual(reloaded.list.nodeClassNames, ['HelloWorld$Elem'])
  assert.deepEqual(reloaded.tree.treeClassNames, ['HelloWorld$Forest'])
  assert.deepEqual(reloaded.tree.nodeClassNames, ['HelloWorld$Knot'])
})

test('settings saved before the classes were saved load with no ticked classes', () => {
  const store = loadStore({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ list: { nextName: 'succ' }, tree: { leftName: 'l' } }) })
  assert.deepEqual(store.list, { nextName: 'succ', valName: 'val', prevName: 'prev', listClassNames: [], nodeClassNames: [] })
  assert.deepEqual(store.tree.treeClassNames, [])
  assert.deepEqual(store.tree.nodeClassNames, [])
})

test('a changed view setting is saved and loaded again', async () => {
  const values = fakeLocalStorage({})
  const store = useSettingsStore(createPinia())
  store.flowchart.showValues = false
  store.memory.showMemory = true
  store.history.showArrayInitialization = true
  store.history.showObjectInitialization = true
  await nextTick()
  const reloaded = loadStore(Object.fromEntries(values))
  assert.equal(reloaded.flowchart.showValues, false)
  assert.equal(reloaded.memory.showMemory, true)
  assert.equal(reloaded.history.showArrayInitialization, true)
  assert.equal(reloaded.history.showObjectInitialization, true)
  assert.deepEqual(reloaded.hover, DEFAULT_SETTINGS.hover)
})

/** Values that JavaWiz saved under their own keys before JW-335. */
const OLD_KEYS = {
  'ARRAY_show-args': 'false',
  'ARRAY_only-current-stack': 'true',
  'ARRAY_highlight-indexes': 'true',
  ARRAY_indexes: JSON.stringify([{ displayString: 'arr[i]', isDetected: false }, { expression: '[j]', isDetected: false, isHidden: true }]),
  LIST_nextName: 'succ',
  TREE_leftName: 'l',
  TREE_parentName: 'up',
  trueCaseLeft: 'false'
}

test('values saved under the old keys are taken over', () => {
  const store = loadStore(OLD_KEYS)
  assert.deepEqual(store.array, {
    showArgs: false,
    onlyCurrentStackFrame: true,
    highlightIndexes: true,
    indexLabels: [{ expression: 'arr[i]', isDetected: false }, { expression: '[j]', isDetected: false, isHidden: true }]
  })
  assert.deepEqual(store.list, { nextName: 'succ', valName: 'val', prevName: 'prev', listClassNames: [], nodeClassNames: [] })
  assert.deepEqual(store.tree, {
    leftName: 'l', rightName: 'right', valueName: 'val', parentName: 'up', treeClassNames: [], nodeClassNames: []
  })
  assert.equal(store.flowchart.trueCaseLeft, false)
})

test('the old keys are also taken over next to hover settings saved before JW-335', () => {
  const store = loadStore({ ...OLD_KEYS, [SETTINGS_STORAGE_KEY]: JSON.stringify({ hover: { referencedObjectScope: 'transitive' } }) })
  assert.equal(store.hover.referencedObjectScope, 'transitive')
  assert.equal(store.list.nextName, 'succ')
  assert.equal(store.array.showArgs, false)
})

test('the old keys are ignored for a view whose settings are already saved', () => {
  const saved = { array: DEFAULT_SETTINGS.array, list: DEFAULT_SETTINGS.list, tree: DEFAULT_SETTINGS.tree, flowchart: DEFAULT_SETTINGS.flowchart }
  const store = loadStore({ ...OLD_KEYS, [SETTINGS_STORAGE_KEY]: JSON.stringify(saved) })
  assert.deepEqual(store.array, DEFAULT_SETTINGS.array)
  assert.deepEqual(store.list, DEFAULT_SETTINGS.list)
  assert.deepEqual(store.tree, DEFAULT_SETTINGS.tree)
  assert.deepEqual(store.flowchart, DEFAULT_SETTINGS.flowchart)
})

test('invalid values under the old keys give the defaults', () => {
  const store = loadStore({ ARRAY_indexes: '{not json', trueCaseLeft: 'maybe', LIST_nextName: '' })
  assert.deepEqual(store.array, DEFAULT_SETTINGS.array)
  assert.deepEqual(store.list, DEFAULT_SETTINGS.list)
  assert.deepEqual(store.flowchart, DEFAULT_SETTINGS.flowchart)
})

test('an unreadable entry under an old key loses only that entry, not the other settings', () => {
  const store = loadStore({
    ARRAY_indexes: JSON.stringify([null, 'x', { displayString: 'a[i]', isDetected: false }]),
    [SETTINGS_STORAGE_KEY]: JSON.stringify({ hover: { referencedObjectScope: 'transitive' } })
  })
  assert.equal(store.hover.referencedObjectScope, 'transitive')
  assert.deepEqual(store.array.indexLabels, [{ expression: 'a[i]', isDetected: false }])
})

test('every view has its defaults when local storage cannot be read', () => {
  fakeLocalStorage(OLD_KEYS, { throwOnGet: true })
  const store = useSettingsStore(createPinia())
  for (const group of ['flowchart', 'memory', 'history', 'array', 'list', 'tree'] as const) {
    assert.deepEqual(store[group], (DEFAULT_SETTINGS as Record<string, unknown>)[group], group)
  }
})
