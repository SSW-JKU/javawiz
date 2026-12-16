import type { strict as StrictAssert } from 'node:assert'
import { heapMap } from './heapMap'
import { isDeepStrictEqual } from 'node:util'
import { createPinia, setActivePinia } from 'pinia'
import type {
  LoadedClass,
  LocalVar,
  ProcessedHeapArray,
  ProcessedHeapObject,
  ProcessedHeapString,
  ProcessedTraceState,
  StackFrame,
  StaticVar,
  Val
} from '@/dto/TraceState'
import type { HighlightInfo, HighlightReason, HoverInfo } from '@/hover/types'
import {
  createHoverArrayCell,
  createHoverClass,
  createHoverField,
  createHoverHeapObject,
  createHoverLocal,
  createHoverMethodCall,
  createHoverStatic,
  createHoverThisVar
} from '@/hover/hoverinfo-builder'
import { HeapVizTraceState } from '@/components/TheHeapVisualization/Types/HeapVizTraceState'
import { collectHoverTargets, hoverInfoForTarget } from '@/components/TheHeapVisualization/hover'
import {
  edgeIdentifier,
  heapArrayElementIdentifier,
  heapItemIdentifier,
  heapObjectFieldIdentifier,
  identifierFromSvgCellIdentifier,
  methodHeaderIdentifier,
  stackLocalIdentifier,
  staticFieldIdentifier,
  SVG_CELL_SUFFIXES,
  svgCellIdentifier
} from '@/identifiers/trace-identifiers'

function primitive (value: string): Val {
  return { kind: 'PrimitiveVal', primitiveValue: value, vizValue: value, title: undefined }
}

function reference (id: number): Val {
  return { kind: 'ReferenceVal', reference: id }
}

function staticField (clazz: string, name: string, type: string, value: Val): StaticVar {
  return { kind: 'Var', name, type, class: clazz, changed: false, value }
}

function loadedClass (clazz: string, staticFields: StaticVar[]): LoadedClass {
  return { kind: 'LoadedClass', class: clazz, staticFields, isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true }
}

function node (id: number, next: Val): ProcessedHeapObject {
  return {
    kind: 'HeapObject', id, type: 'Node', faked: false, loadedClass: undefined,
    fields: [
      { kind: 'Var', name: 'value', type: 'int', class: 'Node', heapObjectId: id, changed: false, value: primitive(String(id)) },
      { kind: 'Var', name: 'next', type: 'Node', class: 'Node', heapObjectId: id, changed: false, value: next }
    ]
  }
}

function local (clazz: string, method: string, name: string, type: string, value: Val): LocalVar {
  return { kind: 'Var', name, type, class: clazz, method: `${method}(...)`, changed: false, value }
}

/** A frame entered in the trace state `entryStateIndex`; together with its depth this identifies the call. */
function frame (clazz: string, method: string, localVariables: LocalVar[], entryStateIndex: number, thisReference?: number): StackFrame {
  return {
    kind: 'StackFrame',
    entryStateIndex,
    class: clazz,
    method,
    signature: '()V',
    displaySignature: `void ${method} ()`,
    displayText: `${clazz}.${method}()`,
    line: 1,
    internal: false,
    conditionValues: [],
    arrayAccessValues: [],
    localVariables,
    ...(thisReference === undefined ? {} : { this: { kind: 'ReferenceVal', reference: thisReference } })
  }
}

/**
 * Two classes with static fields (the second one has `_` in its name), `main` (frame 0) and a call of
 * `Node.visit` (frame 1) with `this`, two linked nodes, a reference array and a String whose `value`
 * field is shown. The stack lists `main` first, as frame 0.
 */
export function createProcessedState (): ProcessedTraceState {
  const stringClass: LoadedClass = { ...loadedClass('java.lang.String', []), isHeapTraversalStop: true, isJavaDataStructure: true }
  const classes = [
    loadedClass('A', [staticField('A', 'count', 'int', primitive('1')), staticField('A', 'head', 'Node', reference(10))]),
    loadedClass('My_Class', [staticField('My_Class', 'total', 'int', primitive('5'))]),
    stringClass
  ]
  const heap: (ProcessedHeapObject | ProcessedHeapArray | ProcessedHeapString)[] = [
    node(10, reference(11)),
    node(11, { kind: 'NullVal' }),
    {
      kind: 'HeapArray', id: 20, type: 'Node[]', faked: false, loadedClass: undefined,
      elements: [10, 11].map((id, index) => ({ kind: 'HeapArrayElementVar', arrayId: 20, index, type: 'Node', changed: false, value: reference(id) }))
    },
    {
      kind: 'HeapString', id: 22, type: 'java.lang.String', faked: false, loadedClass: stringClass, string: 'A', vizString: 'A',
      charArr: { kind: 'Var', name: 'value', type: 'byte[]', class: 'java.lang.String', heapObjectId: 22, changed: false, value: reference(23) }
    },
    {
      kind: 'HeapArray', id: 23, type: 'byte[]', faked: false, loadedClass: undefined,
      elements: [{ kind: 'HeapArrayElementVar', arrayId: 23, index: 0, type: 'byte', changed: false, value: primitive('65') }]
    }
  ]
  const main = frame('Example', 'main', [
    local('Example', 'main', 'nodes', 'Node[]', reference(20)),
    local('Example', 'main', 'text', 'java.lang.String', reference(22)),
    local('Example', 'main', 'i', 'int', primitive('0'))
  ], 0)
  // `visit` was entered in trace state 3.
  const visit = frame('Node', 'visit', [
    local('Node', 'visit', 'depth', 'int', primitive('1')),
    local('Node', 'visit', 'n', 'Node', reference(11))
  ], 3, 10)
  const stack = [main, visit]
  return {
    kind: 'ProcessedTraceState',
    localUri: '',
    line: 1,
    stateIndex: 0,
    heapBeforeExecution: heapMap(heap),
    stackBeforeExecution: stack,
    loadedClassesBeforeExecution: classes,
    heapAfterExecution: heapMap(heap),
    stackAfterExecution: stack,
    loadedClassesAfterExecution: classes
  }
}

/**
 * The hover info the Memory View sends when the mouse is over the element with id `cellIdentifier`,
 * computed the same way as the chart's mouse-move handler. Undefined when the element is not hoverable.
 */
function hoverInfoForCell (state: HeapVizTraceState, cellIdentifier: string): HoverInfo | undefined {
  const target = collectHoverTargets(state).get(identifierFromSvgCellIdentifier(cellIdentifier))
  return target ? hoverInfoForTarget(target) : undefined
}

const value = (record: string) => svgCellIdentifier(record, SVG_CELL_SUFFIXES.value)
const header = (record: string) => svgCellIdentifier(record, SVG_CELL_SUFFIXES.header)

export interface HoverTargetExpectation {
  readonly description: string
  /** The element id under the mouse. */
  readonly cell: string
  /** The one element the Memory View sends for this cell: the element directly under the mouse. */
  readonly hovered: HoverInfo | undefined
  /**
   * What the convention highlight rule derives from `hovered`, with reasons. The hovered element itself is not part of it.
   */
  readonly derived: HighlightInfo[]
}

/** A derived highlight. */
function highlight (element: HoverInfo, reason: HighlightReason): HighlightInfo {
  return { element, reason }
}

/** The hovered element and the derived highlights per element. Ids are built with the shared helpers, so they follow the identifier format. */
export function hoverTargetExpectations (): HoverTargetExpectation[] {
  return [
    {
      description: 'primitive local in main',
      cell: value(stackLocalIdentifier(0, { name: 'i' })),
      hovered: createHoverLocal('Example', 'main', 'i', -1, 0),
      derived: []
    },
    {
      description: 'reference local in main',
      cell: value(stackLocalIdentifier(0, { name: 'nodes' })),
      hovered: createHoverLocal('Example', 'main', 'nodes', 20, 0),
      derived: [highlight(createHoverHeapObject(20), 'target')]
    },
    {
      description: 'primitive local in a called method',
      cell: value(stackLocalIdentifier(1, { name: 'depth' })),
      hovered: createHoverLocal('Node', 'visit', 'depth', -1, 1),
      derived: []
    },
    {
      description: '`this` of a called method',
      cell: value(stackLocalIdentifier(1, { name: 'this' })),
      hovered: createHoverThisVar(1, 'this', 10),
      derived: [highlight(createHoverHeapObject(10), 'target')]
    },
    {
      description: 'primitive static of the first class',
      cell: value(staticFieldIdentifier({ class: 'A' }, { name: 'count' })),
      hovered: createHoverStatic('A', 'count', -1),
      derived: []
    },
    {
      description: 'reference static of the first class',
      cell: value(staticFieldIdentifier({ class: 'A' }, { name: 'head' })),
      hovered: createHoverStatic('A', 'head', 10),
      derived: [highlight(createHoverHeapObject(10), 'target')]
    },
    {
      description: 'static of a class whose name contains `_`',
      cell: value(staticFieldIdentifier({ class: 'My_Class' }, { name: 'total' })),
      hovered: createHoverStatic('My_Class', 'total', -1),
      derived: []
    },
    {
      description: 'reference field',
      cell: value(heapObjectFieldIdentifier({ id: 10 }, { name: 'next' })),
      hovered: createHoverField(10, 'next', 11),
      derived: [highlight(createHoverHeapObject(11), 'target')]
    },
    {
      description: 'null field',
      cell: value(heapObjectFieldIdentifier({ id: 11 }, { name: 'next' })),
      hovered: createHoverField(11, 'next', -1),
      derived: []
    },
    {
      description: 'reference array element',
      cell: value(heapArrayElementIdentifier({ arrayId: 20, index: 1 })),
      hovered: createHoverArrayCell(20, 1, 11),
      derived: [highlight(createHoverHeapObject(11), 'target')]
    },
    {
      description: 'object header with its fields and every reference to it',
      cell: header(heapItemIdentifier({ id: 11 })),
      hovered: createHoverHeapObject(11),
      derived: [
        highlight(createHoverField(11, 'value', -1), 'member'),
        highlight(createHoverField(11, 'next', -1), 'member'),
        highlight(createHoverLocal('Node', 'visit', 'n', 11, 1), 'referrer'),
        highlight(createHoverField(10, 'next', 11), 'referrer'),
        highlight(createHoverArrayCell(20, 1, 11), 'referrer')
      ]
    },
    {
      description: 'array header with its elements',
      cell: header(heapItemIdentifier({ id: 20 })),
      hovered: createHoverHeapObject(20),
      derived: [
        highlight(createHoverArrayCell(20, 0, 10), 'member'),
        highlight(createHoverArrayCell(20, 1, 11), 'member'),
        highlight(createHoverLocal('Example', 'main', 'nodes', 20, 0), 'referrer')
      ]
    },
    {
      description: 'value field of a String: the String itself',
      cell: value(heapObjectFieldIdentifier({ id: 22 }, { name: 'value' })),
      hovered: createHoverHeapObject(22),
      derived: [
        highlight(createHoverField(22, 'value', -1), 'member'),
        highlight(createHoverLocal('Example', 'main', 'text', 22, 0), 'referrer')
      ]
    },
    {
      description: 'method header: the call of that one frame (JW-822) with its `this` and locals',
      cell: methodHeaderIdentifier(1),
      hovered: createHoverMethodCall('Node', 'visit', 1, 3),
      derived: [
        highlight(createHoverThisVar(1, 'this', 10), 'member'),
        highlight(createHoverLocal('Node', 'visit', 'depth', -1, 1), 'member'),
        highlight(createHoverLocal('Node', 'visit', 'n', 11, 1), 'member')
      ]
    },
    {
      description: 'reference arrow (an edge, not a cell)',
      cell: edgeIdentifier(stackLocalIdentifier(1, { name: 'n' }), heapItemIdentifier({ id: 11 })),
      hovered: undefined,
      derived: []
    }
  ]
}

/** Checks that the Memory View sends exactly the element under the mouse for every kind of element. */
export function runHoverTargetAssertions (assert: typeof StrictAssert): void {
  setActivePinia(createPinia())
  const state = new HeapVizTraceState(createProcessedState())

  const expectations = [
    ...hoverTargetExpectations(),
    { description: 'class name above its statics', cell: header('class_A'), hovered: createHoverClass('A') }
  ]
  const failures: string[] = []
  for (const expectation of expectations) {
    try {
      const actual = hoverInfoForCell(state, expectation.cell)
      if (!isDeepStrictEqual(actual, expectation.hovered))
        failures.push(`${expectation.description} (${expectation.cell}): expected ${JSON.stringify(expectation.hovered)}, got ${JSON.stringify(actual)}`)
    } catch (error) {
      failures.push(`${expectation.description} (${expectation.cell}): threw ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  assert.deepEqual(failures, [], `hover infos that differ:\n${failures.join('\n')}`)
}
