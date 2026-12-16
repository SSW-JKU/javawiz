import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// A method call is identified by the trace state in which its frame was entered and its stack depth.
const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/traceEntryStateIndex.testSupport.ts')

test('every stack frame carries the index of the state in which it was entered', () => {
  support.runEntryStateIndexAssertions(assert)
})

test('the processed state shown to the views carries the same entry indices', () => {
  support.runProcessedStateAssertions(assert)
})
