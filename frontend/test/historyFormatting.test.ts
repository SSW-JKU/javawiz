import assert from 'node:assert/strict'
import test from 'node:test'
import { createHistoryFormatter } from '../src/components/TheHistoryView/historyFormatting.ts'
import type { HeapItem, LocalVar, ProcessedTraceState, StackFrame, Val } from '../src/dto/TraceState.d.ts'
import { heapMap } from './heapMap.ts'

const primitive = (value: string) => ({
  kind: 'PrimitiveVal' as const,
  primitiveValue: value,
  title: value,
  vizValue: value
})

const reference = (heapObjectId: number) => ({
  kind: 'ReferenceVal' as const,
  reference: heapObjectId
})

const local = (name: string, value: Val, type = 'Object'): LocalVar => ({
  kind: 'Var',
  name,
  type,
  value,
  changed: false,
  class: 'Example',
  method: 'run'
})

function frame (
  method: string,
  localVariables: LocalVar[] = [],
  thisHeapObjectId?: number
): StackFrame {
  return {
    kind: 'StackFrame',
    line: 1,
    class: 'example.Person',
    method,
    signature: '()V',
    displaySignature: `${method}()`,
    localVariables,
    conditionValues: [],
    arrayAccessValues: [],
    this: thisHeapObjectId === undefined ? undefined : reference(thisHeapObjectId),
    internal: false,
    displayText: `${method}()`
  }
}

function state (
  stateIndex: number,
  stackBeforeExecution: StackFrame[] = [],
  stackAfterExecution: StackFrame[] = [],
  heapBeforeExecution: HeapItem[] = [],
  heapAfterExecution: HeapItem[] = []
): ProcessedTraceState {
  return {
    kind: 'ProcessedTraceState',
    stateIndex,
    localUri: 'Example.java',
    line: 1,
    heapBeforeExecution: heapMap(heapBeforeExecution),
    stackBeforeExecution,
    loadedClassesBeforeExecution: [],
    heapAfterExecution: heapMap(heapAfterExecution),
    stackAfterExecution,
    loadedClassesAfterExecution: []
  }
}

test('formats primitive, character, null, and unknown-reference values', () => {
  const formatter = createHistoryFormatter([])

  assert.equal(formatter.formatValue(primitive('7'), heapMap([]), 'int'), '7')
  assert.equal(formatter.formatValue(primitive('A'), heapMap([]), 'char'), '\'A\'')
  assert.equal(formatter.formatValue({ kind: 'NullVal' }, heapMap([])), 'null')
  assert.equal(formatter.formatValue(reference(99), heapMap([])), 'Unknown reference')
})

test('formats strings and every resolvable nested-array dimension', () => {
  const innerArray = {
    kind: 'HeapArray' as const,
    id: 2,
    type: 'int[]',
    faked: false,
    elements: [
      { kind: 'HeapArrayElementVar' as const, arrayId: 2, type: 'int', value: primitive('1'), index: 0, changed: false },
      { kind: 'HeapArrayElementVar' as const, arrayId: 2, type: 'int', value: primitive('2'), index: 1, changed: false }
    ]
  }
  const outerArray = {
    kind: 'HeapArray' as const,
    id: 1,
    type: 'int[][]',
    faked: false,
    elements: [
      { kind: 'HeapArrayElementVar' as const, arrayId: 1, type: 'int[]', value: reference(2), index: 0, changed: false }
    ]
  }
  const string = {
    kind: 'HeapString' as const,
    id: 3,
    type: 'java.lang.String',
    faked: false,
    string: 'hello',
    vizString: 'hello',
    charArr: {
      kind: 'Var' as const,
      name: 'value',
      type: 'char[]',
      value: { kind: 'NullVal' as const },
      changed: false,
      class: 'java.lang.String'
    }
  }
  const heap = heapMap([outerArray, innerArray, string])
  const formatter = createHistoryFormatter([])

  assert.equal(formatter.formatValue(reference(1), heap), 'new int[1][2]')
  assert.equal(formatter.formatValue(reference(3), heap), '"hello"')
})

test('renders zero-argument constructors instead of falling back to a generic object label', () => {
  const object = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'example.Person',
    faked: false,
    fields: []
  }
  const trace = [
    state(0),
    state(1, [], [frame('<init>', [], 1)], [], [object]),
    state(2, [frame('run')], [frame('run')], [object], [object])
  ]
  const formatter = createHistoryFormatter(trace)

  assert.equal(formatter.formatValue(reference(1), heapMap([object]), undefined, 2), 'example.Person()')
})

test('formats instance calls with caller aliases for receiver and arguments', () => {
  const worker = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'example.Person',
    faked: false,
    fields: []
  }
  const argument = {
    kind: 'HeapObject' as const,
    id: 2,
    type: 'example.Value',
    faked: false,
    fields: []
  }
  const caller = frame('run', [
    local('worker', reference(1)),
    local('argument', reference(2))
  ])
  const callee = frame('sort', [local('value', reference(2))], 1)
  const trace = [
    state(0),
    state(1, [caller], [caller, callee], [worker, argument], [worker, argument])
  ]
  const formatter = createHistoryFormatter(trace)

  assert.equal(formatter.formatCall(1), 'Call: worker.sort(value=argument)')
})

test('formats static initializers and missing call data safely', () => {
  const trace = [
    state(0, [], [frame('<clinit>')])
  ]
  const formatter = createHistoryFormatter(trace)

  assert.equal(formatter.formatCall(0), 'Static Initializer: example.Person')
  assert.equal(formatter.formatCall(99), 'Unknown call')
})

test('writes nested classes as in the source code in values and call entries', () => {
  const nestedClass = 'HelloWorld$Node'
  const node = {
    kind: 'HeapObject' as const,
    id: 1,
    type: nestedClass,
    faked: false,
    fields: []
  }
  const nodes = {
    kind: 'HeapArray' as const,
    id: 2,
    type: 'HelloWorld$Node[]',
    faked: false,
    elements: [
      { kind: 'HeapArrayElementVar' as const, arrayId: 2, type: nestedClass, value: { kind: 'NullVal' as const }, index: 0, changed: false },
      { kind: 'HeapArrayElementVar' as const, arrayId: 2, type: nestedClass, value: { kind: 'NullVal' as const }, index: 1, changed: false }
    ]
  }
  const main = frame('main')
  const constructor = { ...frame('<init>', [local('value', primitive('5'), 'int')], 1), class: nestedClass }
  const staticInitializer = { ...frame('<clinit>'), class: 'HelloWorld$Counter' }
  const staticCall = { ...frame('create'), class: nestedClass }
  const instanceCall = { ...frame('get', [], 1), class: nestedClass }
  const trace = [
    state(0),
    state(1, [main], [main, constructor], [], [node]),
    state(2, [main], [main, staticInitializer]),
    state(3, [main], [main, staticCall]),
    state(4, [main], [main, instanceCall], [node], [node]),
    state(5, [main], [main], [node, nodes], [node, nodes])
  ]
  const heap = heapMap([node, nodes])
  const formatter = createHistoryFormatter(trace)

  assert.equal(formatter.formatValue(reference(1), heap), 'HelloWorld.Node object')
  assert.equal(formatter.formatValue(reference(1), heap, undefined, 5), 'HelloWorld.Node(5)')
  assert.equal(formatter.formatValue(reference(2), heap), 'new HelloWorld.Node[2]')
  assert.equal(formatter.formatCall(1), 'Constructor: new HelloWorld.Node(value=5)')
  assert.equal(formatter.formatCall(2), 'Static Initializer: HelloWorld.Counter')
  assert.equal(formatter.formatCall(3), 'Call: HelloWorld.Node.create()')
  assert.equal(formatter.formatCall(4), 'Call: HelloWorld.Node.get()')
})

// JW-942: `super(...)` and `this(...)` run a constructor on the object that the outer `new` created, so their call
// entries do not say `new`, and the object's value shows the arguments of the `new` call.
//
//   class Base { Base() { ... } }
//   class Sub extends Base {
//     Sub(int w) { this(w, 0); }
//     Sub(int w, int x) { super(); ... }
//   }
//   Sub s = new Sub(7);
test('writes constructors run by super(...) and this(...) without new and keeps the arguments of the new call', () => {
  const sub = { kind: 'HeapObject' as const, id: 1, type: 'HelloWorld$Sub', faked: false, fields: [] }
  const main = frame('main')
  const subWithOne = { ...frame('<init>', [local('w', primitive('7'), 'int')], 1), class: 'HelloWorld$Sub' }
  const subWithTwo = {
    ...frame('<init>', [local('w', primitive('7'), 'int'), local('x', primitive('0'), 'int')], 1),
    class: 'HelloWorld$Sub'
  }
  const base = { ...frame('<init>', [], 1), class: 'HelloWorld$Base' }
  const trace = [
    state(0, [main], [main, subWithOne], [], [sub]),
    state(1, [main, subWithOne], [main, subWithOne, subWithTwo], [sub], [sub]),
    state(2, [main, subWithOne, subWithTwo], [main, subWithOne, subWithTwo, base], [sub], [sub]),
    state(3, [main, subWithOne, subWithTwo, base], [main], [sub], [sub])
  ]
  const formatter = createHistoryFormatter(trace)

  assert.equal(formatter.formatCall(0), 'Constructor: new HelloWorld.Sub(w=7)')
  assert.equal(formatter.formatCall(1), 'Constructor: HelloWorld.Sub(w=7, x=0) via this(...)')
  assert.equal(formatter.formatCall(2), 'Constructor: HelloWorld.Base() via super()')
  assert.equal(formatter.formatValue(reference(1), heapMap([sub]), undefined, 3), 'HelloWorld.Sub(7)')
})
