import assert from 'node:assert/strict'
import test from 'node:test'
import { type ViteDevServer } from 'vite'
import { createTestServer } from './viteTestServer.ts'

// JW-836: the List View draws a chain of nodes linked by `next` in one row, starting at its first node,
// whatever order the variables pointing into the chain come in.

/** Loads frontend modules through Vite so their `@/` aliases and D3 imports resolve. */
async function withVite<T> (run: (vite: ViteDevServer) => Promise<T>): Promise<T> {
  const vite = await createTestServer()
  try {
    return await run(vite)
  } finally {
    await vite.close()
  }
}

interface GraphNode {
  traceElement: unknown
  childDataStructureGraphNodes: GraphNode[]
  bfsDepth: number
  label: string
}

/**
 * Node objects with the fields `value` (primitive) and `next`, as data structure graph nodes. `links` maps each node
 * ID to the ID its `next` field points to, or `null`. The children follow the order of the fields, as in the graph
 * that `getDataStructureGraph` builds.
 */
function nodes (links: Record<number, number | null>): Map<number, GraphNode> {
  const graphNodes = new Map<number, GraphNode>()
  for (const id of Object.keys(links).map(Number)) {
    const next = links[id]
    graphNodes.set(id, {
      traceElement: {
        kind: 'HeapObject',
        id,
        type: 'Node',
        faked: false,
        fields: [
          {
            kind: 'Var', name: 'value', type: 'int', class: 'Node', changed: false, heapObjectId: id,
            value: { kind: 'PrimitiveVal', primitiveValue: String(id), vizValue: String(id) }
          },
          {
            kind: 'Var', name: 'next', type: 'Node', class: 'Node', changed: false, heapObjectId: id,
            value: next === null ? { kind: 'NullVal' } : { kind: 'ReferenceVal', reference: next }
          }
        ]
      },
      childDataStructureGraphNodes: [],
      bfsDepth: 2,
      label: `node ${id}`
    })
  }
  for (const [id, graphNode] of graphNodes) {
    const next = links[id]
    graphNode.childDataStructureGraphNodes = [
      { traceElement: undefined, childDataStructureGraphNodes: [], bfsDepth: 3, label: 'value' },
      next === null ? { traceElement: undefined, childDataStructureGraphNodes: [], bfsDepth: 3, label: 'next' } : graphNodes.get(next)!
    ]
  }
  return graphNodes
}

/** The root of the graph: one variable per entry, in this order, each pointing to a node. */
function root (variables: [string, number][], graphNodes: Map<number, GraphNode>): GraphNode {
  return {
    traceElement: undefined,
    childDataStructureGraphNodes: variables.map(([name, target]) => ({
      traceElement: { kind: 'Var', name, type: 'Node', class: 'HoverConvention', changed: false, value: { kind: 'ReferenceVal', reference: target } },
      childDataStructureGraphNodes: [graphNodes.get(target)!],
      bfsDepth: 1,
      label: name
    })),
    bfsDepth: 0,
    label: 'root'
  }
}

/** The row and column of each drawn node, and the next pointers between drawn nodes, for the given variables. */
async function layout (vite: ViteDevServer, variables: [string, number][], links: Record<number, number | null>) {
  const { createListNodeBoxesAndNextFieldPointers } = await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheListVisualization/preprocessing.ts')
  const graphNodes = nodes(links)
  const rowYCoordinates = [0]
  const { listNodeBoxes, nextFieldPointers } = createListNodeBoxesAndNextFieldPointers(
    root(variables, graphNodes), [], rowYCoordinates, { nodeClassNames: new Set(['Node']), nextName: 'next', valName: 'value' }
  )
  type Box = { dataStructureGraphNode?: { traceElement: { id: number } }, row: number, column: number }
  const idOf = (box: Box) => box.dataStructureGraphNode?.traceElement.id
  return {
    boxes: Object.fromEntries((listNodeBoxes as Box[]).map(box => [idOf(box), { row: box.row, column: box.column }])),
    nextPointers: (nextFieldPointers as { sourceListNodeBox: Box, targetListNodeBox: Box }[])
      .filter(pointer => idOf(pointer.targetListNodeBox) !== undefined)
      .map(pointer => `${idOf(pointer.sourceListNodeBox)} -> ${idOf(pointer.targetListNodeBox)}`),
    rows: rowYCoordinates.length - 1
  }
}

// The example of the issue: `head` and `alias` point to node 1, node 1's next to node 2, the static `first` to node 2.
const LIST = { 1: 2, 2: null }
const ONE_ROW = {
  boxes: { 1: { row: 0, column: 0 }, 2: { row: 0, column: 1 } },
  nextPointers: ['1 -> 2'],
  rows: 1
}

test('a variable pointing into the middle of a list, listed first, does not split the list', async () => {
  await withVite(async vite => {
    assert.deepEqual(await layout(vite, [['first', 2], ['head', 1], ['alias', 1]], LIST), ONE_ROW)
  })
})

test('the list is drawn in one row when its head comes first, as before', async () => {
  await withVite(async vite => {
    assert.deepEqual(await layout(vite, [['head', 1], ['alias', 1], ['first', 2]], LIST), ONE_ROW)
  })
})

test('a ring keeps the order of its variables', async () => {
  await withVite(async vite => {
    // Every node is some node's next, so no node is a better start; the first variable's node starts the row.
    assert.deepEqual(await layout(vite, [['x', 2], ['y', 1]], { 1: 2, 2: 1 }), {
      boxes: { 2: { row: 0, column: 0 }, 1: { row: 0, column: 1 } },
      nextPointers: ['2 -> 1', '1 -> 2'],
      rows: 1
    })
  })
})
