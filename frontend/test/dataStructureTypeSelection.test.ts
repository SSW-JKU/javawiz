import assert from 'node:assert/strict'
import test from 'node:test'
import {
  findMissingFieldsByClass,
  formatMissingFields,
  getNodesOfTypes,
  getVariablePointers
} from '../src/components/DataStructureVisualizations/preprocessing-utils.ts'

/** Builds the minimal heap-object tree node needed by the preprocessing utility tests. */
function heapObjectNode (id: number, type: string, fieldNames: string[] = []) {
  return {
    childDataStructureGraphNodes: [],
    bfsDepth: 1,
    label: type,
    traceElement: {
      kind: 'HeapObject' as const,
      id,
      type,
      faked: false,
      fields: fieldNames.map(name => ({
        kind: 'Var' as const,
        name,
        type: 'java.lang.Object',
        value: { kind: 'NullVal' as const },
        changed: false,
        class: type
      }))
    }
  }
}

/** Builds a root variable with an optional referenced heap-object child. */
function variableNode (name: string, type: string, value: { kind: 'NullVal' } | { kind: 'ReferenceVal', reference: number }, child?: ReturnType<typeof heapObjectNode>) {
  return {
    childDataStructureGraphNodes: child ? [child] : [],
    bfsDepth: 1,
    label: name,
    traceElement: {
      kind: 'Var' as const,
      name,
      type,
      value,
      changed: false,
      class: 'Example',
      method: 'main'
    }
  }
}

test('filters multiple heap types and retains deterministic object ordering', () => {
  const nodes = [heapObjectNode(8, 'NodeB'), heapObjectNode(2, 'Other'), heapObjectNode(5, 'NodeA')]

  assert.deepEqual(
    getNodesOfTypes(nodes, new Set(['NodeA', 'NodeB'])).map(node => node.traceElement && 'id' in node.traceElement ? node.traceElement.id : -1),
    [5, 8]
  )
  assert.deepEqual(getNodesOfTypes(nodes, new Set()), [])
})

test('classifies non-null pointers by runtime type and null pointers by declared type', () => {
  const selectedTarget = heapObjectNode(1, 'NodeB')
  const unselectedTarget = heapObjectNode(2, 'Other')
  const root = {
    childDataStructureGraphNodes: [
      variableNode('selectedReference', 'BaseNode', { kind: 'ReferenceVal', reference: 1 }, selectedTarget),
      variableNode('unselectedReference', 'NodeA', { kind: 'ReferenceVal', reference: 2 }, unselectedTarget),
      variableNode('selectedNull', 'NodeA', { kind: 'NullVal' }),
      variableNode('unselectedNull', 'Other', { kind: 'NullVal' })
    ],
    bfsDepth: 0,
    label: 'root'
  }

  assert.deepEqual(
    getVariablePointers(root, new Set(['NodeA', 'NodeB'])).map(pointer => pointer.label),
    ['selectedReference', 'selectedNull']
  )
})

test('reports missing fields for every participating runtime class', () => {
  const missingFields = findMissingFieldsByClass([
    heapObjectNode(1, 'NodeA', ['next', 'val']),
    heapObjectNode(2, 'NodeB', ['next']),
    heapObjectNode(3, 'NodeC', [])
  ], ['next', 'val'])

  assert.deepEqual(missingFields, [
    { className: 'NodeB', fieldNames: ['val'] },
    { className: 'NodeC', fieldNames: ['next', 'val'] }
  ])
  assert.equal(
    formatMissingFields(missingFields),
    'Cannot visualize classes with missing fields (NodeB: val; NodeC: next, val). Check the configured field names.'
  )
  assert.equal(formatMissingFields([]), '')
})

test('writes nested classes as in the source code in the missing-field message', () => {
  assert.equal(
    formatMissingFields([{ className: 'HelloWorld$Node', fieldNames: ['val'] }]),
    'Cannot visualize classes with missing fields (HelloWorld.Node: val). Check the configured field names.'
  )
})
