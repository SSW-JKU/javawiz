import type { strict as StrictAssert } from 'node:assert'
import { heapMap } from './heapMap'
import { runDot } from './graphviz.testSupport'
import { isDeepStrictEqual } from 'node:util'
import { createPinia, setActivePinia } from 'pinia'
import type { ComputedRef, ShallowRef } from 'vue'
import type {
  LoadedClass,
  LocalVar,
  ProcessedHeapArray,
  ProcessedHeapObject,
  ProcessedHeapString,
  ProcessedTraceState,
  StackFrame,
  Val
} from '@/dto/TraceState'
import type { HighlightInfo, HighlightReason, HoverInfo } from '@/hover/types'
import {
  createHoverClass,
  createHoverCondition,
  createHoverField,
  createHoverHeapObject,
  createHoverLine,
  createHoverLocal,
  createHoverMethod,
  createHoverMethodCall,
  createHoverStatic,
  createHoverThisVar
} from '@/hover/hoverinfo-builder'
import { HoverSynchronizer } from '@/hover/HoverSynchronizer'
import { HeapVizChart } from '@/components/TheHeapVisualization/HeapVizChart'
import { HeapVizTraceState } from '@/components/TheHeapVisualization/Types/HeapVizTraceState'
import { MemoryViewRenderContext } from '@/components/TheHeapVisualization/MemoryViewRenderContext'
import { collectHoverTargets, hoverInfoForTarget } from '@/components/TheHeapVisualization/hover'
import { identifierFromSvgCellIdentifier } from '@/identifiers/trace-identifiers'
import { type ReferenceHighlightSource, useSettingsStore } from '@/store/SettingsStore'

interface HeapVizChartInternals {
  readonly renderContext: MemoryViewRenderContext
  traceState: HeapVizTraceState
  readonly processedState: ShallowRef<ProcessedTraceState | undefined>
  readonly highlights: ComputedRef<readonly HighlightInfo[]>
  calculateNodeVisibility: () => void
}

/** An arrow of a hovered element. */
const HOVERED_EDGE_COLOR = '#eda167'
/** An arrow that is only highlighted: both ends are highlighted, but its source is not hovered. */
const HIGHLIGHT_EDGE_COLOR = '#6a9f65'
const HOVERED_BACKGROUND = '#fdd9b5'
// A hovered header uses the same light orange as a hovered cell; only the green has a darker header variant.
const HOVERED_HEADER_BACKGROUND = '#fdd9b5'
const HIGHLIGHT_BACKGROUND = '#e3eee2'
const HIGHLIGHT_HEADER_BACKGROUND = '#4e8149'

const nodeClass: LoadedClass = {
  kind: 'LoadedClass',
  class: 'Node',
  isHeapTraversalStop: false,
  isJavaDataStructure: false,
  hasCollectedFields: true,
  staticFields: [
    { kind: 'Var', name: 'head', type: 'Node', class: 'Node', changed: true, value: { kind: 'ReferenceVal', reference: 10 } },
    { kind: 'Var', name: 'count', type: 'int', class: 'Node', changed: false, value: primitive('2') }
  ]
}
const stringClass: LoadedClass = {
  kind: 'LoadedClass',
  class: 'java.lang.String',
  staticFields: [],
  isHeapTraversalStop: true,
  isJavaDataStructure: true,
  hasCollectedFields: true
}

function primitive (value: string): Val {
  return { kind: 'PrimitiveVal', primitiveValue: value, vizValue: value, title: undefined }
}

function reference (id: number): Val {
  return { kind: 'ReferenceVal', reference: id }
}

function node (id: number, value: string, next: Val): ProcessedHeapObject {
  return {
    kind: 'HeapObject', id, type: 'Node', faked: false, loadedClass: nodeClass,
    fields: [
      { kind: 'Var', name: 'value', type: 'int', class: 'Node', heapObjectId: id, changed: false, value: primitive(value) },
      { kind: 'Var', name: 'next', type: 'Node', class: 'Node', heapObjectId: id, changed: false, value: next }
    ]
  }
}

/** The backend names a local's method `visit(...)`, while its stack frame and every hover use `visit`. */
function local (method: string, name: string, type: string, value: Val): LocalVar {
  return { kind: 'Var', name, type, class: method === 'main' ? 'Example' : 'Node', method: `${method}(...)`, changed: false, value }
}

/** A frame entered in the trace state `entryStateIndex`; together with its depth this identifies the call. */
function frame (clazz: string, method: string, displayText: string, localVariables: LocalVar[], entryStateIndex: number, thisReference?: number): StackFrame {
  return {
    kind: 'StackFrame',
    entryStateIndex,
    class: clazz,
    method,
    signature: method === 'main' ? '([Ljava/lang/String;)V' : '()V',
    displaySignature: method === 'main' ? 'void main (String[] args)' : 'void visit (int depth)',
    displayText,
    line: 1,
    internal: false,
    conditionValues: [],
    arrayAccessValues: [],
    localVariables,
    ...(thisReference === undefined ? {} : { this: { kind: 'ReferenceVal', reference: thisReference } })
  }
}

/**
 * Statics, locals, `this`, a recursive method (`visit` in frames 1 and 2), a reference array,
 * a primitive array, a String, and two linked objects. Frame numbers follow the Memory View:
 * main is frame 0 and the innermost call has the highest number.
 */
function createProcessedTraceState (outerVisitTarget = 10): ProcessedTraceState {
  const heap: (ProcessedHeapObject | ProcessedHeapArray | ProcessedHeapString)[] = [
    node(10, '1', reference(11)),
    node(11, '2', reference(11)),
    {
      kind: 'HeapArray', id: 20, type: 'Node[]', faked: false, loadedClass: undefined,
      elements: [10, 11].map((id, index) => ({
        kind: 'HeapArrayElementVar', arrayId: 20, index, type: 'Node', changed: false, value: reference(id)
      }))
    },
    {
      kind: 'HeapArray', id: 21, type: 'int[]', faked: false, loadedClass: undefined,
      elements: ['3', '4'].map((value, index) => ({
        kind: 'HeapArrayElementVar', arrayId: 21, index, type: 'int', changed: false, value: primitive(value)
      }))
    },
    {
      kind: 'HeapString', id: 22, type: 'java.lang.String', faked: false, loadedClass: stringClass, string: 'A', vizString: 'A',
      charArr: { kind: 'Var', name: 'value', type: 'byte[]', class: 'java.lang.String', changed: false, value: reference(23) }
    },
    {
      kind: 'HeapArray', id: 23, type: 'byte[]', faked: false, loadedClass: undefined,
      elements: [{ kind: 'HeapArrayElementVar', arrayId: 23, index: 0, type: 'byte', changed: false, value: primitive('65') }]
    }
  ]
  const main = frame('Example', 'main', 'Example.main(String[])', [
    local('main', 'nodes', 'Node[]', reference(20)),
    local('main', 'numbers', 'int[]', reference(21)),
    local('main', 'text', 'java.lang.String', reference(22))
  ], 0)
  // The outer call of `visit` was entered in state 3, the inner one in state 5.
  const outerVisit = frame('Node', 'visit', 'Node.visit()', [
    local('visit', 'depth', 'int', primitive('2')),
    local('visit', 'n', 'Node', reference(outerVisitTarget))
  ], 3, 10)
  const innerVisit = frame('Node', 'visit', 'Node.visit()', [
    local('visit', 'depth', 'int', primitive('1')),
    local('visit', 'n', 'Node', reference(11))
  ], 5, 10)
  const stack = [main, outerVisit, innerVisit]
  return {
    kind: 'ProcessedTraceState',
    localUri: '',
    line: 1,
    stateIndex: 0,
    heapBeforeExecution: heapMap(heap),
    stackBeforeExecution: stack,
    loadedClassesBeforeExecution: [nodeClass, stringClass],
    heapAfterExecution: heapMap(heap),
    stackAfterExecution: stack,
    loadedClassesAfterExecution: [nodeClass, stringClass]
  }
}

interface Edge { readonly key: string, readonly attributes: string }

const INJECTED_ID = /\btitle="id=&quot;([^"&]+)&quot;/

function tableCells (dot: string): string[] {
  return Array.from(dot.matchAll(/<td\b[^>]*>/g), match => match[0])
}

function bgColor (cell: string): string | undefined {
  return /\bbgcolor="([^"]*)"/.exec(cell)?.[1]?.toLowerCase()
}

function edges (dot: string): Edge[] {
  // Edge statements are not always on their own line, so match each statement by its shape.
  return Array.from(dot.matchAll(/([^\s;{}]+):e -> (obj_\d+):heap_object_header:w \[([^\]]*)\]/g), match => ({
    key: `${match[1]} -> ${match[2]}`,
    attributes: match[3]
  }))
}

function isOrange (edge: Edge): boolean {
  return edge.attributes.includes(`color="${HOVERED_EDGE_COLOR}"`) && /penwidth="2(\.0)?"/.test(edge.attributes)
}

function isGreen (edge: Edge): boolean {
  return edge.attributes.includes(`color="${HIGHLIGHT_EDGE_COLOR}"`) && /penwidth="2(\.0)?"/.test(edge.attributes)
}

/** Resolves the hover sent by the chart's mousemove handler for the given cell. */
function hoverInfoForCell (internals: HeapVizChartInternals, cellIdentifier: string): HoverInfo | undefined {
  const target = collectHoverTargets(internals.traceState).get(identifierFromSvgCellIdentifier(cellIdentifier))
  return target ? hoverInfoForTarget(target) : undefined
}

interface HoverExpectation {
  /** The SVG cell under the mouse, or the hovered elements sent from another view. */
  readonly source: string | HoverInfo | readonly HoverInfo[]
  /** Every row or header whose cells must change color. */
  readonly highlightedRecords: readonly string[]
  /** Edges that must be drawn orange: the arrows of hovered variables, fields, and array elements. */
  readonly orangeEdges: readonly string[]
  /** Edges that must be drawn green: highlighted arrows whose source is not hovered. Every other edge keeps its normal style. */
  readonly greenEdges?: readonly string[]
  /** The compact String content shares its header's record but highlights independently. */
  readonly highlightStringContent?: boolean
  /** Orange cells from another view whose hover also names elements in the Memory View. */
  readonly hoveredCells?: readonly string[]
  /** Records whose every cell is orange because another view's hover names them. */
  readonly hoveredRecords?: readonly string[]
}

const node10Records = ['obj_10', 'obj_10-value', 'obj_10-next', 'static_Node_head', 'local_1_this', 'local_1_n', 'local_2_this', 'obj_20-0']
const node10Edges = [
  'roots:static_Node_head -> obj_10', 'roots:local_1_this -> obj_10', 'roots:local_1_n -> obj_10',
  'roots:local_2_this -> obj_10', 'obj_20:0 -> obj_10'
]
const firstVisitRecords = ['stackframe_1', 'local_1_this', 'local_1_depth', 'local_1_n']
const secondVisitRecords = ['stackframe_2', 'local_2_this', 'local_2_depth', 'local_2_n']

const HOVER_EXPECTATIONS: readonly HoverExpectation[] = [
  { source: 'local_1_depth--value', orangeEdges: [], highlightedRecords: ['local_1_depth'] },
  {
    source: 'local_1_n--value',
    orangeEdges: ['roots:local_1_n -> obj_10'],
    highlightedRecords: ['local_1_n', 'obj_10']
  },
  {
    source: 'local_0_nodes--value',
    orangeEdges: ['roots:local_0_nodes -> obj_20'],
    highlightedRecords: ['local_0_nodes', 'obj_20']
  },
  {
    source: 'local_0_text--value',
    orangeEdges: ['roots:local_0_text -> obj_22'],
    highlightedRecords: ['local_0_text', 'obj_22']
  },
  {
    // Both recursive frames use the same receiver. Only the first frame owns this row and edge.
    source: 'local_1_this--value',
    orangeEdges: ['roots:local_1_this -> obj_10'],
    highlightedRecords: ['local_1_this', 'obj_10']
  },
  {
    source: 'static_Node_head--value',
    orangeEdges: ['roots:static_Node_head -> obj_10'],
    highlightedRecords: ['static_Node_head', 'obj_10']
  },
  { source: 'obj_10-next--value', orangeEdges: ['obj_10:next -> obj_11'], highlightedRecords: ['obj_10-next', 'obj_11'] },
  { source: 'obj_20-0--value', orangeEdges: ['obj_20:0 -> obj_10'], highlightedRecords: ['obj_20-0', 'obj_10'] },
  { source: 'obj_10--header', orangeEdges: [], greenEdges: node10Edges, highlightedRecords: node10Records },
  {
    // The self-reference is an incoming arrow, just like the arrows from other rows.
    source: 'obj_11--header',
    orangeEdges: [],
    greenEdges: ['obj_10:next -> obj_11', 'obj_11:next -> obj_11', 'obj_20:1 -> obj_11', 'roots:local_2_n -> obj_11'],
    highlightedRecords: ['obj_11', 'obj_11-value', 'obj_11-next', 'obj_10-next', 'obj_20-1', 'local_2_n']
  },
  {
    source: 'obj_20--header',
    orangeEdges: [],
    greenEdges: ['roots:local_0_nodes -> obj_20'],
    highlightedRecords: ['obj_20', 'obj_20-0', 'obj_20-1', 'local_0_nodes']
  },
  { source: 'obj_21-1--value', orangeEdges: [], highlightedRecords: ['obj_21-1'] },
  {
    source: 'obj_22--header',
    orangeEdges: [],
    greenEdges: ['roots:local_0_text -> obj_22'],
    highlightedRecords: ['obj_22', 'local_0_text'],
    highlightStringContent: true
  },
  { source: 'stackframe_1--method', orangeEdges: [], highlightedRecords: firstVisitRecords },
  { source: 'class_Node--header', orangeEdges: [], highlightedRecords: ['class_Node', 'static_Node_head', 'static_Node_count'] },
  {
    // A Tabular View method header sends the call of its own frame: the inner `visit`, entered in state 5 at depth 2.
    source: createHoverMethodCall('Node', 'visit', 2, 5),
    orangeEdges: [],
    highlightedRecords: secondVisitRecords,
    hoveredCells: ['stackframe_2--method']
  },
  // A method call is identified by its entry state index and its depth, so it names exactly one frame:
  // the right depth with another entry state index (another call of `visit`, already returned) colors nothing,
  // and so does the right entry state index at another depth.
  { source: createHoverMethodCall('Node', 'visit', 2, 4), orangeEdges: [], highlightedRecords: [] },
  { source: createHoverMethodCall('Node', 'visit', 1, 5), orangeEdges: [], highlightedRecords: [] },
  {
    // A method without a frame (a future Flowchart View hover) colors no frame (JW-822).
    source: createHoverMethod('Node', 'visit'),
    orangeEdges: [],
    highlightedRecords: []
  },
  {
    // A Sequence Diagram View box, call arrow, or return arrow sends its call and the call's receiver: both are orange,
    // the frame's variables and the receiver's fields and referrers are green.
    source: [createHoverMethodCall('Node', 'visit', 1, 3), createHoverHeapObject(10)],
    orangeEdges: [],
    greenEdges: node10Edges,
    highlightedRecords: [...new Set([...node10Records, ...firstVisitRecords])],
    hoveredCells: ['stackframe_1--method', 'obj_10--header']
  },
  {
    // A call on a static lifeline sends the class as receiver.
    source: [createHoverMethodCall('Node', 'visit', 2, 5), createHoverClass('Node')],
    orangeEdges: [],
    highlightedRecords: ['class_Node', 'static_Node_head', 'static_Node_count', ...secondVisitRecords],
    hoveredCells: ['stackframe_2--method', 'class_Node--header']
  },
  {
    // A call that has returned (a return arrow): its frame is gone, so only the receiver is orange.
    source: [createHoverMethodCall('Node', 'visit', 3, 7), createHoverHeapObject(10)],
    orangeEdges: [],
    greenEdges: node10Edges,
    highlightedRecords: node10Records,
    hoveredCells: ['obj_10--header']
  },
  {
    // Several hovered elements at once, as a future Flowchart View hover on a line that uses two variables.
    source: [
      createHoverLine(6, 'file:///Example.java'),
      createHoverLocal('Node', 'visit', 'n', 10, 1),
      createHoverLocal('Node', 'visit', 'depth', -1, 1)
    ],
    orangeEdges: ['roots:local_1_n -> obj_10'],
    highlightedRecords: ['local_1_n', 'local_1_depth', 'obj_10'],
    hoveredRecords: ['local_1_n', 'local_1_depth']
  }
]

function recordOf (cellId: string): string {
  return identifierFromSvgCellIdentifier(cellId)
}

function isHeader (cell: string): boolean {
  return cell.endsWith('--header') || cell.endsWith('--method')
}

/** Chooses the approved color for an expected cell. The String header and content have separate roles. */
function expectedBackground (cell: string, expectation: HoverExpectation): string {
  const { source } = expectation
  const hovered = typeof source === 'string'
    ? (isHeader(source) ? cell === source : recordOf(cell) === recordOf(source))
    : expectation.hoveredCells?.includes(cell) || expectation.hoveredRecords?.includes(recordOf(cell))
  const header = isHeader(cell)
  return header
    ? (hovered ? HOVERED_HEADER_BACKGROUND : HIGHLIGHT_HEADER_BACKGROUND)
    : (hovered ? HOVERED_BACKGROUND : HIGHLIGHT_BACKGROUND)
}

function createHoverChart (showMemory: boolean, showDataStructureDetails = false) {
  setActivePinia(createPinia())
  const chart = new HeapVizChart()
  const internals = chart as unknown as HeapVizChartInternals
  internals.renderContext.setShowMemory(showMemory)
  internals.renderContext.setDataStructureVisibilitySettings({
    ...internals.renderContext.dataStructureVisibilitySettings,
    showDataStructureDetails
  })
  showTraceState(internals, createProcessedTraceState())
  return { chart, internals }
}

/** Shows `processedState` like the chart's trace watch does after a step. */
function showTraceState (internals: HeapVizChartInternals, processedState: ProcessedTraceState): void {
  internals.processedState.value = processedState
  internals.traceState = new HeapVizTraceState(processedState, internals.renderContext)
  internals.calculateNodeVisibility()
}

/** The hovered elements the chart's mouse move sends for a cell, or those another view sends. */
function hoveredElements (internals: HeapVizChartInternals, source: string | HoverInfo | readonly HoverInfo[]): HoverInfo[] {
  if (typeof source === 'string') {
    const hoverInfo = hoverInfoForCell(internals, source)
    return hoverInfo ? [hoverInfo] : []
  }
  return Array.isArray(source) ? [...source] : [source as HoverInfo]
}

/**
 * Renders the chart's real DOT once without hover and once per hover kind, and checks that
 * every cell and edge whose style depends on the hover can be found by its SVG id.
 */
export function runHoverCoverageAssertions (assert: typeof StrictAssert, showMemory: boolean): void {
  const { chart, internals } = createHoverChart(showMemory)

  const render = (hovered: readonly HoverInfo[] = []): string => {
    HoverSynchronizer.hover(hovered)
    return chart.render()
  }

  const baseline = render()
  const baselineCells = tableCells(baseline)
  const baselineEdges = edges(baseline)
  const graphviz = runDot(baseline, 'svg')
  assert.equal(graphviz.status, 0, graphviz.stderr)

  // Every edge the fixture draws, so a missing edge cannot hide a missing id.
  assert.deepEqual(baselineEdges.map(edge => edge.key).sort(), [
    'obj_10:next -> obj_11',
    'obj_11:next -> obj_11',
    'obj_20:0 -> obj_10',
    'obj_20:1 -> obj_11',
    'roots:local_0_nodes -> obj_20',
    'roots:local_0_numbers -> obj_21',
    'roots:local_0_text -> obj_22',
    'roots:local_1_n -> obj_10',
    'roots:local_1_this -> obj_10',
    'roots:local_2_n -> obj_11',
    'roots:local_2_this -> obj_10',
    'roots:static_Node_head -> obj_10'
  ])
  assert.ok(baselineEdges.every(edge => !isOrange(edge) && !isGreen(edge)), 'no edge is orange or green without hover')
  assert.match(baselineEdges.find(edge => edge.key === 'roots:static_Node_head -> obj_10')!.attributes, /color="red"/,
    'a changed reference is red without hover')

  const edgeIds = baselineEdges.map(edge => /\bid="([^"]+)"/.exec(edge.attributes)?.[1])
  baselineEdges.forEach((edge, index) => assert.ok(edgeIds[index], `edge ${edge.key} has an id`))
  assert.equal(new Set(edgeIds).size, edgeIds.length, 'edge ids are unique')
  // Graphviz writes a DOT edge id onto the edge's <g class="edge">, where recoloring looks it up.
  // It escapes characters such as `-` and `>` as XML entities, which the browser decodes again.
  const svgEdgeIds = new Set(Array.from(graphviz.stdout.matchAll(/<g id="([^"]+)" class="edge">/g), match => decodeXmlEntities(match[1])))
  for (const id of edgeIds)
    assert.ok(svgEdgeIds.has(id!), `SVG contains edge ${id}; found ${[...svgEdgeIds].join(', ')}`)

  // Report all affected cells and arrows together so the baseline shows each behavioral gap.
  const failures: string[] = []
  const expectations = showMemory
    ? [
      ...HOVER_EXPECTATIONS,
      { source: 'obj_20-0--bytes', orangeEdges: ['obj_20:0 -> obj_10'], highlightedRecords: ['obj_20-0', 'obj_10'] },
      { source: 'obj_21-1--bytes', orangeEdges: [], highlightedRecords: ['obj_21-1'] }
    ]
    : HOVER_EXPECTATIONS
  for (const expectation of expectations) {
    const { source } = expectation
    const label = typeof source === 'string' ? source : JSON.stringify(source)
    const hoveredInfos = hoveredElements(internals, source)
    if (hoveredInfos.length === 0)
      failures.push(`${label}: no hover target`)
    const hovered = render(hoveredInfos)

    const hoveredCells = tableCells(hovered)
    assert.equal(hoveredCells.length, baselineCells.length, `${label}: keeps the table layout`)
    const expectedRecords = new Set(expectation.highlightedRecords)
    const changedCellIds = new Set<string>()
    hoveredCells.forEach((cell, index) => {
      const baselineColor = bgColor(baselineCells[index])
      const actualColor = bgColor(cell)
      const id = INJECTED_ID.exec(cell)?.[1]
      assert.equal(INJECTED_ID.exec(baselineCells[index])?.[1], id, `${label}: the cell keeps its id`)
      if (!id) {
        if (actualColor !== baselineColor)
          failures.push(`${label}: a cell without an SVG id changed color: ${cell}`)
        return
      }
      if (actualColor !== baselineColor)
        changedCellIds.add(id)
      const expectedHighlight = id === 'obj_22--value'
        ? expectation.highlightStringContent
        : expectedRecords.has(recordOf(id))
      const expectedColor = expectedHighlight ? expectedBackground(id, expectation) : baselineColor
      if (actualColor !== expectedColor)
        failures.push(`${label}: ${id} has ${actualColor}, expected ${expectedColor}`)
    })
    for (const id of [...(typeof source === 'string' ? [source] : []), ...(expectation.highlightStringContent ? ['obj_22--value'] : [])]) {
      if (!changedCellIds.has(id))
        failures.push(`${label}: expected ${id} to change color`)
    }
    const changedRecords = new Set([...changedCellIds].map(recordOf))
    const missing = [...expectedRecords].filter(record => !changedRecords.has(record))
    const unexpected = [...changedRecords].filter(record => !expectedRecords.has(record))
    if (missing.length || unexpected.length)
      failures.push(`${label}: missing records [${missing.join(', ')}], unexpected records [${unexpected.join(', ')}]`)

    const hoveredEdges = edges(hovered)
    assert.deepEqual(hoveredEdges.map(edge => edge.key), baselineEdges.map(edge => edge.key), `${label}: keeps the edges`)
    const orange = new Set(hoveredEdges.filter(isOrange).map(edge => edge.key))
    const green = new Set(hoveredEdges.filter(isGreen).map(edge => edge.key))
    for (const [color, actual, expected] of [
      ['orange', orange, new Set(expectation.orangeEdges)],
      ['green', green, new Set(expectation.greenEdges ?? [])]
    ] as const) {
      const missingEdges = [...expected].filter(edge => !actual.has(edge))
      const unexpectedEdges = [...actual].filter(edge => !expected.has(edge))
      if (missingEdges.length || unexpectedEdges.length)
        failures.push(`${label}: missing ${color} edges [${missingEdges.join(', ')}], unexpected ${color} edges [${unexpectedEdges.join(', ')}]`)
    }
    hoveredEdges.forEach((edge, index) => {
      if (edge.attributes !== baselineEdges[index].attributes)
        assert.equal(/\bid="([^"]+)"/.exec(edge.attributes)?.[1], edgeIds[index], `${label}: ${edge.key} keeps its id`)
      if (!orange.has(edge.key) && !green.has(edge.key) && !expectation.orangeEdges.includes(edge.key) && !expectation.greenEdges?.includes(edge.key))
        assert.equal(edge.attributes, baselineEdges[index].attributes, `${label}: ${edge.key} keeps its normal style`)
    })
  }

  // Moving the mouse away restores the original DOT, including the red changed edge.
  assert.equal(render(), baseline)
  assert.equal(failures.length, 0, failures.join('\n'))
}

/** True when `highlights` contains `element` with `reason`. */
function hasHighlight (highlights: readonly HighlightInfo[], element: HoverInfo, reason: HighlightReason): boolean {
  return highlights.some(highlight => highlight.reason === reason && isDeepStrictEqual(highlight.element, element))
}

/**
 * Hovered elements the Memory View does not show stay hovered, and every derived highlight says why it is
 * highlighted. The highlights are read from the chart, the same list its cells are colored from.
 */
export function runHighlightReasonAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false)
  const baseline = chart.render()
  try {
    for (const hovered of [
      createHoverLine(6, 'file:///Example.java'),
      createHoverCondition('Node', 'depth > 0'),
      createHoverMethodCall('Node', 'print', 3, 7),
      createHoverMethod('Node', 'visit')
    ]) {
      HoverSynchronizer.hover([hovered])
      assert.deepEqual(internals.highlights.value, [{ element: hovered, reason: 'hovered' }],
        `${hovered.kind}: stays hovered and derives nothing in the Memory View`)
      assert.equal(chart.render(), baseline, `${hovered.kind}: colors nothing in the Memory View`)
    }

    const failures: string[] = []
    const expectReasons = (label: string, hovered: HoverInfo[], expected: [HoverInfo, HighlightReason][]) => {
      HoverSynchronizer.hover(hovered)
      const highlights = internals.highlights.value
      for (const element of hovered) {
        if (highlights.filter(highlight => highlight.reason === 'hovered' && isDeepStrictEqual(highlight.element, element)).length !== 1)
          failures.push(`${label}: ${JSON.stringify(element)} is not highlighted exactly once as hovered`)
      }
      for (const [element, reason] of expected) {
        if (!hasHighlight(highlights, element, reason))
          failures.push(`${label}: missing ${reason} ${JSON.stringify(element)} in ${JSON.stringify(highlights)}`)
      }
    }
    expectReasons('local_1_n--value', hoveredElements(internals, 'local_1_n--value'), [
      [createHoverHeapObject(10), 'target']
    ])
    expectReasons('obj_10--header', hoveredElements(internals, 'obj_10--header'), [
      [createHoverField(10, 'value', -1), 'member'],
      [createHoverField(10, 'next', 11), 'member'],
      [createHoverStatic('Node', 'head', 10), 'referrer'],
      [createHoverLocal('Node', 'visit', 'n', 10, 1), 'referrer']
    ])
    expectReasons('stackframe_1--method', hoveredElements(internals, 'stackframe_1--method'), [
      [createHoverThisVar(1, 'this', 10), 'member'],
      [createHoverLocal('Node', 'visit', 'depth', -1, 1), 'member'],
      [createHoverLocal('Node', 'visit', 'n', 10, 1), 'member']
    ])
    expectReasons('class_Node--header', hoveredElements(internals, 'class_Node--header'), [
      [createHoverStatic('Node', 'head', 10), 'member'],
      [createHoverStatic('Node', 'count', -1), 'member']
    ])
    expectReasons('Sequence Diagram View call and receiver', [createHoverMethodCall('Node', 'visit', 1, 3), createHoverHeapObject(10)], [
      [createHoverField(10, 'next', 11), 'member'],
      [createHoverStatic('Node', 'head', 10), 'referrer'],
      [createHoverLocal('Node', 'visit', 'n', 10, 1), 'member']
    ])
    expectReasons('frame 2 method call', [createHoverMethodCall('Node', 'visit', 2, 5)], [
      [createHoverLocal('Node', 'visit', 'n', 11, 2), 'member']
    ])
    assert.deepEqual(failures, [], failures.join('\n'))
  } finally {
    HoverSynchronizer.clear()
  }
}

/** A step taken while the mouse rests on an object header updates the highlights without a new hover. */
export function runStaleHighlightAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false)
  const colorOf = (dot: string, id: string) => bgColor(tableCells(dot).find(cell => INJECTED_ID.exec(cell)?.[1] === id)!)
  try {
    HoverSynchronizer.hover(hoveredElements(internals, 'obj_10--header'))
    assert.equal(colorOf(chart.render(), 'local_1_n--value'), HIGHLIGHT_BACKGROUND, 'local n of frame 1 points to the hovered object')

    // The next step: local n of frame 1 now points to object 11. The mouse has not moved.
    showTraceState(internals, createProcessedTraceState(11))
    assert.ok(!hasHighlight(internals.highlights.value, createHoverLocal('Node', 'visit', 'n', 11, 1), 'referrer'))
    assert.notEqual(colorOf(chart.render(), 'local_1_n--value'), HIGHLIGHT_BACKGROUND,
      'local n of frame 1 no longer points to the hovered object, so it is no longer highlighted')
  } finally {
    HoverSynchronizer.clear()
  }
}

/** A visible String backing field and its incoming arrow follow the same rule as other reference fields. */
export function runDetailedStringHoverAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false, true)
  const baseline = chart.render()
  const backingEdge = 'obj_22:value -> obj_23'
  assert.ok(edges(baseline).some(edge => edge.key === backingEdge), 'the detailed String draws its backing arrow')

  HoverSynchronizer.hover(hoveredElements(internals, 'obj_23--header'))
  const dot = chart.render()
  const backingField = tableCells(dot).find(cell => INJECTED_ID.exec(cell)?.[1] === 'obj_22-value--typeandname')
  assert.ok(backingField, 'the detailed String draws its backing field')
  assert.deepEqual({
    backingField: bgColor(backingField),
    greenEdges: edges(dot).filter(isGreen)
      .map(edge => edge.key)
  }, {
    backingField: HIGHLIGHT_BACKGROUND,
    greenEdges: [backingEdge]
  }, 'hovering the backing array highlights the visible field and the arrow pointing to it in green')

  HoverSynchronizer.hover(hoveredElements(internals, 'obj_22-value--typeandname'))
  const fieldHoverDot = chart.render()
  const fieldHoverColors = new Map(tableCells(fieldHoverDot).map(cell => [INJECTED_ID.exec(cell)?.[1], bgColor(cell)]))
  assert.equal(fieldHoverColors.get('obj_22-value--typeandname'), HOVERED_BACKGROUND)
  assert.equal(fieldHoverColors.get('obj_23--header'), HIGHLIGHT_HEADER_BACKGROUND)
  assert.equal(fieldHoverColors.get('obj_22--header'), fieldHoverColors.get('obj_20--header'))
  assert.deepEqual(edges(fieldHoverDot).filter(isOrange)
    .map(edge => edge.key), [backingEdge])
}

function decodeXmlEntities (value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
}

/**
 * The "Full Object" hover setting: the object a hovered variable points to is highlighted with all its rows,
 * the arrows out of it stay normal, and switching the setting while the mouse rests updates the colors.
 */
export function runFullObjectAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false)
  const settings = useSettingsStore()
  const baseline = chart.render()
  const baselineCells = tableCells(baseline)
  const changedRecords = (dot: string) => [...new Set(tableCells(dot)
    .filter((cell, index) => bgColor(cell) !== bgColor(baselineCells[index]))
    .map(cell => INJECTED_ID.exec(cell)?.[1])
    .filter((id): id is string => id !== undefined)
    .map(recordOf))].sort()
  try {
    HoverSynchronizer.hover(hoveredElements(internals, 'local_1_n--value'))
    assert.deepEqual(changedRecords(chart.render()), ['local_1_n', 'obj_10'], 'Header: only the header of the object n points to')

    // The mouse stays on n; only the setting changes.
    settings.hover = { ...settings.hover, referencedObjectExtent: 'fullObject' }
    const full = chart.render()
    assert.deepEqual(changedRecords(full), ['local_1_n', 'obj_10', 'obj_10-next', 'obj_10-value'], 'Full Object: the object with all its rows')
    const fullEdges = edges(full)
    const keys = (selected: Edge[]) => selected.map(edge => edge.key)
    assert.deepEqual(keys(fullEdges.filter(isOrange)), ['roots:local_1_n -> obj_10'], 'only the arrow of n is orange')
    assert.deepEqual(keys(fullEdges.filter(isGreen)), [], 'the arrow out of the object stays normal')
    for (const field of [createHoverField(10, 'value', -1), createHoverField(10, 'next', 11)])
      assert.ok(hasHighlight(internals.highlights.value, field, 'target'), `${field.name} has the object's reason target`)
  } finally {
    HoverSynchronizer.clear()
  }
}

/**
 * The "Transitive" hover setting: from the object a hovered variable points to, every reachable object and the
 * reference rows on the way are highlighted, so the arrows between them turn green. Node 11 points to itself.
 */
export function runTransitiveAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false)
  const settings = useSettingsStore()
  const baseline = chart.render()
  const baselineCells = tableCells(baseline)
  const changedRecords = (dot: string) => [...new Set(tableCells(dot)
    .filter((cell, index) => bgColor(cell) !== bgColor(baselineCells[index]))
    .map(cell => INJECTED_ID.exec(cell)?.[1])
    .filter((id): id is string => id !== undefined)
    .map(recordOf))].sort()
  const keys = (selected: Edge[]) => selected.map(edge => edge.key).sort()
  try {
    HoverSynchronizer.hover(hoveredElements(internals, 'local_1_n--value'))
    assert.deepEqual(changedRecords(chart.render()), ['local_1_n', 'obj_10'], 'Directly Pointed: only the object n points to')

    // The mouse stays on n; only the setting changes.
    settings.hover = { ...settings.hover, referencedObjectScope: 'transitive' }
    const transitive = chart.render()
    assert.deepEqual(changedRecords(transitive), ['local_1_n', 'obj_10', 'obj_10-next', 'obj_11', 'obj_11-next'],
      'Transitive: node 11 and the next rows on the way')
    const transitiveEdges = edges(transitive)
    assert.deepEqual(keys(transitiveEdges.filter(isOrange)), ['roots:local_1_n -> obj_10'], 'only the arrow of n is orange')
    assert.deepEqual(keys(transitiveEdges.filter(isGreen)), ['obj_10:next -> obj_11', 'obj_11:next -> obj_11'],
      'the arrows on the way are green')
    for (const element of [createHoverHeapObject(11), createHoverField(10, 'next', 11)])
      assert.ok(hasHighlight(internals.highlights.value, element, 'reachable'), `${JSON.stringify(element)} has reason reachable`)
  } finally {
    HoverSynchronizer.clear()
  }
}


/**
 * The hover setting "Which things should highlight referenced objects?": each hovered element highlights the objects
 * its variables point to only when its kind is checked. Arrows from highlighted (not hovered) variables are green; the
 * arrow of a hovered variable is colored only when its object is highlighted. Switching the setting while the mouse
 * rests updates the colors.
 */
export function runReferenceHighlightSourceAssertions (assert: typeof StrictAssert): void {
  const { chart, internals } = createHoverChart(false)
  const settings = useSettingsStore()
  const baseline = chart.render()
  const baselineCells = tableCells(baseline)
  const changedRecords = (dot: string) => [...new Set(tableCells(dot)
    .filter((cell, index) => bgColor(cell) !== bgColor(baselineCells[index]))
    .map(cell => INJECTED_ID.exec(cell)?.[1])
    .filter((id): id is string => id !== undefined)
    .map(recordOf))].sort()
  const keys = (selected: Edge[]) => selected.map(edge => edge.key).sort()
  const choose = (sources: ReferenceHighlightSource[]) => { settings.hover = { ...settings.hover, referenceHighlightSources: sources } }
  try {
    choose([])
    HoverSynchronizer.hover(hoveredElements(internals, 'local_1_n--value'))
    const none = chart.render()
    assert.deepEqual(changedRecords(none), ['local_1_n'], 'nothing checked: a hovered variable highlights only its row')
    assert.deepEqual(keys(edges(none).filter(isOrange)), [], 'nothing checked: the arrow of the hovered variable stays normal')
    assert.deepEqual(keys(edges(none).filter(isGreen)), [], 'nothing checked: no green arrow')

    choose(['variables'])
    HoverSynchronizer.hover(hoveredElements(internals, 'obj_10--header'))
    assert.ok(!changedRecords(chart.render()).includes('obj_11'), 'Variables and Fields: a hovered object does not highlight node 11')
    // The mouse stays on the object; only the setting changes.
    choose(['objects'])
    const objects = chart.render()
    assert.ok(changedRecords(objects).includes('obj_11'), 'Objects: node 11, which the hovered object points to, is highlighted')
    assert.ok(keys(edges(objects).filter(isGreen)).includes('obj_10:next -> obj_11'), 'Objects: the arrow of next is green')
    assert.deepEqual(keys(edges(objects).filter(isOrange)), [], 'Objects: no orange arrow, because no variable is hovered')

    choose(['variables'])
    HoverSynchronizer.hover(hoveredElements(internals, 'stackframe_1--method'))
    assert.deepEqual(keys(edges(chart.render()).filter(isGreen)), [], 'Variables and Fields: a hovered method highlights no arrow')
    choose(['methods'])
    const methods = chart.render()
    assert.ok(changedRecords(methods).includes('obj_10'), 'Methods: the object this and n point to is highlighted')
    assert.deepEqual(keys(edges(methods).filter(isGreen)), ['roots:local_1_n -> obj_10', 'roots:local_1_this -> obj_10'],
      'Methods: the arrows of the frame\'s variables are green, of frame 1 only')
    assert.deepEqual(keys(edges(methods).filter(isOrange)), [], 'Methods: no orange arrow')

    choose(['classes'])
    HoverSynchronizer.hover(hoveredElements(internals, 'class_Node--header'))
    const classes = chart.render()
    assert.ok(changedRecords(classes).includes('obj_10'), 'Static Classes: the object Node.head points to is highlighted')
    assert.deepEqual(keys(edges(classes).filter(isGreen)), ['roots:static_Node_head -> obj_10'], 'Static Classes: the arrow of head is green')
  } finally {
    HoverSynchronizer.clear()
    choose(['variables'])
  }
}
