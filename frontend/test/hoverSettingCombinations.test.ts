import assert from 'node:assert/strict'
import test from 'node:test'
import { type Plugin } from 'vite'
import { createTestServer } from './viteTestServer.ts'

const virtualGeneralStore = '\0hover-setting-combinations-general-store'
const virtualVisualizationStore = '\0hover-setting-combinations-visualization-store'

/** Replaces browser-heavy stores that the Memory View fixture does not use while building hover infos. */
function storeMocks (): Plugin {
  return {
    name: 'hover-setting-combinations-store-mocks',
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

test('every combination of the hover settings highlights what the convention promises, for every kind of hovered element', async () => {
  const vite = await createTestServer({
    plugins: [storeMocks()],
  })
  try {
    const module = await vite.ssrLoadModule('/test/hoverSettingCombinations.testSupport.ts')
    module.runHoverSettingCombinationAssertions(assert)
  } finally {
    await vite.close()
  }
})
