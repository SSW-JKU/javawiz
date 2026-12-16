import type { strict as StrictAssert } from 'node:assert'
import { heapMap } from './heapMap'
import { runDot } from './graphviz.testSupport'
import { createPinia, setActivePinia } from 'pinia'
import type {
  LoadedClass,
  ProcessedHeapArray,
  ProcessedHeapObject,
  ProcessedHeapString,
  ProcessedTraceState,
  StackFrame
} from '@/dto/TraceState'
import { HeapVizChart } from '@/components/TheHeapVisualization/HeapVizChart'
import { HeapVizTraceState } from '@/components/TheHeapVisualization/Types/HeapVizTraceState'
import { MemoryViewRenderContext } from '@/components/TheHeapVisualization/MemoryViewRenderContext'
import { HeapVizStackFrame } from '@/components/TheHeapVisualization/Types/HeapVizStackFrame'
import { useHeapVizMetaStore } from '@/store/HeapVizMetaStore'

interface HeapVizChartInternals {
  readonly renderContext: MemoryViewRenderContext
  traceState: HeapVizTraceState
  calculateNodeVisibility: () => void
}

/** Builds the object-to-String-to-backing-array path from the reported broken-link case. */
function createProcessedTraceState (objectId = 1, stringId = 2, backingArrayId = 3): ProcessedTraceState {
  const ordinaryClass: LoadedClass = {
    kind: 'LoadedClass',
    class: 'Example',
    staticFields: [],
    isHeapTraversalStop: false,
    isJavaDataStructure: false,
    hasCollectedFields: true
  }
  const stringClass: LoadedClass = {
    kind: 'LoadedClass',
    class: 'java.lang.String',
    staticFields: [],
    isHeapTraversalStop: true,
    isJavaDataStructure: true,
    hasCollectedFields: true
  }
  const object: ProcessedHeapObject = {
    kind: 'HeapObject',
    id: objectId,
    type: ordinaryClass.class,
    faked: true,
    loadedClass: ordinaryClass,
    fields: [{
      kind: 'Var',
      name: 'text',
      type: stringClass.class,
      value: { kind: 'ReferenceVal', reference: stringId },
      changed: false,
      class: ordinaryClass.class
    }]
  }
  const string: ProcessedHeapString = {
    kind: 'HeapString',
    id: stringId,
    type: stringClass.class,
    faked: true,
    loadedClass: stringClass,
    string: 'A',
    vizString: 'A',
    charArr: {
      kind: 'Var',
      name: 'value',
      type: 'byte[]',
      value: { kind: 'ReferenceVal', reference: backingArrayId },
      changed: false,
      class: stringClass.class
    }
  }
  const backingArray: ProcessedHeapArray = {
    kind: 'HeapArray',
    id: backingArrayId,
    type: 'byte[]',
    faked: false,
    loadedClass: undefined,
    elements: [{
      kind: 'HeapArrayElementVar',
      arrayId: backingArrayId,
      index: 0,
      type: 'byte',
      value: { kind: 'PrimitiveVal', primitiveValue: '65', vizValue: '65', title: undefined },
      changed: false
    }]
  }
  return {
    kind: 'ProcessedTraceState',
    localUri: '',
    line: 1,
    stateIndex: 0,
    heapBeforeExecution: heapMap([object, string, backingArray]),
    stackBeforeExecution: [],
    loadedClassesBeforeExecution: [ordinaryClass, stringClass],
    heapAfterExecution: heapMap([object, string, backingArray]),
    stackAfterExecution: [],
    loadedClassesAfterExecution: [ordinaryClass, stringClass]
  }
}

export function runHeapSnapshotLookupAssertions (assert: typeof StrictAssert): void {
  setActivePinia(createPinia())
  const objectId = 9001
  const stringId = 314
  const backingArrayId = 721
  const model = createProcessedTraceState(objectId, stringId, backingArrayId)
  const after = new Map(model.heapAfterExecution)
  after.delete(objectId)
  const trace = new HeapVizTraceState({ ...model, heapAfterExecution: new Map([...after].reverse()) })

  assert.equal(trace.heap.get(objectId)?.varType, 'Example')
  assert.equal(trace.heap.get(stringId)?.varType, 'java.lang.String')
  assert.equal(trace.heapAfterExecution.get(stringId)?.varType, 'java.lang.String')
  assert.equal(trace.heapAfterExecution.get(backingArrayId)?.varType, 'byte[]')
  assert.equal(trace.heap.get(0), undefined)
  assert.equal(trace.heapAfterExecution.get(objectId), undefined)
  assert.notEqual(trace.heap.get(stringId), trace.heapAfterExecution.get(stringId))
  assert.deepEqual([...trace.heap.values()].map(item => item.id), [objectId, stringId, backingArrayId])
  assert.deepEqual([...trace.heapAfterExecution.values()].map(item => item.id), [backingArrayId, stringId])
}

/** Verifies complete chart reachability and DOT output for compact and detailed Strings. */
export function runMemoryViewReachabilityAssertions (assert: typeof StrictAssert): void {
  setActivePinia(createPinia())
  const chart = new HeapVizChart()
  const internals = chart as unknown as HeapVizChartInternals
  const model = createProcessedTraceState()

  internals.traceState = new HeapVizTraceState(model, internals.renderContext)
  internals.calculateNodeVisibility()
  const compactDot = chart.render()
  assert.equal(internals.traceState.heapAfterExecution.get(3)?.isVisible, false)
  assert.doesNotMatch(compactDot, /obj_2:value:e -> obj_3:heap_object_header:w/)
  assert.doesNotMatch(compactDot, /obj_3\[label=/)

  internals.renderContext.setDataStructureVisibilitySettings({
    showDataStructureDetails: true,
    showDataStructureStatics: false,
    showDataStructureFields: true
  })
  internals.calculateNodeVisibility()
  const detailedDot = chart.render()
  assert.equal(internals.traceState.heapAfterExecution.get(3)?.isVisible, true)
  assert.match(detailedDot, /obj_2:value:e -> obj_3:heap_object_header:w/)
  assert.match(detailedDot, /obj_3\[label=<<font/)

  const graphviz = runDot(detailedDot, 'svg')
  assert.equal(graphviz.status, 0, graphviz.stderr)
  assert.match(graphviz.stdout, /<svg/)
}

/** Uses the backend's display-signature format, including a freely named entry parameter. */
function entryFrame (parameterName = 'args'): StackFrame {
  return {
    kind: 'StackFrame',
    class: 'Example',
    method: 'main',
    signature: '([Ljava/lang/String;)V',
    displaySignature: `void main (String[] ${parameterName})`,
    displayText: 'Example.main(String[])',
    line: 1,
    internal: false,
    conditionValues: [],
    arrayAccessValues: [],
    localVariables: [{
      kind: 'Var',
      name: parameterName,
      type: 'java.lang.String[]',
      class: 'Example',
      method: 'main',
      changed: false,
      value: { kind: 'ReferenceVal', reference: 4 }
    }]
  }
}

/** Checks parameter identity and retention of explicit choices through reconstruction and reset. */
export function runEntryParameterStateAssertions (assert: typeof StrictAssert): void {
  for (const name of ['args', 'arguments', '$input', '参数']) {
    setActivePinia(createPinia())
    const store = useHeapVizMetaStore()
    const model = entryFrame(name)
    const context = new MemoryViewRenderContext()
    const createFrame = () => new HeapVizStackFrame(model, 0, context)
    const parameter = createFrame().localVariables[0]
    assert.equal(parameter.isExpanded, false, `${name} starts collapsed`)
    assert.match(parameter.render(), /➕/)
    store.setExpandedIdentifier({ identifier: parameter.identifier, e: true })
    assert.equal(createFrame().localVariables[0].isExpanded, true, 'manual expansion survives reconstruction')
    store.setExpandedIdentifier({ identifier: parameter.identifier, e: false })
    assert.equal(createFrame().localVariables[0].isExpanded, false, 'manual collapse survives reconstruction')
    store.reset()
    assert.equal(createFrame().localVariables[0].isExpanded, false, 'a new execution restores the default')
  }

  const frame = entryFrame()
  const cases: { name: string, model: StackFrame, frameNumber: number }[] = [
    { name: 'another method', model: { ...frame, method: 'helper' }, frameNumber: 0 },
    { name: 'overloaded main', model: { ...frame, signature: '([Ljava/lang/Object;)V' }, frameNumber: 0 },
    { name: 'instance main', model: { ...frame, this: { kind: 'ReferenceVal', reference: 1 } }, frameNumber: 0 },
    { name: 'recursive main', model: frame, frameNumber: 1 },
    { name: 'missing names', model: { ...frame, displaySignature: frame.signature }, frameNumber: 0 },
    { name: 'unrelated args', model: { ...frame, displaySignature: 'void main (String[] input)' }, frameNumber: 0 },
    {
      name: 'unrelated primitive', frameNumber: 0,
      model: {
        ...frame,
        localVariables: [{ ...frame.localVariables[0], type: 'int', value: { kind: 'PrimitiveVal', primitiveValue: '2', vizValue: '2', title: undefined } }]
      }
    }
  ]
  for (const example of cases) {
    setActivePinia(createPinia())
    const actual = new HeapVizStackFrame(example.model, example.frameNumber, new MemoryViewRenderContext())
    assert.equal(actual.localVariables[0].isExpanded, true, example.name)
  }

  setActivePinia(createPinia())
  const renamed = entryFrame('input')
  const mixed = new HeapVizStackFrame({
    ...renamed, localVariables: [frame.localVariables[0], ...renamed.localVariables]
  }, 0, new MemoryViewRenderContext())
  assert.equal(mixed.localVariables[0].isExpanded, true, 'an args local beside the renamed parameter stays expanded')
  assert.equal(mixed.localVariables[1].isExpanded, false, 'the actual parameter need not be the first local')
}

/** Exercises the chart's actual DOT output and reachability as the entry reference is toggled. */
export function runEntryParameterReachabilityAssertions (assert: typeof StrictAssert): void {
  for (const [name, hasArguments] of [['args', false], ['args', true], ['arguments', true]] as const) {
    setActivePinia(createPinia())
    const chart = new HeapVizChart()
    const internals = chart as unknown as HeapVizChartInternals
    const base = createProcessedTraceState()
    const args: ProcessedHeapArray = {
      kind: 'HeapArray', id: 4, type: 'java.lang.String[]', faked: false, loadedClass: undefined,
      elements: hasArguments
        ? [{ kind: 'HeapArrayElementVar', arrayId: 4, index: 0, type: 'java.lang.String', changed: false, value: { kind: 'ReferenceVal', reference: 2 } }]
        : []
    }
    const heap = heapMap([args, ...[...base.heapAfterExecution.values()].slice(1).map(item => ({ ...item, faked: false }))])
    const main = entryFrame(name)
    const model: ProcessedTraceState = {
      ...base, heapBeforeExecution: heap, heapAfterExecution: heap,
      stackBeforeExecution: [main], stackAfterExecution: [main]
    }
    // Rebuild as stepping/redrawing does; store choices must survive both before/after frames.
    const render = (state: ProcessedTraceState = model): string => {
      internals.traceState = new HeapVizTraceState(state, internals.renderContext)
      internals.calculateNodeVisibility()
      return chart.render()
    }
    const collapsed = render()
    assert.match(collapsed, /➕/)
    assert.doesNotMatch(collapsed, /o_[234]\[label=/)
    assert.doesNotMatch(collapsed, /-> obj_4:heap_object_header/)

    const parameter = internals.traceState.stackAfterExecution[0].localVariables[0]
    const store = useHeapVizMetaStore()
    store.setExpandedIdentifier({ identifier: parameter.identifier, e: true })
    const expanded = render({ ...model, line: 2, stateIndex: 1 })
    assert.match(expanded, new RegExp(`roots:local_0_${name}:e -> obj_4:heap_object_header:w`))
    assert.match(expanded, /obj_4\[label=/)
    assert.equal(internals.traceState.heapAfterExecution.get(2)?.isVisible, hasArguments, 'argument Strings follow array reachability')
    const graphviz = runDot(expanded, 'svg')
    assert.equal(graphviz.status, 0, graphviz.stderr)
    assert.match(graphviz.stdout, /<svg/)

    store.setExpandedIdentifier({ identifier: parameter.identifier, e: false })
    const aliasedFrame = { ...main, localVariables: [...main.localVariables, { ...main.localVariables[0], name: 'alias' }] }
    const aliased = render({ ...model, stackAfterExecution: [aliasedFrame] })
    assert.match(aliased, /roots:local_0_alias:e -> obj_4:heap_object_header:w/)
    assert.match(aliased, /obj_4\[label=/)
    assert.doesNotMatch(aliased, new RegExp(`roots:local_0_${name}:e ->`))
    store.reset()
    assert.doesNotMatch(render(), /o_[234]\[label=/)
  }
}

/** Returns every heap target of a reference edge and every heap node that the DOT string declares. */
function heapTargetsAndNodes (dot: string): { targets: string[], nodes: string[] } {
  const targets = [...dot.matchAll(/-> (obj_\d+):heap_object_header/g)].map(match => match[1])
  const nodes = [...dot.matchAll(/(obj_\d+)\[label=/g)].map(match => match[1])
  return { targets: [...new Set(targets)].sort(), nodes: [...new Set(nodes)].sort() }
}

/**
 * A collapsed array or object draws reference edges only for the rows it shows. The array holds
 * `[0] null, [1] -> obj_25, [2..4] null, [5..9] -> obj_20..obj_24`, so only `[1]` is shown and
 * referenced while it is collapsed; the object holds four null fields before four reference fields.
 */
export function runCollapsedHeapItemEdgeAssertions (assert: typeof StrictAssert): void {
  setActivePinia(createPinia())
  const chart = new HeapVizChart()
  const internals = chart as unknown as HeapVizChartInternals
  const exampleClass: LoadedClass = {
    kind: 'LoadedClass', class: 'Example', staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true
  }
  const plainObject = (id: number): ProcessedHeapObject => ({
    kind: 'HeapObject', id, type: 'Example', faked: false, loadedClass: exampleClass, fields: []
  })
  const reference = (id: number) => ({ kind: 'ReferenceVal', reference: id }) as const
  const array: ProcessedHeapArray = {
    kind: 'HeapArray', id: 10, type: 'java.lang.Object[]', faked: true, loadedClass: undefined,
    elements: Array.from({ length: 10 }, (_, index) => ({
      kind: 'HeapArrayElementVar' as const, arrayId: 10, index, type: 'java.lang.Object', changed: false,
      value: index === 1 ? reference(25) : index >= 5 ? reference(15 + index) : { kind: 'NullVal' as const }
    }))
  }
  const object: ProcessedHeapObject = {
    kind: 'HeapObject', id: 11, type: 'Example', faked: true, loadedClass: exampleClass,
    fields: Array.from({ length: 8 }, (_, index) => ({
      kind: 'Var' as const, name: `f${index}`, type: 'Example', changed: false, class: 'Example',
      value: index >= 4 ? reference(26 + index) : { kind: 'NullVal' as const }
    }))
  }
  const targets = [20, 21, 22, 23, 24, 25, 30, 31, 32, 33].map(plainObject)
  const heap = heapMap([array, object, ...targets])
  const model: ProcessedTraceState = {
    kind: 'ProcessedTraceState', localUri: '', line: 1, stateIndex: 0,
    heapBeforeExecution: heap, stackBeforeExecution: [], loadedClassesBeforeExecution: [exampleClass],
    heapAfterExecution: heap, stackAfterExecution: [], loadedClassesAfterExecution: [exampleClass]
  }
  const render = (): string => {
    internals.traceState = new HeapVizTraceState(model, internals.renderContext)
    internals.calculateNodeVisibility()
    return chart.render()
  }

  const collapsed = heapTargetsAndNodes(render())
  assert.deepEqual(collapsed.targets, ['obj_25'], 'collapsed items draw edges only from shown rows')
  assert.deepEqual(collapsed.nodes, ['obj_10', 'obj_11', 'obj_25'], 'hidden rows add no heap nodes')

  const store = useHeapVizMetaStore()
  for (const item of internals.traceState.heapAfterExecution.values())
    store.setIsFullyVisibleIdentifier({ identifier: item.identifier, e: true })
  const expandedDot = render()
  const expanded = heapTargetsAndNodes(expandedDot)
  const allTargets = targets.map(target => `obj_${target.id}`).sort()
  assert.deepEqual(expanded.targets, allTargets, 'fully shown items draw an edge for every reference')
  assert.deepEqual(expanded.nodes, ['obj_10', 'obj_11', ...allTargets].sort(), 'every edge target is a declared node')
  const graphviz = runDot(expandedDot, 'svg')
  assert.equal(graphviz.status, 0, graphviz.stderr)
}
