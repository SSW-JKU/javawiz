import type { strict as StrictAssert } from 'node:assert'
import { Trace } from '@/debugger/Trace'
import type { InputBufferInfo, LoadedClass, MarbleDiagramDataCollection, StackFrame, TraceState } from '@/dto/TraceState'

// Each stack frame gets the index of the trace state in which it was entered (`entryStateIndex`).
// The states below list `main` first and the innermost frame last, as the backend sends them.

function loadedClass (name: string): LoadedClass {
  return { kind: 'LoadedClass', class: name, staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true }
}

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo', past: '', future: '', done: false, latestValue: '', latestMethod: '', traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = { kind: 'MarbleDiagramDataCollection', streams: [] }

function frame (method: string, line = 1): StackFrame {
  return {
    kind: 'StackFrame', line, class: 'Example', method, signature: '()V', displaySignature: `void ${method} ()`,
    localVariables: [], conditionValues: [], arrayAccessValues: [], internal: false, displayText: `Example.${method}()`
  } as StackFrame
}

function state (stack: StackFrame[]): TraceState {
  return {
    kind: 'TraceState', sourceFileUri: 'Example.java', line: stack.at(-1)!.line, stack, heap: [], loadedClasses: [loadedClass('Example')],
    output: '', error: '', input: '', inputBufferInfo, stepProcessingTime: 0, timeSinceLastStep: 0, streamVisualizationData
  }
}

/** The stack of each state (`main` first) and the entry state index expected for each of its frames. */
const steps: { stack: string[], entries: number[] }[] = [
  { stack: ['main'], entries: [0] }, //                         0
  { stack: ['main', 'foo'], entries: [0, 1] }, //               1: main calls foo
  { stack: ['main', 'foo'], entries: [0, 1] }, //               2: foo continues
  { stack: ['main'], entries: [0] }, //                         3: foo returned
  { stack: ['main', 'foo'], entries: [0, 4] }, //               4: main calls foo again: a different call at the same depth
  { stack: ['main', 'foo', 'bar'], entries: [0, 4, 5] }, //     5: foo calls bar
  { stack: ['main', 'foo'], entries: [0, 4] }, //               6: bar returned, foo continues
  { stack: ['main', 'baz'], entries: [0, 7] }, //               7: another method at depth 1 in the very next state
  { stack: ['main', 'baz', 'foo'], entries: [0, 7, 8] }, //     8: baz calls foo
  { stack: ['main', 'qux', 'foo'], entries: [0, 9, 9] }, //     9: a new frame at depth 1 makes the frame above it new as well
  { stack: ['main', 'qux', 'foo', 'foo'], entries: [0, 9, 9, 10] } // 10: recursion
]

function entriesOf (trace: Trace): number[][] {
  return trace.trace.map(s => s.stack.map(f => (f as StackFrame & { entryStateIndex: number }).entryStateIndex))
}

/** Every frame gets the index of the state in which it was entered, whether states arrive one by one or in batches. */
export function runEntryStateIndexAssertions (assert: typeof StrictAssert): void {
  const expected = steps.map(step => step.entries)

  const oneByOne = new Trace()
  steps.forEach(step => oneByOne.addTraceStates([state(step.stack.map(m => frame(m)))]))
  assert.deepEqual(entriesOf(oneByOne), expected, 'states added one by one')

  const batched = new Trace()
  const all = steps.map(step => state(step.stack.map(m => frame(m))))
  batched.addTraceStates(all.slice(0, 3))
  batched.addTraceStates(all.slice(3, 8))
  batched.addTraceStates(all.slice(8))
  assert.deepEqual(entriesOf(batched), expected, 'states added in batches')
}

/** The processed states that the views show carry the same entry state indices. */
export function runProcessedStateAssertions (assert: typeof StrictAssert): void {
  const trace = new Trace()
  trace.addTraceStates(steps.map(step => state(step.stack.map(m => frame(m)))))
  const shown = trace.getTraceData(5, 4)?.processedTraceState?.stackAfterExecution
    .map(f => (f as StackFrame & { entryStateIndex: number }).entryStateIndex)
  assert.deepEqual(shown, [0, 4, 5], 'the stack shown at state 5 has the entry indices of state 5')
}
