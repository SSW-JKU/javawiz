import assert from 'node:assert/strict'
import test from 'node:test'
import { createTestServer } from './viteTestServer.ts'
import { heapMap } from './heapMap.ts'

// JW-864: when several index rows give the same label at the same array, the Array View draws it once.

/** A one-dimensional `int[]` array box as `createArrayBoxesAndVariablePointers` builds it, reduced to what labels need. */
function arrayBox (id: number, length: number, name: string) {
  return {
    kind: 'OneDimArrayBox',
    traceElement: { kind: 'HeapArray', id },
    dimensions: [length],
    cellWidth: 40,
    parentDataStructureGraphNodes: [{ label: name }]
  }
}

/** The root node of the data-structure graph with one `int` local variable per entry. */
function rootWithInts (variables: Record<string, number>) {
  return {
    childDataStructureGraphNodes: Object.entries(variables).map(([label, value]) => ({
      label,
      traceElement: { value: { kind: 'PrimitiveVal', primitiveValue: String(value) }, changed: false }
    }))
  }
}

test('index rows that give the same label at the same array draw it once', async () => {
  const vite = await createTestServer()
  try {
    const { createIndexLabels } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/preprocessing.ts')
    const { parseIndexLabelSetting } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/index-processing.ts')
    const labels = (expressions: string[], variables: Record<string, number>) =>
      createIndexLabels([arrayBox(1, 3, 'numbers')], rootWithInts(variables), [], {
        parsedIndexLabelSettings: expressions.map(expression => parseIndexLabelSetting({ expression, isDetected: false }))
      }).map((label: { text: string, cellIndex: number }) => `${label.text}@${label.cellIndex}`)

    assert.deepEqual(labels(['numbers[i]', 'numbers[j]'], { i: 0, j: 0 }), ['i@0', 'j@0'], 'different variables at one cell')
    assert.deepEqual(labels(['numbers[i]', '[i]'], { i: 0 }), ['i@0'], 'named row and wildcard row')
    assert.deepEqual(labels(['numbers[i]', 'arr[i]', '[i]'], { i: 0 }), ['i@0'], 'setup of the issue screenshot')
  } finally {
    await vite.close()
  }
})

// JW-866: a variable that points to a row of a two-dimensional array, as in `int[] row = grid[1]`, draws its index
// labels above the grid's columns, where the column labels and the ghost labels of row accesses are.

/**
 * The boxes of `int[][] grid = {{1, 2, 3}, {4, 5, 6}}` with `int[] row = grid[1]`, in the order
 * `createArrayBoxesAndVariablePointers` builds them: the two row boxes, then the grid box. Every row's graph node
 * has grid's heap node (labeled `grid`) as parent; row 1 also has the variable `row`.
 */
function gridWithRowAlias () {
  const gridHeapNode = { label: 'grid', traceElement: { kind: 'HeapArray', id: 10 } }
  const rowBox = (rowIndex: number, id: number, variableParents: string[]) => ({
    kind: 'TwoDimArrayRowBox',
    traceElement: { kind: 'HeapArray', id },
    rowIndex,
    row: 0,
    cellWidth: 40,
    parentDimensions: [2, 3],
    parentDataStructureGraphNodes: [gridHeapNode, ...variableParents.map(label => ({ label, traceElement: { kind: 'Var' } }))],
    parentArrayBox: undefined as unknown
  })
  const rows = [rowBox(0, 11, []), rowBox(1, 12, ['row'])]
  const grid = {
    kind: 'TwoDimArrayBox',
    traceElement: { kind: 'HeapArray', id: 10 },
    dimensions: [2, 3],
    cellWidth: 40,
    parentDataStructureGraphNodes: [{ label: 'grid', traceElement: { kind: 'Var' } }],
    childDataStructureGraphNodes: rows
  }
  rows.forEach(row => { row.parentArrayBox = grid })
  return [...rows, grid]
}

test('a variable that points to a grid row labels the grid column', async () => {
  const vite = await createTestServer()
  try {
    const { createIndexLabels } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/preprocessing.ts')
    const { parseIndexLabelSetting } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/index-processing.ts')
    // `text@cell on box`, where the box is `grid` (row labels) or `row 0`/`row 1` (`row 0` holds the column labels)
    const labels = (expressions: string[], ghosts: { row: number, text: string, cellIndex: number }[] = []) => {
      const boxes = gridWithRowAlias()
      return createIndexLabels(
        boxes,
        rootWithInts({ i: 1, j: 2 }),
        ghosts.map(ghost => ({ arrayBox: boxes[ghost.row], text: ghost.text, cellIndex: ghost.cellIndex })),
        { parsedIndexLabelSettings: expressions.map(expression => parseIndexLabelSetting({ expression, isDetected: false })) }
      ).map((label: { text: string, cellIndex: number, isGhost: boolean, arrayBox: { kind: string, rowIndex?: number } }) =>
        `${label.text}@${label.cellIndex} on ${label.arrayBox.kind === 'TwoDimArrayBox' ? 'grid' : `row ${label.arrayBox.rowIndex}`}` +
        (label.isGhost ? ' (ghost)' : ''))
    }

    assert.deepEqual(labels(['row[j]']), ['j@2 on row 0'], 'the setup of the plan: j above column 2')
    assert.deepEqual(labels(['grid[i][i]', 'row[i]']), ['i@1 on grid', 'i@1 on row 0'], 'the setup of the issue: column label i drawn once')
    assert.deepEqual(labels(['grid[i]']), ['i@1 on grid'], 'grid[i] labels the grid row only')
    assert.deepEqual(labels(['[i]']), ['i@1 on grid'], 'a wildcard row labels the grid row only')
    assert.deepEqual(labels(['row[*][j]']), [], 'row has one dimension: nothing to draw')
    assert.deepEqual(labels(['row[j]'], [{ row: 1, text: 'j', cellIndex: 2 }]), ['j@2 on row 0'], 'the ghost of a row access joins the label')
    assert.deepEqual(labels([], [{ row: 1, text: 'j', cellIndex: 2 }]), ['j@2 on row 0 (ghost)'], 'a ghost of a row access alone')
  } finally {
    await vite.close()
  }
})

// JW-869: an `int[]` variable that is a row of a two-dimensional array is drawn once, inside the grid, whether it was
// declared before or after the two-dimensional array, and an index description never takes a column from a
// one-dimensional array.

/** Runs `run` with a stub `document`: Node has no DOM, so the Array View's text measurement falls back to the minimum. */
function withoutTextMeasurement<T> (run: () => T): T {
  ;(globalThis as any).document = { getElementById: () => null }
  try {
    return run()
  } finally {
    delete (globalThis as any).document
  }
}

/** A local variable of `main` as the backend sends it. */
function localVar (name: string, type: string, value: object) {
  return { kind: 'Var', name, type, value, class: 'HelloWorld', method: 'main(java.lang.String[])', changed: false }
}

/** A heap array as the backend sends it; `values` are numbers for `int[]` and heap ids for `int[][]`. */
function heapArray (id: number, type: string, values: number[]) {
  const elementType = type.slice(0, -2)
  return {
    kind: 'HeapArray',
    id,
    type,
    faked: false,
    elements: values.map((value, index) => ({
      kind: 'HeapArrayElementVar',
      arrayId: id,
      type: elementType,
      value: elementType === 'int'
        ? { kind: 'PrimitiveVal', primitiveValue: String(value), vizValue: String(value) }
        : { kind: 'ReferenceVal', reference: value },
      index,
      changed: false
    }))
  }
}

test('a row variable declared before its two-dimensional array is drawn once, inside the grid', async () => {
  const vite = await createTestServer()
  try {
    const { buildDataStructureGraph } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/dataStructureGraph.ts')
    const { createArrayBoxesAndVariablePointers, createIndexLabels } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/preprocessing.ts')
    const { parseIndexLabelSetting } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/index-processing.ts')

    // `int[] row = {4, 5, 6}; int[][] grid = {{1, 2, 3}, row}; int i = 1; int j = 2;` at line 7, declared in
    // `order`. Heap: row is array 1, grid is array 2, grid's row 0 is array 3.
    const arrayView = (order: 'row first' | 'grid first') => withoutTextMeasurement(() => {
      const row = localVar('row', 'int[]', { kind: 'ReferenceVal', reference: 1 })
      const grid = localVar('grid', 'int[][]', { kind: 'ReferenceVal', reference: 2 })
      const ints = [localVar('i', 'int', { kind: 'PrimitiveVal', primitiveValue: '1' }), localVar('j', 'int', { kind: 'PrimitiveVal', primitiveValue: '2' })]
      const heap = heapMap([heapArray(1, 'int[]', [4, 5, 6]), heapArray(2, 'int[][]', [3, 1]), heapArray(3, 'int[]', [1, 2, 3])])
      const { rootDataStructureGraphNode } = buildDataStructureGraph(
        [], [{ localVariables: [...(order === 'row first' ? [row, grid] : [grid, row]), ...ints] }], heap)
      const { arrayBoxes, variableToArrayPointers } =
        createArrayBoxesAndVariablePointers(rootDataStructureGraphNode, { showArgs: true, minCellWidth: 10 })
      const labels = createIndexLabels(arrayBoxes, rootDataStructureGraphNode, [], {
        parsedIndexLabelSettings: ['grid[i][i]', 'row[j]', '[i]'].map(expression => parseIndexLabelSetting({ expression, isDetected: false }))
      })
      const boxName = (box: { kind: string, rowIndex?: number }) =>
        box.kind === 'TwoDimArrayBox' ? 'grid' : box.kind === 'TwoDimArrayRowBox' ? `grid row ${box.rowIndex}` : `own array ${box.kind}`
      return {
        boxes: arrayBoxes.map(boxName),
        pointers: variableToArrayPointers.map((pointer: { name: string, row: number, targetArrayBox: { kind: string, rowIndex?: number } }) =>
          `${pointer.name} (line ${pointer.row}) -> ${boxName(pointer.targetArrayBox)}`),
        labels: labels.map((label: { text: string, cellIndex: number, arrayBox: { kind: string, rowIndex?: number } }) =>
          `${label.text}@${label.cellIndex} on ${boxName(label.arrayBox)}`)
      }
    })

    const rowFirst = arrayView('row first')
    assert.deepEqual(rowFirst.pointers, ['row (line 0) -> grid row 1', 'grid (line 1) -> grid'], 'row points into the grid and keeps its line above it')
    assert.deepEqual(rowFirst.boxes.slice().sort(), ['grid', 'grid row 0', 'grid row 1'], 'row is not drawn a second time')
    assert.deepEqual(rowFirst.labels, ['i@1 on grid', 'i@1 on grid row 0', 'j@2 on grid row 0'], 'the labels of the issue setup')

    const gridFirst = arrayView('grid first')
    assert.deepEqual(gridFirst.pointers, ['grid (line 0) -> grid', 'row (line 1) -> grid row 1'], 'grid first: unchanged')
    assert.deepEqual(gridFirst.labels, rowFirst.labels, 'the declaration order does not change the labels')
  } finally {
    await vite.close()
  }
})

test('the column of an index description is never taken from a one-dimensional array', async () => {
  const vite = await createTestServer()
  try {
    const { createIndexLabels } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/preprocessing.ts')
    const { parseIndexLabelSetting } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/index-processing.ts')
    // An `int[] grid` in another stack frame, shown while the Array View shows all frames, with its element nodes
    const oneDimGrid = {
      ...arrayBox(1, 3, 'grid'),
      childDataStructureGraphNodes: [0, 1, 2].map(index => ({ label: String(index), traceElement: { kind: 'HeapArrayElementVar', index }, childDataStructureGraphNodes: [] }))
    }
    const labels = withoutTextMeasurement(() => createIndexLabels([oneDimGrid], rootWithInts({ i: 1, j: 2 }), [], {
      parsedIndexLabelSettings: [parseIndexLabelSetting({ expression: 'grid[i][j]', isDetected: false })]
    })).map((label: { text: string, cellIndex: number }) => `${label.text}@${label.cellIndex}`)

    assert.deepEqual(labels, ['i@1'], 'only the row label; a one-dimensional array has no columns')
  } finally {
    await vite.close()
  }
})
