import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// A Sequence Diagram View box, call arrow, and return arrow stand for one method call and its receiver.
const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/sequenceDiagramBoxFrames.testSupport.ts')

test('boxes and call arrows send the call of the frame they were created for', () => {
  support.assertBoxesAndCallArrowsCarryTheirCall(assert)
})

test('return arrows send the popped call with its original depth and entry state index', () => {
  support.assertReturnArrowsCarryThePoppedCall(assert)
})

test('two calls of the same method one after the other are different calls', () => {
  support.assertTwoCallsInARowDiffer(assert)
})

test('the whole diagram stays the same with the stack listed main first', () => {
  support.assertDiagramsUnchanged(assert)
})
