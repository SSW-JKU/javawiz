import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { type Plugin } from 'vite'
import { createTestServer } from './viteTestServer.ts'

// JW-938: each view shows a chain of implicit constructors that leads to a constructor written in the source, and
// shows nothing of a chain of implicit constructors only. The programs are in the test support.
const virtualGeneralStore = '\0implicit-constructor-views-general-store'
const virtualVisualizationStore = '\0implicit-constructor-views-visualization-store'

/** Replaces the stores that load the code editor, which the Memory View does not use to build its DOT source. */
function memoryViewStoreMocks (): Plugin {
  return {
    name: 'implicit-constructor-views-store-mocks',
    enforce: 'pre',
    resolveId (source) {
      if (source === '@/store/GeneralStore' || source.endsWith('/store/GeneralStore'))
        return virtualGeneralStore
      if (source === '@/store/VisualizationStore' || source.endsWith('/store/VisualizationStore'))
        return virtualVisualizationStore
    },
    load (id) {
      if (id === virtualGeneralStore)
        return 'export function useGeneralStore () { return { currentTraceData: undefined } }'
      if (id === virtualVisualizationStore)
        return 'export function useVisualizationStore () { return { MEMORY: { id: 3 } } }'
    }
  }
}

const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/implicitConstructorViews.testSupport.ts')

test('Memory View: a frame for every constructor of a shown chain, none for a hidden chain', () => {
  support.assertMemoryViewStack(assert)
})

test('Tabular View: a row for every step of a shown chain, none for a hidden chain', () => {
  support.assertTabularViewRows(assert)
})

test('Sequence Diagram View: the superclass constructors of a shown chain as nested calls, nothing for a hidden chain', () => {
  support.assertSequenceDiagram(assert)
})

test('Event History View: the fields each constructor of a shown chain sets, no constructor entry for a hidden chain', () => {
  support.assertEventHistory(assert)
})
