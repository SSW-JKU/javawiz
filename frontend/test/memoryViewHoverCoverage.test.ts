import assert from 'node:assert/strict'
import test from 'node:test'
import { type Plugin } from 'vite'
import { createTestServer } from './viteTestServer.ts'

const virtualGeneralStore = '\0memory-view-general-store'
const virtualVisualizationStore = '\0memory-view-visualization-store'

/** Replaces browser-heavy stores that the chart does not use during deterministic DOT rendering. */
function memoryViewStoreMocks (): Plugin {
  return {
    name: 'memory-view-store-mocks',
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

for (const showMemory of [false, true]) {
  test(`Memory View hovers color exactly the expected cells and arrows${showMemory ? ' with byte sizes' : ''}`, async () => {
    const vite = await createTestServer({
      plugins: [memoryViewStoreMocks()],
    })
    try {
      const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
      module.runHoverCoverageAssertions(assert, showMemory)
    } finally {
      await vite.close()
    }
  })
}

test('Memory View array hover colors its incoming String backing field and arrow when visible', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runDetailedStringHoverAssertions(assert)
  } finally {
    await vite.close()
  }
})

test('Memory View keeps every hovered element and says why each element is highlighted', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runHighlightReasonAssertions(assert)
  } finally {
    await vite.close()
  }
})

test('Memory View highlights follow a step taken while the mouse rests on an element', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runStaleHighlightAssertions(assert)
  } finally {
    await vite.close()
  }
})

test('Memory View highlights the full object a hovered variable points to with the Full Object setting', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runFullObjectAssertions(assert)
  } finally {
    await vite.close()
  }
})

test('Memory View highlights every object reachable from a hovered variable with the Transitive setting', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runTransitiveAssertions(assert)
  } finally {
    await vite.close()
  }
})


test('Memory View highlights referenced objects only for the kinds of hovered elements checked in the hover setting', async () => {
  const vite = await createTestServer({ plugins: [memoryViewStoreMocks()] })
  try {
    const module = await vite.ssrLoadModule('/test/memoryViewHoverCoverage.testSupport.ts')
    module.runReferenceHighlightSourceAssertions(assert)
  } finally {
    await vite.close()
  }
})
