import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildFilteredHistoryStates,
  buildShownMethodFilters,
  createHistoryLookup,
  createStaticFieldDeclarationLookup,
  findHighlightedHistoryEntries,
  getDisplayClassName,
  getStaticFieldTargets,
  matchesAssignmentDslFilter,
  matchesCallDslFilter,
  normalizeFilterTarget,
  parseDslFilter
} from '../src/components/TheHistoryView/historyFiltering.ts'
import { createHistoryFormatter } from '../src/components/TheHistoryView/historyFormatting.ts'
import type { AbstractSyntaxTree } from '../src/dto/AbstractSyntaxTree.d.ts'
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

const local = (name: string, value: Val, changed: boolean): LocalVar => ({
  kind: 'Var',
  name,
  type: 'Object',
  value,
  changed,
  class: 'Example',
  method: 'run'
})

function frame (localVariables: LocalVar[]): StackFrame {
  return {
    kind: 'StackFrame',
    line: 1,
    class: 'Example',
    method: 'run',
    signature: '()V',
    displaySignature: 'run()',
    localVariables,
    conditionValues: [],
    arrayAccessValues: [],
    internal: false,
    displayText: 'run()'
  }
}

function processedState (
  stackAfterExecution: StackFrame[],
  heapBeforeExecution: HeapItem[] = [],
  heapAfterExecution: HeapItem[] = []
): ProcessedTraceState {
  return {
    kind: 'ProcessedTraceState',
    stateIndex: 0,
    localUri: 'Example.java',
    line: 1,
    heapBeforeExecution: heapMap(heapBeforeExecution),
    stackBeforeExecution: stackAfterExecution,
    loadedClassesBeforeExecution: [],
    heapAfterExecution: heapMap(heapAfterExecution),
    stackAfterExecution,
    loadedClassesAfterExecution: []
  }
}

/** A step without changes, so that the tested state is not the first one, whose initial static values are listed too. */
const firstStep = processedState([frame([])])

const formatValue = (value: Val): string => {
  if (value.kind === 'PrimitiveVal') return value.vizValue
  if (value.kind === 'ReferenceVal') return `reference ${value.reference}`
  return 'null'
}

const formatter = {
  formatValue,
  formatCall: () => ''
}

test('normalizes assignment targets into canonical lookup names', () => {
  assert.equal(normalizeFilterTarget('field this < Person > . values [ * ] '), 'this<Person>.values[*]')
  assert.equal(normalizeFilterTarget('static example.Person . count'), 'example.Person.count')
})

test('parses call and assignment filters', () => {
  assert.deepEqual(parseDslFilter('call sort'), {
    kind: 'call',
    methodName: 'sort',
    isActive: true
  })
  assert.deepEqual(parseDslFilter('numbers [ 2 ] = 7'), {
    kind: 'assignment',
    target: 'numbers[2]',
    targetValue: '7',
    isActive: true
  })
  assert.equal(parseDslFilter('   '), null)
})

test('matches exact and wildcard array targets without treating other target text as a pattern', () => {
  assert.equal(matchesAssignmentDslFilter(parseDslFilter('numbers[2] = *'), 'numbers[2]', '7'), true)
  assert.equal(matchesAssignmentDslFilter(parseDslFilter('numbers[*] = 7'), 'numbers[2]', '7'), true)
  assert.equal(matchesAssignmentDslFilter(parseDslFilter('numbers[*] = 7'), 'numbers[2]', '8'), false)
  assert.equal(matchesAssignmentDslFilter(parseDslFilter('Person.* = *'), 'Person.name', '"Ada"'), false)
})

test('matches all overloaded calls by method name', () => {
  const searchFilter = parseDslFilter('call search')

  assert.equal(matchesCallDslFilter(searchFilter, 'search'), true)
  assert.equal(matchesCallDslFilter(searchFilter, 'searched'), false)
  assert.equal(matchesCallDslFilter(parseDslFilter('search = *'), 'search'), false)
})

test('highlights every overload when searching for a method name', () => {
  const initialState = processedState([])
  const callState = (stateIndex: number, displaySignature: string): ProcessedTraceState => {
    const stackFrame: StackFrame = {
      ...frame([]),
      method: 'search',
      displaySignature
    }
    return {
      ...processedState([stackFrame]),
      stateIndex,
      stackBeforeExecution: [],
      stackAfterExecution: [stackFrame]
    }
  }
  const states = buildFilteredHistoryStates({
    trace: [
      initialState,
      callState(1, 'void search (String value)'),
      callState(2, 'void search (int value)')
    ],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter: {
      formatValue,
      formatCall: traceIndex => traceIndex === 1 ? 'search(String)' : 'search(int)'
    },
    lookup: createHistoryLookup()
  })

  const highlightedEntries = findHighlightedHistoryEntries(states, parseDslFilter('call search'))

  assert.deepEqual([...highlightedEntries].map(entry => entry.text), ['search(String)', 'search(int)'])
})

test('builds simple and fully qualified class lookup names', () => {
  assert.equal(getDisplayClassName('example.Person'), 'Person')
  assert.deepEqual(
    getStaticFieldTargets('example.Person', 'count'),
    ['example.Person.count', 'Person.count']
  )
})

test('deduplicates duplicate signatures and preserves overloaded shown states', () => {
  const asts = [{
    file: {
      classes: [
        {
          name: 'Second',
          methods: [{ name: 'run', signature: 'void run ()' }]
        },
        {
          name: 'First',
          methods: [
            { name: 'sort', signature: 'void sort (int value)' },
            { name: 'sort', signature: 'void sort (long value)' },
            { name: 'sort', signature: 'void sort (int value)' },
            { name: '<init>', signature: 'First First ()' }
          ]
        }
      ]
    }
  }] as unknown as AbstractSyntaxTree[]

  assert.deepEqual(buildShownMethodFilters(asts, [{
    key: 'First.void sort (long value)',
    shown: false,
    label: 'First.void sort (long value)'
  }]), [
    { key: 'First.void sort (int value)', shown: true, label: 'First.void sort (int value)' },
    { key: 'First.void sort (long value)', shown: false, label: 'First.void sort (long value)' },
    { key: 'Second.void run ()', shown: true, label: 'Second.void run ()' }
  ])
})

test('pre-filters local entries and builds a highlight-entry set', () => {
  const state = processedState([
    frame([
      local('changed', primitive('7'), true),
      local('unchanged', primitive('8'), false)
    ])
  ])
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })
  const highlightedEntries = findHighlightedHistoryEntries(states, parseDslFilter('changed = *'))

  assert.equal(states.length, 1)
  assert.deepEqual(states[0].entries.map(entry => entry.text), ['changed = 7'])
  assert.deepEqual([...highlightedEntries], [states[0].entries[0]])

  const hiddenStates = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => false,
    formatter,
    lookup: createHistoryLookup()
  })
  assert.deepEqual(hiddenStates, [])
})

test('pre-filters heap entries using field and array-visibility controls', () => {
  const objectBefore = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'example.Person',
    faked: false,
    fields: [{
      kind: 'Var' as const,
      name: 'age',
      type: 'int',
      value: primitive('6'),
      changed: false,
      class: 'example.Person'
    }]
  }
  const objectAfter = {
    ...objectBefore,
    fields: [{
      ...objectBefore.fields[0],
      value: primitive('7'),
      changed: true
    }]
  }
  const arrayBefore = {
    kind: 'HeapArray' as const,
    id: 2,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 2,
      type: 'int',
      value: primitive('0'),
      index: 2,
      changed: false
    }]
  }
  const arrayAfter = {
    ...arrayBefore,
    elements: [{
      ...arrayBefore.elements[0],
      value: primitive('9'),
      changed: true
    }]
  }
  const state = processedState(
    [frame([
      local('person', reference(1), false),
      local('numbers', reference(2), false)
    ])],
    [objectBefore, arrayBefore],
    [objectAfter, arrayAfter]
  )
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })
  const highlightedEntries = findHighlightedHistoryEntries(states, parseDslFilter('numbers[2] = *'))

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['numbers[2] = 9'])
  assert.equal(highlightedEntries.has(states[0].entries[0]), true)
})

test('builds and highlights call entries while respecting method filters', () => {
  const callFrame = {
    ...frame([]),
    method: 'sort'
  }
  const initialState = processedState([])
  const callState = {
    ...processedState([callFrame]),
    stateIndex: 1,
    stackBeforeExecution: [],
    stackAfterExecution: [callFrame]
  }
  const options = {
    trace: [initialState, callState],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter: {
      formatValue,
      formatCall: () => 'Call: Example.sort()'
    },
    lookup: createHistoryLookup()
  }
  const states = buildFilteredHistoryStates(options)
  const highlightedEntries = findHighlightedHistoryEntries(states, parseDslFilter('call sort'))

  assert.equal(states.length, 1)
  assert.equal(states[0].entries[0].icon, 'call')
  assert.deepEqual([...highlightedEntries], [states[0].entries[0]])

  assert.deepEqual(buildFilteredHistoryStates({
    ...options,
    isShownMethod: () => false
  }), [])
})

test('filters overloaded runtime methods independently by display signature', () => {
  const initialState = processedState([])
  const intCallFrame: StackFrame = {
    ...frame([]),
    method: 'sort',
    displaySignature: 'void sort (int value)'
  }
  const longCallFrame: StackFrame = {
    ...frame([]),
    method: 'sort',
    displaySignature: 'void sort (long value)'
  }
  const callState = (stateIndex: number, stackFrame: StackFrame): ProcessedTraceState => ({
    ...processedState([stackFrame]),
    stateIndex,
    stackBeforeExecution: [],
    stackAfterExecution: [stackFrame]
  })

  const states = buildFilteredHistoryStates({
    trace: [initialState, callState(1, intCallFrame), callState(2, longCallFrame)],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: (_className, methodSignature) => methodSignature === 'void sort (int value)',
    formatter: {
      formatValue,
      formatCall: () => 'Call: Example.sort()'
    },
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states.map(state => state.state.stateIndex), [1])
})

test('lists static changes and nothing for unchanged static values', () => {
  const staticFieldBefore = {
    kind: 'Var' as const,
    name: 'count',
    type: 'int',
    value: primitive('1'),
    changed: false,
    class: 'example.Counter'
  }
  const staticFieldAfter = {
    ...staticFieldBefore,
    changed: true
  }
  const unchangedState = {
    ...processedState([frame([])]),
    loadedClassesBeforeExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Counter',
      staticFields: [staticFieldBefore]
    }],
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Counter',
      staticFields: [staticFieldBefore]
    }]
  }
  const options = {
    trace: [firstStep, unchangedState],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  }

  assert.deepEqual(buildFilteredHistoryStates(options), [])

  const changedState = {
    ...unchangedState,
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Counter',
      staticFields: [{
        ...staticFieldAfter,
        value: primitive('2')
      }]
    }]
  }
  const states = buildFilteredHistoryStates({
    ...options,
    trace: [firstStep, changedState]
  })
  assert.deepEqual(states[0].entries.map(entry => entry.text), ['Counter.count = 2'])
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('Counter.count = *')).has(states[0].entries[0]),
    true
  )

  const previousObject = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'example.Value',
    faked: false,
    fields: []
  }
  const currentObject = {
    ...previousObject,
    id: 2
  }
  const changedReferenceState = {
    ...unchangedState,
    heapBeforeExecution: heapMap([previousObject]),
    heapAfterExecution: heapMap([currentObject]),
    loadedClassesBeforeExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Counter',
      staticFields: [{
        ...staticFieldBefore,
        type: 'example.Value',
        value: reference(1)
      }]
    }],
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Counter',
      staticFields: [{
        ...staticFieldAfter,
        type: 'example.Value',
        value: reference(2)
      }]
    }]
  }
  const changedReferenceEntries = buildFilteredHistoryStates({
    ...options,
    trace: [firstStep, changedReferenceState],
    formatter: {
      formatValue: value => value.kind === 'ReferenceVal' ? 'example.Value object' : formatValue(value),
      formatCall: () => ''
    }
  })
  assert.equal(changedReferenceEntries[0].entries.length, 1)
})

test('hides static fields from heap-traversal-stop classes', () => {
  const state = {
    ...processedState([frame([])]),
    loadedClassesBeforeExecution: [],
    loadedClassesAfterExecution: [
      {
        kind: 'LoadedClass' as const,
        class: 'java.util.Properties',
        staticFields: [{
          kind: 'Var' as const,
          name: 'serialVersionUID',
          type: 'long',
          value: primitive('1'),
          changed: true,
          class: 'java.util.Properties'
        }],
        isHeapTraversalStop: true,
        isJavaDataStructure: true,
        hasCollectedFields: true
      },
      {
        kind: 'LoadedClass' as const,
        class: 'example.Counter',
        staticFields: [{
          kind: 'Var' as const,
          name: 'count',
          type: 'int',
          value: primitive('2'),
          changed: true,
          class: 'example.Counter'
        }],
        isHeapTraversalStop: false,
        isJavaDataStructure: false,
        hasCollectedFields: true
      }
    ]
  }

  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['Counter.count = 2'])
})

test('uses static-field aliases for arrays and applies the initialization toggle', () => {
  const heapArray = {
    kind: 'HeapArray' as const,
    id: 4,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 4,
      type: 'int',
      value: primitive('9'),
      index: 2,
      changed: true
    }]
  }
  const state = {
    ...processedState([], [], [heapArray]),
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Holder',
      staticFields: [{
        kind: 'Var' as const,
        name: 'items',
        type: 'int[]',
        value: reference(4),
        changed: false,
        class: 'example.Holder'
      }]
    }]
  }
  const options = {
    trace: [state],
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  }

  assert.deepEqual(buildFilteredHistoryStates(options), [])

  const states = buildFilteredHistoryStates({
    ...options,
    showArrayInitialization: true
  })
  assert.deepEqual(states[0].entries.map(entry => entry.text), ['Holder.items[2] = 9'])
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('Holder.items[2] = *')).has(states[0].entries[0]),
    true
  )
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('Holder.items[*] = *')).has(states[0].entries[0]),
    true
  )
})

test('matches static array aliases when a shorter local alias is displayed', () => {
  const arrayBefore = {
    kind: 'HeapArray' as const,
    id: 5,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 5,
      type: 'int',
      value: primitive('0'),
      index: 2,
      changed: false
    }]
  }
  const arrayAfter = {
    ...arrayBefore,
    elements: [{
      ...arrayBefore.elements[0],
      value: primitive('9'),
      changed: true
    }]
  }
  const state = {
    ...processedState(
      [frame([local('alias', reference(5), false)])],
      [arrayBefore],
      [arrayAfter]
    ),
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'example.Holder',
      staticFields: [{
        kind: 'Var' as const,
        name: 'items',
        type: 'int[]',
        value: reference(5),
        changed: false,
        class: 'example.Holder'
      }],
      isHeapTraversalStop: false,
      isJavaDataStructure: false,
      hasCollectedFields: true
    }]
  }
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['alias[2] = 9'])
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('Holder.items[2] = *')).has(states[0].entries[0]),
    true
  )
})

test('matches writes to a field reached through several references', () => {
  const person = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'example.Person',
    faked: false,
    fields: [{
      kind: 'Var' as const,
      name: 'address',
      type: 'example.Address',
      value: reference(2),
      changed: false,
      class: 'example.Person'
    }]
  }
  const addressBefore = {
    kind: 'HeapObject' as const,
    id: 2,
    type: 'example.Address',
    faked: false,
    fields: [{
      kind: 'Var' as const,
      name: 'zip',
      type: 'int',
      value: primitive('1010'),
      changed: false,
      class: 'example.Address'
    }]
  }
  const addressAfter = {
    ...addressBefore,
    fields: [{
      ...addressBefore.fields[0],
      value: primitive('4040'),
      changed: true
    }]
  }
  const state = processedState(
    [frame([local('tony', reference(1), false)])],
    [person, addressBefore],
    [person, addressAfter]
  )
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })
  const isHighlighted = (query: string) =>
    findHighlightedHistoryEntries(states, parseDslFilter(query)).has(states[0].entries[0])

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['tony.address.zip = 4040'])
  assert.equal(isHighlighted('tony.address.zip = *'), true)
  assert.equal(isHighlighted('tony.address.zip = 4040'), true)
  assert.equal(isHighlighted('Address.zip = *'), true)
  assert.equal(isHighlighted('tony.zip = *'), false)
  assert.equal(isHighlighted('tony.address.zip = 1010'), false)
})

test('matches nested array and method-parameter aliases', () => {
  const objectBefore = {
    kind: 'HeapObject' as const,
    id: 6,
    type: 'example.Holder',
    faked: false,
    fields: [{
      kind: 'Var' as const,
      name: 'items',
      type: 'int[]',
      value: reference(7),
      changed: false,
      class: 'example.Holder'
    }]
  }
  const arrayBefore = {
    kind: 'HeapArray' as const,
    id: 7,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 7,
      type: 'int',
      value: primitive('0'),
      index: 1,
      changed: false
    }]
  }
  const arrayAfter = {
    ...arrayBefore,
    elements: [{
      ...arrayBefore.elements[0],
      value: primitive('4'),
      changed: true
    }]
  }
  const parameterFrame = frame([local('itemsParameter', reference(7), false)])
  const callerFrame = frame([local('holder', reference(6), false)])
  const state = processedState(
    [callerFrame, parameterFrame],
    [objectBefore, arrayBefore],
    [{
      ...objectBefore,
      fields: [{
        ...objectBefore.fields[0],
        value: reference(7)
      }]
    }, arrayAfter]
  )
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['holder.items[1] = 4'])
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('holder.items[1] = *')).has(states[0].entries[0]),
    true
  )
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('itemsParameter[1] = *')).has(states[0].entries[0]),
    true
  )
})

test('keeps changed arrays visible when no source alias can be resolved', () => {
  const arrayBefore = {
    kind: 'HeapArray' as const,
    id: 8,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 8,
      type: 'int',
      value: primitive('0'),
      index: 0,
      changed: false
    }]
  }
  const arrayAfter = {
    ...arrayBefore,
    elements: [{
      ...arrayBefore.elements[0],
      value: primitive('1'),
      changed: true
    }]
  }
  const state = processedState([], [arrayBefore], [arrayAfter])
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['Unknown[0] = 1'])
  assert.equal(
    findHighlightedHistoryEntries(states, parseDslFilter('Unknown[0] = *')).has(states[0].entries[0]),
    false
  )
})

test('hides the internal array of a new String but keeps user array init steps', () => {
  // `String text = "a"` creates a String and its internal byte array; `new int[1]` creates a user array.
  const backingArray = {
    kind: 'HeapArray' as const,
    id: 6,
    type: 'byte[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 6,
      type: 'byte',
      value: primitive('97'),
      index: 0,
      changed: true
    }]
  }
  const heapString = {
    kind: 'HeapString' as const,
    id: 5,
    type: 'java.lang.String',
    faked: false,
    string: 'a',
    vizString: 'a',
    charArr: {
      kind: 'Var' as const,
      name: 'value',
      type: 'byte[]',
      value: reference(6),
      changed: true,
      class: 'java.lang.String'
    }
  }
  const userArray = {
    kind: 'HeapArray' as const,
    id: 7,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 7,
      type: 'int',
      value: primitive('0'),
      index: 0,
      changed: true
    }]
  }
  const state = processedState(
    [frame([local('text', reference(5), true), local('numbers', reference(7), true)])],
    [],
    [heapString, backingArray, userArray]
  )
  const states = buildFilteredHistoryStates({
    trace: [state],
    showFieldAssignments: true,
    showArrayInitialization: true,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), [
    'text = reference 5',
    'numbers = reference 7',
    'numbers[0] = 0'
  ])
})

test('clears state-index alias caches before reusing indexes for a new trace', () => {
  const firstObject = {
    kind: 'HeapObject' as const,
    id: 1,
    type: 'First',
    faked: false,
    fields: []
  }
  const secondObject = {
    kind: 'HeapObject' as const,
    id: 2,
    type: 'Second',
    faked: false,
    fields: []
  }
  const firstState = processedState(
    [frame([local('first', reference(1), false)])],
    [],
    [firstObject]
  )
  // Nothing refers to the second object before execution, so the stale alias index after execution is the only source.
  const secondState = {
    ...processedState([frame([local('second', reference(2), false)])], [], [secondObject]),
    stackBeforeExecution: []
  }
  const lookup = createHistoryLookup()

  assert.equal(lookup.getDisplayName(1, firstState), 'first')
  assert.equal(lookup.getDisplayName(2, secondState), 'Unknown')

  lookup.clear()
  assert.equal(lookup.getDisplayName(2, secondState), 'second')
})

test('writes nested classes as in the source code and matches both spellings in filters', () => {
  assert.equal(getDisplayClassName('HelloWorld$Counter'), 'HelloWorld.Counter')
  assert.equal(getDisplayClassName('pkg.Outer$Counter'), 'Outer.Counter')
  const targets = getStaticFieldTargets('HelloWorld$Counter', 'count')
  assert.ok(targets.includes('HelloWorld$Counter.count'))
  assert.ok(targets.includes('HelloWorld.Counter.count'))

  const staticField = {
    kind: 'Var' as const,
    name: 'count',
    type: 'int',
    value: primitive('1'),
    changed: false,
    class: 'HelloWorld$Counter'
  }
  const changedState = {
    ...processedState([frame([])]),
    loadedClassesBeforeExecution: [{
      kind: 'LoadedClass' as const,
      class: 'HelloWorld$Counter',
      staticFields: [staticField]
    }],
    loadedClassesAfterExecution: [{
      kind: 'LoadedClass' as const,
      class: 'HelloWorld$Counter',
      staticFields: [{ ...staticField, value: primitive('5'), changed: true }]
    }]
  }
  const states = buildFilteredHistoryStates({
    trace: [firstStep, changedState],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['HelloWorld.Counter.count = 5'])
  for (const filter of ['HelloWorld$Counter.count = 5', 'HelloWorld.Counter.count = 5']) {
    assert.equal(
      findHighlightedHistoryEntries(states, parseDslFilter(filter)).has(states[0].entries[0]),
      true,
      filter
    )
  }
})

test('writes entries reached through a static field of a nested class as in the source code', () => {
  const arrayBefore = {
    kind: 'HeapArray' as const,
    id: 4,
    type: 'int[]',
    faked: false,
    elements: [{
      kind: 'HeapArrayElementVar' as const,
      arrayId: 4,
      type: 'int',
      value: primitive('0'),
      index: 0,
      changed: false
    }]
  }
  const arrayAfter = {
    ...arrayBefore,
    elements: [{ ...arrayBefore.elements[0], value: primitive('5'), changed: true }]
  }
  const counterClass = {
    kind: 'LoadedClass' as const,
    class: 'HelloWorld$Counter',
    staticFields: [{
      kind: 'Var' as const,
      name: 'arr',
      type: 'int[]',
      value: reference(4),
      changed: false,
      class: 'HelloWorld$Counter'
    }]
  }
  const state = {
    ...processedState([], [arrayBefore], [arrayAfter]),
    loadedClassesBeforeExecution: [counterClass],
    loadedClassesAfterExecution: [counterClass]
  }
  const states = buildFilteredHistoryStates({
    trace: [firstStep, state],
    showFieldAssignments: true,
    showArrayInitialization: true,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states[0].entries.map(entry => entry.text), ['HelloWorld.Counter.arr[0] = 5'])
  for (const filter of ['HelloWorld$Counter.arr[0] = 5', 'HelloWorld.Counter.arr[0] = 5']) {
    assert.equal(
      findHighlightedHistoryEntries(states, parseDslFilter(filter)).has(states[0].entries[0]),
      true,
      filter
    )
  }
})

test('labels shown methods of nested classes as in the source code and keeps the JVM name as key', () => {
  const asts = [{
    file: {
      classes: [{
        name: 'HelloWorld$Node',
        methods: [{ name: 'get', signature: 'int get ()' }]
      }]
    }
  }] as unknown as AbstractSyntaxTree[]

  assert.deepEqual(buildShownMethodFilters(asts, []), [
    { key: 'HelloWorld$Node.int get ()', shown: true, label: 'HelloWorld.Node.int get ()' }
  ])
})

/**
 * The processed trace of `Node node = new Node(5);` in `main`, as stepping into the one-line constructor
 * `Node(int value) { this.value = value; }` records it. Step 0 enters the constructor and creates the object with
 * the default value 0; step 1 assigns 5 and returns, so the object is kept as `faked` because no variable refers
 * to it yet; step 2 stores it in `node`. `constructorStep` is the index of the first step; with 1, the trace starts
 * with one step in `main` before the constructor call.
 */
function constructorTrace (constructorStep: number): ProcessedTraceState[] {
  const nodeField = (value: string, changed: boolean, faked = false) => ({
    kind: 'HeapObject' as const,
    id: 7,
    type: 'HelloWorld$Node',
    faked,
    fields: [{ kind: 'Var' as const, name: 'value', type: 'int', value: primitive(value), changed, heapObjectId: 7 }]
  })
  const mainFrame = (localVariables: LocalVar[] = []): StackFrame => ({
    ...frame(localVariables),
    class: 'HelloWorld',
    method: 'main',
    displaySignature: 'main(String[])'
  })
  const constructorFrame: StackFrame = {
    ...frame([{ ...local('value', primitive('5'), true), type: 'int', class: 'HelloWorld$Node', method: '<init>' }]),
    class: 'HelloWorld$Node',
    method: '<init>',
    displaySignature: 'Node(int)',
    this: reference(7)
  }
  const nodeLocal = (changed: boolean) => ({ ...local('node', reference(7), changed), type: 'HelloWorld$Node' })
  const step = (
    stackBeforeExecution: StackFrame[],
    stackAfterExecution: StackFrame[],
    heapBeforeExecution: HeapItem[],
    heapAfterExecution: HeapItem[]
  ): ProcessedTraceState => ({
    ...processedState(stackAfterExecution, heapBeforeExecution, heapAfterExecution),
    stackBeforeExecution
  })

  const steps = [
    step([mainFrame()], [mainFrame(), constructorFrame], [], [nodeField('0', true)]),
    step([mainFrame(), constructorFrame], [mainFrame()], [nodeField('0', true)], [nodeField('5', true, true)]),
    step([mainFrame()], [mainFrame([nodeLocal(true)])], [nodeField('5', true, true)], [nodeField('5', false)])
  ]
  const before = constructorStep === 0 ? [] : [step([mainFrame()], [mainFrame()], [], [])]
  return [...before, ...steps].map((state, stateIndex) => ({ ...state, stateIndex }))
}

function buildConstructorHistory (trace: ProcessedTraceState[], showObjectInitialization = false) {
  return buildFilteredHistoryStates({
    trace,
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter: createHistoryFormatter(trace),
    lookup: createHistoryLookup()
  })
}

test('lists the constructor call, the value the constructor assigns, and the new object with its arguments', () => {
  const states = buildConstructorHistory(constructorTrace(0))

  assert.deepEqual(states.map(state => state.entries.map(entry => entry.text)), [
    ['Constructor: new HelloWorld.Node(value=5)'],
    ['this.value = 5'],
    ['node = HelloWorld.Node(5)']
  ])
  const assignment = states[1].entries[0]
  for (const filter of ['this.value = 5', 'HelloWorld.Node.value = 5', 'this<HelloWorld.Node>.value = 5']) {
    assert.equal(findHighlightedHistoryEntries(states, parseDslFilter(filter)).has(assignment), true, filter)
  }
})

test('lists no default field value for a constructor called after the first step', () => {
  const states = buildConstructorHistory(constructorTrace(1))

  assert.deepEqual(states.map(state => state.entries.map(entry => entry.text)), [
    ['Constructor: new HelloWorld.Node(value=5)'],
    ['this.value = 5'],
    ['node = HelloWorld.Node(5)']
  ])
})

// JW-917: "Show Object Init Steps" lists the default values of a new object's fields below the constructor call.

test('lists the default field values of a new object, indented below the constructor call, when object init steps are shown', () => {
  const states = buildConstructorHistory(constructorTrace(0), true)

  assert.deepEqual(states.map(state => state.entries.map(entry => [entry.text, entry.extraIndent])), [
    [['Constructor: new HelloWorld.Node(value=5)', 0], ['this.value = 0', 1]],
    [['this.value = 5', 0]],
    [['node = HelloWorld.Node(5)', 0]]
  ])
  const defaultValue = states[0].entries[1]
  assert.equal(findHighlightedHistoryEntries(states, parseDslFilter('this.value = 0')).has(defaultValue), true)
})

test('lists no default field values when field assignments are hidden, even with object init steps shown', () => {
  const trace = constructorTrace(0)
  const states = buildFilteredHistoryStates({
    trace,
    showFieldAssignments: false,
    showArrayInitialization: false,
    showObjectInitialization: true,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter: createHistoryFormatter(trace),
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states.map(state => state.entries.map(entry => entry.text)), [
    ['Constructor: new HelloWorld.Node(value=5)'],
    ['node = HelloWorld.Node(5)']
  ])
})

// JW-922: a double write whose display text is shortened to the same `0.300000…` is still a write.

test('lists a field write whose shortened display text equals the previous one', () => {
  const box = (value: string, changed: boolean) => ({
    kind: 'HeapObject' as const,
    id: 4,
    type: 'HelloWorld$Box',
    faked: false,
    fields: [{
      kind: 'Var' as const,
      name: 'd',
      type: 'double',
      value: { ...primitive(value), vizValue: '0.300000…' },
      changed,
      heapObjectId: 4
    }]
  })
  const boxLocal = { ...local('b', reference(4), false), type: 'HelloWorld$Box' }
  const trace = [processedState([frame([boxLocal])], [box('0.30000000000000004', false)], [box('0.3000000000000001', true)])]
  const states = buildFilteredHistoryStates({
    trace,
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: () => undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  })

  assert.deepEqual(states.map(state => state.entries.map(entry => entry.text)), [['b.d = 0.300000…']])
})

// JW-922: the first step lists the initial value of every static field at its declaration line.

test('lists the initial static values at their declarations before the entries of the first step', () => {
  const counterClass = (value: string, changed: boolean, isHeapTraversalStop = false, className = 'HelloWorld') => ({
    kind: 'LoadedClass' as const,
    class: className,
    staticFields: [{ kind: 'Var' as const, name: 'counter', type: 'int', value: primitive(value), changed, class: className }],
    isHeapTraversalStop,
    isJavaDataStructure: false,
    hasCollectedFields: true
  })
  const first = {
    ...processedState([frame([local('x', primitive('1'), true)])]),
    loadedClassesBeforeExecution: [counterClass('5', false), counterClass('7', false, true, 'java.util.Cache')],
    loadedClassesAfterExecution: [counterClass('5', false), counterClass('7', false, true, 'java.util.Cache')]
  }
  const options = {
    trace: [first],
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    getStaticFieldDeclaration: (className: string, fieldName: string) =>
      className === 'HelloWorld' && fieldName === 'counter' ? { localUri: 'HelloWorld.java', line: 2 } : undefined,
    isShownMethod: () => true,
    formatter,
    lookup: createHistoryLookup()
  }
  const states = buildFilteredHistoryStates(options)

  assert.deepEqual(states[0].entries.map(entry => [entry.text, entry.location]), [
    ['HelloWorld.counter = 5', { localUri: 'HelloWorld.java', line: 2 }],
    ['x = 1', undefined]
  ])
  assert.equal(findHighlightedHistoryEntries(states, parseDslFilter('HelloWorld.counter = 5')).has(states[0].entries[0]), true)
  assert.deepEqual(buildFilteredHistoryStates({ ...options, showFieldAssignments: false })[0].entries.map(entry => entry.text), ['x = 1'])
})

test('finds the declaration of a static field by the JVM class name', () => {
  const asts = [{
    localFileUri: 'HelloWorld.java',
    file: { classes: [{ name: 'HelloWorld$Node', staticFieldLines: { count: 4 } }] }
  }] as unknown as AbstractSyntaxTree[]
  const lookup = createStaticFieldDeclarationLookup(asts)

  assert.deepEqual(lookup('HelloWorld$Node', 'count'), { localUri: 'HelloWorld.java', line: 4 })
  assert.equal(lookup('HelloWorld$Node', 'other'), undefined)
  assert.equal(lookup('HelloWorld', 'count'), undefined)
})
