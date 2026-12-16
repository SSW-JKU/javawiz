import type { strict as StrictAssert } from 'node:assert'
import { heapMap } from './heapMap'
import type { LocalVar, ProcessedHeapObject, ProcessedTraceState, StackFrame, Val } from '@/dto/TraceState'
import type { HighlightInfo, HighlightReason, HoverInfo } from '@/hover/types'
import {
  createHoverArrayCell,
  createHoverClass,
  createHoverCondition,
  createHoverField,
  createHoverHeapObject,
  createHoverLocal,
  createHoverMethod,
  createHoverMethodCall,
  createHoverStatic,
  createHoverThisVar
} from '@/hover/hoverinfo-builder'
import { highlightsByConvention, reachableObjectIds } from '@/hover/conventionHighlightRule'
import { DEFAULT_SETTINGS, type HoverSettings, type ReferenceHighlightSource } from '@/store/SettingsStore'
import { createProcessedState, hoverTargetExpectations } from './memoryViewHoverTargets.testSupport'

/** A highlight as JSON with sorted keys, so two highlights compare equal regardless of the order their keys were written in. */
function canonical (highlight: HighlightInfo): string {
  const element = JSON.stringify(highlight.element, Object.keys(highlight.element).sort())
  return `${highlight.reason}:${element}`
}

/** A derived highlight. */
function highlight (element: HoverInfo, reason: HighlightReason): HighlightInfo {
  return { element, reason }
}

interface DerivedExpectation {
  readonly description: string
  /** The elements directly under the mouse. */
  readonly hovered: readonly HoverInfo[]
  readonly state: ProcessedTraceState | undefined
  /** What the convention rule derives from `hovered`, in any order, without the hovered elements themselves. */
  readonly derived: readonly HighlightInfo[]
  /** The hover settings to derive with; the defaults when absent. */
  readonly settings?: HoverSettings
}

/** The highlights every view derives for an element of the Memory View. */
function memoryViewExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  return hoverTargetExpectations()
    .filter(expectation => expectation.hovered !== undefined)
    .map(expectation => ({
      description: `Memory View: ${expectation.description}`,
      hovered: [expectation.hovered!],
      state,
      derived: expectation.derived
    }))
}

/**
 * Hovers that start in other views, on the same fixture as the Memory View expectations. Node 10 is referenced by
 * the static `A.head`, by `this` of `Node.visit` (frame 1), and by element 0 of the array 20; its fields are `value`
 * and `next` (pointing to node 11). `Node.visit` runs in frame 1, entered in trace state 3.
 */
function otherViewExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  const node10Derived = [
    highlight(createHoverField(10, 'value', -1), 'member'),
    highlight(createHoverField(10, 'next', 11), 'member'),
    ...[createHoverStatic('A', 'head', 10), createHoverThisVar(1, 'this', 10), createHoverArrayCell(20, 0, 10)]
      .map(element => highlight(element, 'referrer'))
  ]
  const visitVariables = [
    createHoverThisVar(1, 'this', 10),
    createHoverLocal('Node', 'visit', 'depth', -1, 1),
    createHoverLocal('Node', 'visit', 'n', 11, 1)
  ].map(element => highlight(element, 'member'))
  const staticsOfA = [createHoverStatic('A', 'count', -1), createHoverStatic('A', 'head', 10)].map(element => highlight(element, 'member'))
  // A Sequence Diagram View box, call arrow, or return arrow sends its method call and the call's receiver:
  // the object of `this`, or the class for a static method. A box that stands for no call sends only its lifeline's object.
  const visitCall = createHoverMethodCall('Node', 'visit', 1, 3)
  // Entered in state 2, so not the call that runs in frame 1 (entered in state 3): it is not on the stack.
  const constructorCall = createHoverMethodCall('Node', '<init>', 1, 2)
  const staticCall = createHoverMethodCall('A', 'reset', 1, 9)
  const tabularRow: HoverInfo = { kind: 'Line', lineNr: 5, localUri: 'file:///HoverExample.java', stateIndex: 3 }
  return [
    {
      description: 'List View node: its fields and every variable, field, and array element pointing to it',
      hovered: [createHoverHeapObject(10)],
      state,
      derived: node10Derived
    },
    {
      description: 'List View field pointer: the node it points to',
      hovered: [createHoverField(10, 'next', 11)],
      state,
      derived: [highlight(createHoverHeapObject(11), 'target')]
    },
    {
      description: 'Tabular View variable header: the object it points to',
      hovered: [createHoverLocal('Example', 'main', 'nodes', 20)],
      state,
      derived: [highlight(createHoverHeapObject(20), 'target')]
    },
    {
      description: 'Tabular View condition header: nothing derived',
      hovered: [createHoverCondition('Example', 'i < 2')],
      state,
      derived: []
    },
    {
      description: 'Tabular View row: nothing derived, the row\'s changed column is the Tabular View\'s own rule',
      hovered: [tabularRow],
      state,
      derived: []
    },
    {
      description: 'Sequence Diagram View call on an object (box, call arrow, or return arrow): the call\'s variables, and the receiver\'s fields and referrers',
      hovered: [visitCall, createHoverHeapObject(10)],
      state,
      derived: [...visitVariables, ...node10Derived]
    },
    {
      description: 'Sequence Diagram View constructor arrow of a call that is no longer on the stack: only the new object\'s highlights',
      hovered: [constructorCall, createHoverHeapObject(10)],
      state,
      derived: node10Derived
    },
    {
      description: 'Sequence Diagram View call on a class: the class\'s statics (the call is not on the stack)',
      hovered: [staticCall, createHoverClass('A')],
      state,
      derived: staticsOfA
    },
    {
      description: 'Sequence Diagram View box without a call: its lifeline object\'s fields and referrers',
      hovered: [createHoverHeapObject(10)],
      state,
      derived: node10Derived
    },
    {
      description: 'Tabular View method header: `this` and the locals of that one frame',
      hovered: [visitCall],
      state,
      derived: visitVariables
    },
    {
      description: 'a method without a frame (future Flowchart View): nothing derived',
      hovered: [createHoverMethod('Node', 'visit')],
      state,
      derived: []
    },
    {
      description: 'Sequence Diagram View static lifeline: the class\'s statics',
      hovered: [createHoverClass('A')],
      state,
      derived: staticsOfA
    }
  ]
}

/** Several hovered elements at once, for example a future Flowchart View hover on a line that uses two variables. */
function severalHoveredExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  const line: HoverInfo = { kind: 'Line', lineNr: 6, localUri: 'file:///HoverExample.java' }
  return [
    {
      description: 'several hovered elements: the highlights derived from each, joined (`useHighlights` removes duplicates)',
      hovered: [line, createHoverLocal('Example', 'main', 'nodes', 20, 0), createHoverArrayCell(20, 1, 11), createHoverField(10, 'next', 11)],
      state,
      derived: [
        highlight(createHoverHeapObject(20), 'target'),
        highlight(createHoverHeapObject(11), 'target')
      ]
    }
  ]
}

/**
 * Without a trace state, only what the hovered element carries itself can be derived: the object a variable or
 * field points to.
 */
function withoutStateExpectations (): DerivedExpectation[] {
  return [
    {
      description: 'no state: reference local',
      hovered: [createHoverLocal('Example', 'main', 'nodes', 20)],
      state: undefined,
      derived: [highlight(createHoverHeapObject(20), 'target')]
    },
    {
      description: 'no state: reference field',
      hovered: [createHoverField(10, 'next', 11)],
      state: undefined,
      derived: [highlight(createHoverHeapObject(11), 'target')]
    },
    {
      description: 'no state: object',
      hovered: [createHoverHeapObject(10)],
      state: undefined,
      derived: []
    },
    {
      description: 'no state: a Sequence Diagram View call on an object derives nothing',
      hovered: [createHoverMethodCall('Node', 'visit', 1, 3), createHoverHeapObject(10)],
      state: undefined,
      derived: []
    }
  ]
}

function primitive (value: string): Val {
  return { kind: 'PrimitiveVal', primitiveValue: value, vizValue: value, title: undefined }
}

function reference (id: number): Val {
  return { kind: 'ReferenceVal', reference: id }
}

function node (id: number, next: Val): ProcessedHeapObject {
  return {
    kind: 'HeapObject', id, type: 'Node', faked: false, loadedClass: undefined,
    fields: [{ kind: 'Var', name: 'next', type: 'Node', class: 'Node', heapObjectId: id, changed: false, value: next }]
  }
}

function visitFrame (depth: string, nodeId: number): StackFrame {
  const local = (name: string, type: string, value: Val): LocalVar =>
    ({ kind: 'Var', name, type, class: 'Node', method: 'visit(...)', changed: false, value })
  return {
    kind: 'StackFrame', class: 'Node', method: 'visit', signature: '()V', displaySignature: 'void visit ()', displayText: 'Node.visit()',
    line: 1, internal: false, conditionValues: [], arrayAccessValues: [],
    localVariables: [local('depth', 'int', primitive(depth)), local('n', 'Node', reference(nodeId))],
    this: { kind: 'ReferenceVal', reference: nodeId }
  }
}

/**
 * A recursive call: `main` (frame 0) calls `visit` on node 10 (frame 1), which calls `visit` on node 11 (frame 2).
 */
function recursiveState (): ProcessedTraceState {
  const main: StackFrame = {
    kind: 'StackFrame', class: 'Example', method: 'main', signature: '([Ljava/lang/String;)V', displaySignature: 'void main (String[] args)',
    displayText: 'Example.main(String[])', line: 1, internal: false, conditionValues: [], arrayAccessValues: [], localVariables: []
  }
  const heap = [node(10, reference(11)), node(11, { kind: 'NullVal' })]
  const stack = [main, visitFrame('2', 10), visitFrame('1', 11)]
  return {
    kind: 'ProcessedTraceState', localUri: '', line: 1, stateIndex: 0,
    heapBeforeExecution: heapMap(heap), stackBeforeExecution: stack, loadedClassesBeforeExecution: [],
    heapAfterExecution: heapMap(heap), stackAfterExecution: stack, loadedClassesAfterExecution: []
  }
}

function recursiveExpectations (): DerivedExpectation[] {
  const state = recursiveState()
  return [
    {
      description: 'recursive call: the variables pointing to node 11 are the ones of the inner call (frame 2, Memory View numbering)',
      hovered: [createHoverHeapObject(11)],
      state,
      derived: [
        highlight(createHoverField(11, 'next', -1), 'member'),
        highlight(createHoverThisVar(2, 'this', 11), 'referrer'),
        highlight(createHoverLocal('Node', 'visit', 'n', 11, 2), 'referrer'),
        highlight(createHoverField(10, 'next', 11), 'referrer')
      ]
    },
    {
      description: 'recursive call: the variables pointing to node 10 are the ones of the outer call (frame 1)',
      hovered: [createHoverHeapObject(10)],
      state,
      derived: [
        highlight(createHoverField(10, 'next', 11), 'member'),
        highlight(createHoverThisVar(1, 'this', 10), 'referrer'),
        highlight(createHoverLocal('Node', 'visit', 'n', 10, 1), 'referrer')
      ]
    }
  ]
}

/**
 * The "Full Object" hover setting: an object that a hovered variable points to is highlighted with its fields,
 * array elements, or String content, all with the object's reason `target`. A hovered object is unaffected.
 * In the fixture, local `n` of frame 1 points to node 11 (`next` is null), `nodes` to the array 20 (elements
 * pointing to nodes 10 and 11), `text` to the String 22 (backing array 23), and the static `A.head` to node 10.
 */
function fullObjectExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  const settings = { ...DEFAULT_SETTINGS.hover, referencedObjectExtent: 'fullObject' } as HoverSettings
  const nodeTarget = (id: number, next: number) => [
    highlight(createHoverHeapObject(id), 'target'),
    highlight(createHoverField(id, 'value', -1), 'target'),
    highlight(createHoverField(id, 'next', next), 'target')
  ]
  const hoveredNode11 = memoryViewExpectations(state).find(expectation =>
    expectation.hovered[0].kind === 'HeapObject' && expectation.hovered[0].objId === 11)!
  return [
    {
      description: 'Full Object: local n points to node 11, which is highlighted with its fields',
      hovered: [createHoverLocal('Node', 'visit', 'n', 11, 1)],
      state,
      settings,
      derived: nodeTarget(11, -1)
    },
    {
      description: 'Full Object: static A.head points to node 10, which is highlighted with its fields',
      hovered: [createHoverStatic('A', 'head', 10)],
      state,
      settings,
      derived: nodeTarget(10, 11)
    },
    {
      description: 'Full Object: local nodes points to array 20, which is highlighted with its elements',
      hovered: [createHoverLocal('Example', 'main', 'nodes', 20, 0)],
      state,
      settings,
      derived: [
        highlight(createHoverHeapObject(20), 'target'),
        highlight(createHoverArrayCell(20, 0, 10), 'target'),
        highlight(createHoverArrayCell(20, 1, 11), 'target')
      ]
    },
    {
      description: 'Full Object: local text points to String 22, which is highlighted with its content',
      hovered: [createHoverLocal('Example', 'main', 'text', 22, 0)],
      state,
      settings,
      derived: [
        highlight(createHoverHeapObject(22), 'target'),
        highlight(createHoverField(22, 'value', -1), 'target')
      ]
    },
    {
      description: 'Full Object: a hovered object highlights the same as with Header',
      hovered: hoveredNode11.hovered,
      state,
      settings,
      derived: hoveredNode11.derived
    }
  ]
}

/**
 * The "Transitive" hover setting: besides the objects the hovered element points to (`target`), every object
 * reachable from them through fields, array elements, and String backing arrays is highlighted, together with the
 * reference rows on the way, all with reason `reachable`. Each object is visited once, so cycles end.
 */
function transitiveExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  const settings = { ...DEFAULT_SETTINGS.hover, referencedObjectScope: 'transitive' } as HoverSettings
  const node10Way = [
    highlight(createHoverHeapObject(10), 'target'),
    highlight(createHoverHeapObject(11), 'reachable'),
    highlight(createHoverField(10, 'next', 11), 'reachable')
  ]
  // A copy of the fixture where node 11 points back to node 10.
  const cyclic = createProcessedState()
  const node11 = cyclic.heapAfterExecution.get(11) as ProcessedHeapObject
  ;(node11.fields as ProcessedHeapObject['fields'][number][])[1] = { ...node11.fields[1], value: reference(10) }
  return [
    {
      description: 'Transitive: static A.head reaches node 11 through node 10',
      hovered: [createHoverStatic('A', 'head', 10)],
      state,
      settings,
      derived: node10Way
    },
    {
      description: 'Transitive: local nodes reaches both nodes through the array, each once',
      hovered: [createHoverLocal('Example', 'main', 'nodes', 20, 0)],
      state,
      settings,
      derived: [
        highlight(createHoverHeapObject(20), 'target'),
        highlight(createHoverHeapObject(10), 'reachable'),
        highlight(createHoverHeapObject(11), 'reachable'),
        highlight(createHoverArrayCell(20, 0, 10), 'reachable'),
        highlight(createHoverArrayCell(20, 1, 11), 'reachable'),
        highlight(createHoverField(10, 'next', 11), 'reachable')
      ]
    },
    {
      description: 'Transitive: local text reaches the String backing array',
      hovered: [createHoverLocal('Example', 'main', 'text', 22, 0)],
      state,
      settings,
      derived: [
        highlight(createHoverHeapObject(22), 'target'),
        highlight(createHoverHeapObject(23), 'reachable'),
        highlight(createHoverField(22, 'value', 23), 'reachable')
      ]
    },
    {
      description: 'Transitive: local n points to node 11, which points nowhere',
      hovered: [createHoverLocal('Node', 'visit', 'n', 11, 1)],
      state,
      settings,
      derived: [highlight(createHoverHeapObject(11), 'target')]
    },
    {
      description: 'Transitive: a primitive local highlights nothing',
      hovered: [createHoverLocal('Node', 'visit', 'depth', -1, 1)],
      state,
      settings,
      derived: []
    },
    {
      description: 'Transitive: a cycle between nodes 10 and 11 ends, each node once',
      hovered: [createHoverStatic('A', 'head', 10)],
      state: cyclic,
      settings,
      derived: [...node10Way, highlight(createHoverField(11, 'next', 10), 'reachable')]
    },
    {
      description: 'Transitive and Full Object: every reached object with all its rows',
      hovered: [createHoverStatic('A', 'head', 10)],
      state,
      settings: { ...settings, referencedObjectExtent: 'fullObject' } as HoverSettings,
      derived: [
        ...node10Way,
        highlight(createHoverField(10, 'value', -1), 'target'),
        highlight(createHoverField(10, 'next', 11), 'target'),
        highlight(createHoverField(11, 'value', -1), 'reachable'),
        highlight(createHoverField(11, 'next', -1), 'reachable')
      ]
    },
    {
      description: 'Directly Pointed: static A.head highlights node 10 only',
      hovered: [createHoverStatic('A', 'head', 10)],
      state,
      settings: { ...settings, referencedObjectScope: 'direct' } as HoverSettings,
      derived: [highlight(createHoverHeapObject(10), 'target')]
    }
  ]
}

/**
 * The hover setting "Which things should highlight referenced objects?": a hovered element highlights the objects that
 * it or its own highlighted variables point to (reason `target`) only when its kind is checked. Its other highlights stay.
 * In the fixture, node 10's `next` points to node 11, array 20 to nodes 10 and 11, `A.head` to node 10, and frame 1
 * (`Node.visit`) has `this` pointing to node 10 and `n` to node 11.
 */
function referenceHighlightSourceExpectations (state: ProcessedTraceState): DerivedExpectation[] {
  const sources = (...referenceHighlightSources: ReferenceHighlightSource[]) =>
    ({ ...DEFAULT_SETTINGS.hover, referenceHighlightSources }) as HoverSettings
  const target = (id: number) => highlight(createHoverHeapObject(id), 'target')
  // The highlights an object has with the default settings, which the other expectations of this file pin down.
  const ownOf = (hovered: HoverInfo) => highlightsByConvention([hovered], state, DEFAULT_SETTINGS.hover)
  const node10 = createHoverHeapObject(10)
  const visitCall = createHoverMethodCall('Node', 'visit', 1, 3)
  const visitVariables = [
    createHoverThisVar(1, 'this', 10),
    createHoverLocal('Node', 'visit', 'depth', -1, 1),
    createHoverLocal('Node', 'visit', 'n', 11, 1)
  ].map(element => highlight(element, 'member'))
  const staticsOfA = [createHoverStatic('A', 'count', -1), createHoverStatic('A', 'head', 10)].map(element => highlight(element, 'member'))
  const node10Own = ownOf(node10)
  return [
    {
      description: 'nothing checked: a hovered local highlights no object',
      hovered: [createHoverLocal('Node', 'visit', 'n', 11, 1)],
      state,
      settings: sources(),
      derived: []
    },
    {
      description: 'only Objects checked: a hovered local highlights no object',
      hovered: [createHoverLocal('Node', 'visit', 'n', 11, 1)],
      state,
      settings: sources('objects'),
      derived: []
    },
    {
      description: 'Objects: a hovered object also highlights node 11, which its field next points to',
      hovered: [node10],
      state,
      settings: sources('objects'),
      derived: [...node10Own, target(11)]
    },
    {
      description: 'Objects: a hovered array also highlights the nodes its elements point to',
      hovered: [createHoverHeapObject(20)],
      state,
      settings: sources('objects'),
      derived: [...ownOf(createHoverHeapObject(20)), target(10), target(11)]
    },
    {
      description: 'Methods: a hovered method call also highlights the objects of this and n',
      hovered: [visitCall],
      state,
      settings: sources('methods'),
      derived: [...visitVariables, target(10), target(11)]
    },
    {
      description: 'Static Classes: a hovered class also highlights the object of A.head',
      hovered: [createHoverClass('A')],
      state,
      settings: sources('classes'),
      derived: [...staticsOfA, target(10)]
    },
    {
      description: 'Objects only: a Sequence Diagram View call on node 10 adds the target of the object, none of the call',
      hovered: [visitCall, node10],
      state,
      settings: sources('objects'),
      derived: [...visitVariables, ...node10Own, target(11)]
    },
    {
      description: 'Methods only: a Sequence Diagram View call on node 10 adds the targets of the call\'s variables',
      hovered: [visitCall, node10],
      state,
      settings: sources('methods'),
      derived: [...visitVariables, ...node10Own, target(10), target(11)]
    },
    {
      description: 'Objects and Full Object: the added object is highlighted with its fields',
      hovered: [node10],
      state,
      settings: { ...sources('objects'), referencedObjectExtent: 'fullObject' } as HoverSettings,
      derived: [...node10Own, target(11), highlight(createHoverField(11, 'value', -1), 'target'), highlight(createHoverField(11, 'next', -1), 'target')]
    },
    {
      description: 'Static Classes and Transitive: from the object of A.head on to node 11',
      hovered: [createHoverClass('A')],
      state,
      settings: { ...sources('classes'), referencedObjectScope: 'transitive' } as HoverSettings,
      derived: [...staticsOfA, target(10), highlight(createHoverHeapObject(11), 'reachable'), highlight(createHoverField(10, 'next', 11), 'reachable')]
    }
  ]
}

/** `reachableObjectIds` returns the start objects and every object reachable from them, each once. */
function assertReachableObjectIds (assert: typeof StrictAssert, state: ProcessedTraceState): void {
  const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b)
  assert.deepEqual(sorted(reachableObjectIds([10], state)), [10, 11], 'a node and the node it points to')
  assert.deepEqual(sorted(reachableObjectIds([20, 10], state)), [10, 11, 20], 'a shared node is listed once')
  assert.deepEqual(sorted(reachableObjectIds([22], state)), [22, 23], 'a String and its backing array')
  assert.deepEqual(reachableObjectIds([], state), [], 'no start, nothing reachable')
}

/**
 * Checks that `highlightsByConvention(hovered, state, settings)` derives exactly the expected highlights with their reasons,
 * nothing more, and never a hovered element itself (`useHighlights` adds those and removes duplicates).
 */
export function runConventionHighlightRuleAssertions (assert: typeof StrictAssert): void {
  const state = createProcessedState()
  const expectations = [
    ...memoryViewExpectations(state),
    ...otherViewExpectations(state),
    ...severalHoveredExpectations(state),
    ...withoutStateExpectations(),
    ...recursiveExpectations(),
    ...fullObjectExpectations(state),
    ...transitiveExpectations(state),
    ...referenceHighlightSourceExpectations(state)
  ]
  const failures: string[] = []
  for (const expectation of expectations) {
    try {
      const actual = highlightsByConvention(expectation.hovered, expectation.state, expectation.settings ?? DEFAULT_SETTINGS.hover).map(canonical)
      const expected = expectation.derived.map(canonical)
      if (JSON.stringify([...new Set(actual)].sort()) !== JSON.stringify([...expected].sort()))
        failures.push(`${expectation.description}:\n  expected ${expected.join(', ')}\n  got      ${actual.join(', ')}`)
    } catch (error) {
      failures.push(`${expectation.description}: threw ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  assert.deepEqual(failures, [], `derived highlights that differ:\n${failures.join('\n')}`)
  assertReachableObjectIds(assert, state)
}
