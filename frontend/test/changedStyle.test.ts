import assert from 'node:assert/strict'
import test from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// JW-838: the List View and the Tree View draw a node box red only when the trace says its object was created in the
// step shown, not when the box is merely new to the drawing.

const vite = await createTestServer()
test.after(async () => await vite.close())
const { isNewNode } = await vite.ssrLoadModule('/src/components/DataStructureVisualizations/changed-style.ts')

/** A data structure graph node whose trace element is a heap object with the given `isNew` flag. */
function objectNode (isNew: boolean | undefined) {
  return {
    traceElement: { kind: 'HeapObject', id: 1, type: 'Node', faked: false, fields: [], ...(isNew === undefined ? {} : { isNew }) },
    childDataStructureGraphNodes: [],
    bfsDepth: 1,
    label: 'node'
  }
}

test('a node whose object was created in this step is new', () => {
  assert.equal(isNewNode(objectNode(true)), true)
})

test('a node whose object existed before this step is not new', () => {
  assert.equal(isNewNode(objectNode(false)), false)
})

test('a node without the flag, as in the unprocessed first state, is not new', () => {
  assert.equal(isNewNode(objectNode(undefined)), false)
})

test('a missing node or one without an object is not new', () => {
  assert.equal(isNewNode(undefined), false)
  assert.equal(isNewNode({ traceElement: undefined, childDataStructureGraphNodes: [], bfsDepth: 1, label: 'value' }), false)
})
