import type { strict as StrictAssert } from 'node:assert'
import { Trace } from '@/debugger/Trace'
import type {
  HeapItem, InputBufferInfo, LoadedClass, LocalVar, MarbleDiagramDataCollection, ProcessedTraceState,
  StackFrame, StaticVar, TraceState, Val
} from '@/dto/TraceState'

/*
 * One user action (Step over across a call, Run to line across a loop) can move over many trace states.
 * The Memory View highlights what differs from the state shown before the action. These tests check
 * the comparison behind it, Trace.getTraceData(stateIndex, previousStateIndex), on synthetic states:
 *
 * S0, line 10: x = 1, text -> string 3 "a", numbers -> array 2 [0, 0], node -> object 1 { value = 0 }, flip = 0, Example.counter = 0
 * S1, line 11: x = 2, flip = 1
 * S2, line 12: numbers[1] = 5, node.value = 7, Example.counter = 3, flip = 0
 * S3, line 13: text -> new string 4 "ab"
 * S4, line 14: nothing changes
 */

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo',
  past: '',
  future: '',
  done: false,
  latestValue: '',
  latestMethod: '',
  traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = {
  kind: 'MarbleDiagramDataCollection',
  streams: []
}

function primitive (value: string): Val {
  return { kind: 'PrimitiveVal', title: undefined, vizValue: value, primitiveValue: value }
}

function reference (id: number): Val {
  return { kind: 'ReferenceVal', reference: id }
}

function local (method: string, name: string, type: string, value: Val): LocalVar {
  return { kind: 'Var', class: 'Example', method, name, type, value, changed: false }
}

function stackFrame (line: number, method: string, localVariables: LocalVar[]): StackFrame {
  return {
    kind: 'StackFrame',
    line,
    class: 'Example',
    method,
    signature: '()V',
    displaySignature: `${method}()`,
    localVariables,
    conditionValues: [],
    arrayAccessValues: [],
    internal: false,
    displayText: `Example.${method}()`
  }
}

function loadedClass (counter: string): LoadedClass {
  const staticVar: StaticVar = { kind: 'Var', class: 'Example', name: 'counter', type: 'int', value: primitive(counter), changed: false }
  return {
    kind: 'LoadedClass',
    class: 'Example',
    staticFields: [staticVar],
    isHeapTraversalStop: false,
    isJavaDataStructure: false,
    hasCollectedFields: true
  }
}

function traceState (line: number, stack: StackFrame[], heap: HeapItem[], counter: string): TraceState {
  return {
    kind: 'TraceState',
    sourceFileUri: 'Example.java',
    line,
    stack,
    heap,
    loadedClasses: [loadedClass(counter)],
    output: '',
    error: '',
    input: '',
    inputBufferInfo,
    stepProcessingTime: 0,
    timeSinceLastStep: 0,
    streamVisualizationData
  }
}

interface ShownValues { x: string, textId: number, numbers: [string, string], nodeValue: string, flip: string, counter: string }

function state (line: number, v: ShownValues): TraceState {
  const text = v.textId === 3 ? 'a' : 'ab'
  const heap: HeapItem[] = [
    {
      kind: 'HeapObject',
      id: 1,
      type: 'Node',
      faked: false,
      fields: [{ kind: 'Var', class: 'Node', name: 'value', type: 'int', value: primitive(v.nodeValue), changed: false, heapObjectId: 1 }]
    },
    {
      kind: 'HeapArray',
      id: 2,
      type: 'int[]',
      faked: false,
      elements: v.numbers.map((value, index) => ({ kind: 'HeapArrayElementVar', arrayId: 2, type: 'int', value: primitive(value), index, changed: false }))
    },
    {
      kind: 'HeapString',
      id: v.textId,
      type: 'String',
      faked: false,
      string: text,
      vizString: text,
      charArr: { kind: 'Var', class: 'String', name: 'value', type: 'char[]', value: primitive(text), changed: false }
    }
  ]
  const main = stackFrame(line, 'main', [
    local('main', 'x', 'int', primitive(v.x)),
    local('main', 'text', 'String', reference(v.textId)),
    local('main', 'numbers', 'int[]', reference(2)),
    local('main', 'node', 'Node', reference(1)),
    local('main', 'flip', 'int', primitive(v.flip))
  ])
  return traceState(line, [main], heap, v.counter)
}

function actionStates (): TraceState[] {
  const s0: ShownValues = { x: '1', textId: 3, numbers: ['0', '0'], nodeValue: '0', flip: '0', counter: '0' }
  const s1: ShownValues = { ...s0, x: '2', flip: '1' }
  const s2: ShownValues = { ...s1, numbers: ['0', '5'], nodeValue: '7', counter: '3', flip: '0' }
  const s3: ShownValues = { ...s2, textId: 4 }
  return [state(10, s0), state(11, s1), state(12, s2), state(13, s3), state(14, s3)]
}

function createTrace (): Trace {
  const trace = new Trace()
  trace.addTraceStates(actionStates())
  return trace
}

/**
 * The changed flag of every local, static, object field, array element, and string char array of a state,
 * keyed by a readable name, e.g. `x`, `Example.counter`, `node.value`, `numbers[1]`, `string 4`.
 */
function changedFlags (stack: StackFrame[], loadedClasses: LoadedClass[], heap: Iterable<HeapItem>): Record<string, boolean> {
  const flags: Record<string, boolean> = {}
  for (const frame of stack) {
    for (const v of frame.localVariables) flags[v.name] = v.changed
  }
  for (const clazz of loadedClasses) {
    for (const v of clazz.staticFields) flags[`${clazz.class}.${v.name}`] = v.changed
  }
  for (const item of heap) {
    switch (item.kind) {
      case 'HeapObject':
        for (const field of item.fields) flags[`node.${field.name}`] = field.changed
        break
      case 'HeapArray':
        for (const element of item.elements) flags[`numbers[${element.index}]`] = element.changed
        break
      case 'HeapString':
        flags[`string ${item.id}`] = item.charArr.changed
        break
    }
  }
  return flags
}

/** The flags the Memory View gets when it shows state `stateIndex` after having shown `previousStateIndex`. */
function shownChanges (trace: Trace, stateIndex: number, previousStateIndex: number): Record<string, boolean> {
  const processed: ProcessedTraceState | undefined = trace.getTraceData(stateIndex, previousStateIndex)?.processedTraceState
  if (!processed) throw new Error(`No processed state for ${previousStateIndex} -> ${stateIndex}`)
  return changedFlags(processed.stackAfterExecution, processed.loadedClassesAfterExecution, processed.heapAfterExecution.values())
}

/** All flags false; `textId` is the string that `text` refers to in the compared state. */
function nothingChanged (textId: number = 4): Record<string, boolean> {
  return {
    x: false,
    text: false,
    numbers: false,
    node: false,
    flip: false,
    'Example.counter': false,
    'node.value': false,
    'numbers[0]': false,
    'numbers[1]': false,
    [`string ${textId}`]: false
  }
}

/** Run to line from S0 to S4 highlights the changes of all crossed states, but not `flip`, which is back at 0. */
export async function runMultiStateActionAssertions (assert: typeof StrictAssert): Promise<void> {
  assert.deepEqual(shownChanges(createTrace(), 4, 0), {
    ...nothingChanged(),
    x: true,
    text: true,
    'Example.counter': true,
    'node.value': true,
    'numbers[1]': true,
    'string 4': true
  })
}

/** A single step from S1 to S2 highlights only what that step changed. */
export async function runSingleStepAssertions (assert: typeof StrictAssert): Promise<void> {
  assert.deepEqual(shownChanges(createTrace(), 2, 1), {
    ...nothingChanged(3),
    flip: true,
    'Example.counter': true,
    'node.value': true,
    'numbers[1]': true
  })
}

/** `flip` goes 0 -> 1 -> 0 between S0 and S2, so it is not highlighted; `x` is. */
export async function runChangedBackAssertions (assert: typeof StrictAssert): Promise<void> {
  const flags = shownChanges(createTrace(), 2, 0)
  assert.equal(flags.flip, false)
  assert.equal(flags.x, true)
}

/** Step into a method: the parameters of the new top frame are highlighted. */
export async function runEnterMethodAssertions (assert: typeof StrictAssert): Promise<void> {
  const [s0] = actionStates()
  const callee = stackFrame(20, 'twice', [local('twice', 'n', 'int', primitive('1'))])
  const s1 = traceState(20, [...structuredClone(s0.stack), callee], structuredClone(s0.heap), '0')
  const trace = new Trace()
  trace.addTraceStates([s0, s1])

  assert.equal(shownChanges(trace, 1, 0).n, true)
}

/**
 * Comparing across several states works on a copy: afterwards the per-step comparisons and the stored
 * trace state (used by the Tabular View, and by the Flowchart View when no state was shown before) still show
 * only each step's changes.
 */
export async function runPerStepFlagsKeptAssertions (assert: typeof StrictAssert): Promise<void> {
  const trace = createTrace()
  shownChanges(trace, 4, 0)

  // Read the stored state first: the later calls recompute its flags and would hide a change made by the call above.
  const stored = trace.getTraceState(4)!
  assert.deepEqual(changedFlags(stored.stack, stored.loadedClasses, stored.heap), nothingChanged(), 'stored S4 keeps its per-step flags')
  assert.deepEqual(shownChanges(trace, 4, 3), nothingChanged(), 'S3 -> S4 changes nothing')
  assert.deepEqual(shownChanges(trace, 3, 2), { ...nothingChanged(), text: true, 'string 4': true }, 'S2 -> S3 changes only text')
}

/** The ids of the heap items flagged as new, i.e. absent from the state shown before (JW-753). */
function newHeapItemIds (trace: Trace, stateIndex: number, previousStateIndex: number): number[] {
  const processed: ProcessedTraceState | undefined = trace.getTraceData(stateIndex, previousStateIndex)?.processedTraceState
  if (!processed) throw new Error(`No processed state for ${previousStateIndex} -> ${stateIndex}`)
  return [...processed.heapAfterExecution.values()]
    .filter(item => item.isNew)
    .map(item => item.id)
    .sort((a, b) => a - b)
}

/** String 4 is created in S3: it is new after S2 -> S3 and after S0 -> S4, but not after S3 -> S4. */
export async function runNewHeapItemAssertions (assert: typeof StrictAssert): Promise<void> {
  const trace = createTrace()
  assert.deepEqual(newHeapItemIds(trace, 3, 2), [4], 'S2 -> S3 creates string 4')
  assert.deepEqual(newHeapItemIds(trace, 4, 0), [4], 'S0 -> S4 crosses the creation of string 4')
  assert.deepEqual(newHeapItemIds(trace, 4, 3), [], 'S3 -> S4 creates nothing')
  assert.deepEqual(newHeapItemIds(trace, 2, 1), [], 'S1 -> S2 creates nothing')
}

/** The Flowchart View's shown values (Show variable values) as `name: displayValue` plus a `*` when drawn in red. */
function flowChartValues (trace: Trace, stateIndex: number, previousStateIndex: number | undefined): string[] {
  const data = trace.getTraceData(stateIndex, previousStateIndex)
  if (!data) throw new Error(`No trace data for state ${stateIndex}`)
  return [...data.flowChartOverlayLocals, ...data.flowChartOverlayStatics]
    .map(v => `${v.name}: ${v.displayValue}${v.changed ? ' *' : ''}`)
}

/**
 * The Flowchart View values highlight what differs from the state shown before the action, like the Memory View:
 * across several states, after the first step after Start, after a later single step, and at the first state.
 */
export async function runFlowChartOverlayAssertions (assert: typeof StrictAssert): Promise<void> {
  const trace = createTrace()
  assert.deepEqual({
    'Run to line S0 -> S4': flowChartValues(trace, 4, 0),
    'first step S0 -> S1': flowChartValues(trace, 1, 0),
    'single step S1 -> S2': flowChartValues(trace, 2, 1),
    'first state S0': flowChartValues(trace, 0, undefined)
  }, {
    'Run to line S0 -> S4': ['x: 2 *', 'text: "ab" *', 'numbers: int[]', 'node: Node', 'flip: 0', 'counter: 3 *'],
    'first step S0 -> S1': ['x: 2 *', 'text: "a"', 'numbers: int[]', 'node: Node', 'flip: 1 *', 'counter: 0'],
    'single step S1 -> S2': ['x: 2', 'text: "a"', 'numbers: int[]', 'node: Node', 'flip: 0 *', 'counter: 3 *'],
    // After Step back to the first state: nothing was shown before, so everything is new, as in the Memory View (JW-867).
    'first state S0': ['x: 1 *', 'text: "a" *', 'numbers: int[] *', 'node: Node *', 'flip: 0 *', 'counter: 0 *']
  })
}

/**
 * At the first state nothing was shown before, so the Flowchart View marks every value as changed, as the Memory View
 * does: right after Start (only S0 recorded) and after Step back to it (S0 to S4 recorded) alike (JW-867).
 */
export async function runFirstStateFlowChartAssertions (assert: typeof StrictAssert): Promise<void> {
  const afterStart = new Trace()
  afterStart.addTraceStates(actionStates().slice(0, 1))
  const allChanged = ['x: 1 *', 'text: "a" *', 'numbers: int[] *', 'node: Node *', 'flip: 0 *', 'counter: 0 *']
  assert.deepEqual({
    'right after Start': flowChartValues(afterStart, 0, undefined),
    'after Step back': flowChartValues(createTrace(), 0, undefined)
  }, {
    'right after Start': allChanged,
    'after Step back': allChanged
  })
}

/** The `changed` flag of every local and static of a stored trace state, e.g. `{ x: false, 'Example.counter': false }`. */
function storedFlags (state: TraceState): Record<string, boolean | undefined> {
  const flags: Record<string, boolean | undefined> = {}
  for (const v of state.stack.flatMap(frame => frame.localVariables)) flags[v.name] = v.changed
  for (const clazz of state.loadedClasses) {
    for (const v of clazz.staticFields) flags[`${clazz.class}.${v.name}`] = v.changed
  }
  return flags
}

/** The `changed` flag of every local and static after execution and the `isNew` flag of every heap item. */
function firstStateMarks (shown: ProcessedTraceState): Record<string, boolean | undefined> {
  const marks: Record<string, boolean | undefined> = {}
  for (const v of shown.stackAfterExecution.flatMap(frame => frame.localVariables)) marks[v.name] = v.changed
  for (const clazz of shown.loadedClassesAfterExecution) {
    for (const v of clazz.staticFields) marks[`${clazz.class}.${v.name}`] = v.changed
  }
  for (const item of shown.heapAfterExecution.values()) marks[`new ${item.id}`] = item.isNew
  return marks
}

const everythingNew = {
  x: true, text: true, numbers: true, node: true, flip: true, 'Example.counter': true, 'new 1': true, 'new 2': true, 'new 3': true
}
const storedUnchanged = { x: false, text: false, numbers: false, node: false, flip: false, 'Example.counter': false }

/**
 * At the first state nothing was shown before, so everything in it is new. The trace builds that processed state from a
 * copy of the stored first state, the same right after Start (one state recorded) and after Step back (several
 * recorded), and never writes to the stored state, so no view can see flags left over from earlier steps.
 */
export async function runFirstStateProcessedAssertions (assert: typeof StrictAssert): Promise<void> {
  const afterStart = new Trace()
  afterStart.addTraceStates(actionStates().slice(0, 1))
  const afterStepBack = createTrace()
  // Showing later states first must not change what the first state shows.
  afterStepBack.getTraceData(1, 0)
  afterStepBack.getTraceData(4, 1)

  const shownAfterStart = afterStart.getTraceData(0, undefined)?.processedTraceState
  const shownAfterStepBack = afterStepBack.getTraceData(0, undefined)?.processedTraceState
  assert.ok(shownAfterStart, 'right after Start, the first state has a processed state')
  assert.ok(shownAfterStepBack, 'after Step back, the first state has a processed state')
  assert.deepEqual({
    'right after Start': firstStateMarks(shownAfterStart),
    'after Step back': firstStateMarks(shownAfterStepBack)
  }, {
    'right after Start': everythingNew,
    'after Step back': everythingNew
  })
  assert.deepEqual({
    'right after Start': storedFlags(afterStart.trace[0]),
    'after Step back': storedFlags(afterStepBack.trace[0])
  }, {
    'right after Start': storedUnchanged,
    'after Step back': storedUnchanged
  }, 'the stored first state keeps its flags')
}

/**
 * The List View, Tree View, and Array View build their graph from the shown processed state, at the first state too:
 * every variable there counts as changed and every object as new, as in the Memory View.
 */
export async function runFirstStateDataStructureGraphAssertions (assert: typeof StrictAssert): Promise<void> {
  const { getDataStructureGraph } = await import('@/components/DataStructureVisualizations/utils')
  const trace = createTrace()
  const shown = trace.getTraceData(0, undefined)?.processedTraceState
  assert.ok(shown, 'the first state has a processed state')
  const { rootDataStructureGraphNode } = getDataStructureGraph(shown, false)

  const marks: Record<string, boolean | undefined> = {}
  const visited = new Set<unknown>()
  const visit = (node: typeof rootDataStructureGraphNode): void => {
    if (visited.has(node)) return
    visited.add(node)
    const element = node.traceElement as { kind?: string, name?: string, id?: number, changed?: boolean, isNew?: boolean } | undefined
    if (element?.kind === 'Var') marks[element.name!] = element.changed
    if (element?.kind === 'HeapObject' || element?.kind === 'HeapArray' || element?.kind === 'HeapString') marks[`new ${element.id}`] = element.isNew
    node.childDataStructureGraphNodes.forEach(visit)
  }
  visit(rootDataStructureGraphNode)
  assert.deepEqual(marks, {
    x: true, text: true, numbers: true, node: true, flip: true, counter: true, 'new 1': true, 'new 2': true, 'new 3': true,
    // Object fields stay unmarked: their object is already drawn as new.
    value: false
  })
}
