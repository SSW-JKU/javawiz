import assert from 'node:assert/strict'
import test from 'node:test'
import { type Plugin } from 'vite'
import { createTestServer } from './viteTestServer.ts'

const virtualGeneralStore = '\0hover-state-general-store'

/** A general store whose current trace data the test can replace, reactive like the real Pinia store. */
function storeMocks (): Plugin {
  return {
    name: 'hover-state-store-mocks',
    enforce: 'pre',
    resolveId (source) {
      if (source === '@/store/GeneralStore' || source.endsWith('/store/GeneralStore'))
        return virtualGeneralStore
    },
    load (id) {
      if (id === virtualGeneralStore) {
        return `import { reactive } from 'vue'
const store = reactive({ currentTraceData: undefined })
export function useGeneralStore () { return store }`
      }
    }
  }
}

for (const name of [
  'runHighlightAssertions',
  'runTraceStateChangeAssertions',
  'runFirstStepAssertions',
  'runColoringHelperAssertions'
] as const) {
  test(`hover state: ${name.replace(/^run|Assertions$/g, '')}`, async () => {
    const vite = await createTestServer({ plugins: [storeMocks()] })
    try {
      const module = await vite.ssrLoadModule('/test/hoverState.testSupport.ts')
      module[name](assert)
    } finally {
      await vite.close()
    }
  })
}
