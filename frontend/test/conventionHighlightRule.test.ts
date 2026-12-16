import assert from 'node:assert/strict'
import test from 'node:test'
import { type Plugin } from 'vite'
import { createTestServer } from './viteTestServer.ts'

const virtualGeneralStore = '\0convention-highlight-general-store'
const virtualVisualizationStore = '\0convention-highlight-visualization-store'

/** Replaces browser-heavy stores that the Memory View fixture does not use while building hover infos. */
function storeMocks (): Plugin {
  return {
    name: 'convention-highlight-store-mocks',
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

test('the convention highlight rule derives the highlights of all hovered elements with their reasons, for every view', async () => {
  const vite = await createTestServer({
    plugins: [storeMocks()],
  })
  try {
    const module = await vite.ssrLoadModule('/test/conventionHighlightRule.testSupport.ts')
    module.runConventionHighlightRuleAssertions(assert)
  } finally {
    await vite.close()
  }
})
