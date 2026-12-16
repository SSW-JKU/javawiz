import assert from 'node:assert/strict'
import { after, afterEach, before, test } from 'node:test'
import { createPinia } from 'pinia'
import { type Plugin, type ViteDevServer } from 'vite'
import { createTestServer } from './viteTestServer.ts'

// JW-900: the layout and the pane placements are restored from local storage on start. Missing or throwing
// storage and unreadable values must give the defaults instead of stopping JavaWiz from starting.

const virtualComponent = '\0visualization-store-storage-component'

/** Replaces the editor and the console, which load Monaco, by an empty component; the store only keeps a reference. */
function componentMocks (): Plugin {
  return {
    name: 'visualization-store-storage-mocks',
    enforce: 'pre',
    resolveId (source) {
      if (source.endsWith('/TheCodeEditor.vue') || source.endsWith('/TheConsole.vue')) return virtualComponent
    },
    load (id) {
      if (id === virtualComponent) return 'export default {}'
    }
  }
}

let vite: ViteDevServer
let store: any

before(async () => {
  vite = await createTestServer({ plugins: [componentMocks()] })
  store = await vite.ssrLoadModule('/src/store/VisualizationStore.ts')
})

after(async () => {
  await vite.close()
})

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage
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

/** Makes every read of `localStorage` throw, as browsers do when the user blocks site data. */
function blockLocalStorage () {
  Object.defineProperty(globalThis, 'localStorage', { get () { throw new Error('blocked') }, configurable: true })
}

function createStore () {
  return store.useVisualizationStore(createPinia())
}

const DEFAULT_PLACEMENTS = { 'top-left': 2, 'top-right': 3, 'bottom-left': -1, 'bottom-right': -1 }

function assertDefaults (visualizations: any) {
  assert.equal(visualizations.currentLayout, store.DEFAULT_LAYOUT)
  assert.deepEqual({ ...visualizations.visualizationIdsByPlacement }, DEFAULT_PLACEMENTS)
}

test('unreadable pane placements give the default panes', () => {
  for (const saved of ['{', 'null', '5', '"text"', '[3]']) {
    fakeLocalStorage({ visualizationIdsByPlacement: saved })
    assertDefaults(createStore())
  }
})

test('a saved layout that is not a known layout gives the default layout', () => {
  for (const saved of ['x', '9', '-1', '1.5', '']) {
    fakeLocalStorage({ layout: saved })
    assert.equal(createStore().currentLayout, store.DEFAULT_LAYOUT, `layout '${saved}'`)
  }
})

test('missing, blocked, or throwing local storage gives the defaults', () => {
  assertDefaults(createStore())
  blockLocalStorage()
  assertDefaults(createStore())
  fakeLocalStorage({ layout: '0' }, { throwOnGet: true })
  assertDefaults(createStore())
})

test('showing, hiding, and changing the layout work when local storage refuses writes', () => {
  for (const refuse of [() => fakeLocalStorage({}, { throwOnSet: true }), blockLocalStorage]) {
    refuse()
    const visualizations = createStore()
    visualizations.changeLayout(store.LAYOUT_FOUR)
    visualizations.show(visualizations.ARRAY, 'bottom-left')
    visualizations.hide(visualizations.MEMORY)
    assert.equal(visualizations.currentLayout, store.LAYOUT_FOUR)
    assert.deepEqual({ ...visualizations.visualizationIdsByPlacement }, { 'top-left': 2, 'top-right': -1, 'bottom-left': 5, 'bottom-right': -1 })
  }
})

test('a valid saved layout and valid placements are restored and saved again', () => {
  const values = fakeLocalStorage({
    layout: String(store.LAYOUT_ONE),
    visualizationIdsByPlacement: JSON.stringify({ 'top-left': 4, 'top-right': -1, 'bottom-left': -1, 'bottom-right': -1 })
  })
  const visualizations = createStore()
  assert.equal(visualizations.currentLayout, store.LAYOUT_ONE)
  assert.deepEqual({ ...visualizations.visualizationIdsByPlacement }, { 'top-left': 4, 'top-right': -1, 'bottom-left': -1, 'bottom-right': -1 })

  visualizations.changeLayout(store.LAYOUT_TWO_HORIZONTALSPLIT)
  visualizations.show(visualizations.MEMORY, 'top-right')
  assert.equal(values.get('layout'), String(store.LAYOUT_TWO_HORIZONTALSPLIT))
  assert.deepEqual(JSON.parse(values.get('visualizationIdsByPlacement')!), { 'top-left': 4, 'top-right': 3, 'bottom-left': -1, 'bottom-right': -1 })
})

test('saved placements other than the four pane positions are ignored', () => {
  fakeLocalStorage({ visualizationIdsByPlacement: JSON.stringify({ 'top-left': 5, middle: 3, hidden: 4 }) })
  const visualizations = createStore()
  assert.deepEqual({ ...visualizations.visualizationIdsByPlacement }, { 'top-left': 5, 'top-right': -1, 'bottom-left': -1, 'bottom-right': -1 })
  assert.equal(visualizations.isShown(visualizations.MEMORY), false)
  assert.equal(visualizations.isShown(visualizations.DESKTEST), false)
})

test('saved view ids that are not numbers are ignored', () => {
  // A name such as 'constructor' must not find an inherited property of the object that maps ids to views.
  fakeLocalStorage({ visualizationIdsByPlacement: JSON.stringify({ 'top-left': 'constructor', 'top-right': '3', 'bottom-left': 4 }) })
  const visualizations = createStore()
  assert.deepEqual({ ...visualizations.visualizationIdsByPlacement }, { 'top-left': -1, 'top-right': -1, 'bottom-left': 4, 'bottom-right': -1 })
  assert.equal((Object as { currentlyShownAt?: unknown }).currentlyShownAt, undefined)
})
