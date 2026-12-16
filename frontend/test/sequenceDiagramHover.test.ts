import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// The Sequence Diagram View colors what is hovered itself orange and what is only highlighted green.
const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/sequenceDiagramHover.testSupport.ts')

test('Sequence Diagram View elements are hovered only when they are under the mouse or stand for a hovered element', () => {
  support.runSequenceDiagramColorAssertions(assert)
})

test('boxes and arrows send their call and its receiver', () => {
  support.runSequenceDiagramSenderAssertions(assert)
})
