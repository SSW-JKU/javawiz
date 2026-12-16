import type { strict as StrictAssert } from 'node:assert'
import { Trace } from '@/debugger/Trace'
import { SequenceDiagramHistory } from '@/components/TheSequenceDiagram/SequenceDiagramHistory'
import { getArrowHoverInfos, getBoxHoverInfos } from '@/components/TheSequenceDiagram/hover'
import { createHoverClass, createHoverMethodCall } from '@/hover/hoverinfo-builder'
import type { HoverInfo, HoverMethodCall } from '@/hover/types'
import type { InputBufferInfo, LoadedClass, MarbleDiagramDataCollection, StackFrame, TraceState } from '@/dto/TraceState'

// Every Sequence Diagram View box, call arrow, and return arrow of a method call sends the same two hovered elements:
// the call (identified by its entry state index and stack depth) and its receiver, here the class of static methods.
// `main` runs in class Sum; `sum` and `foo` run in class Helper, so their calls go from one lifeline to another.

function loadedClass (name: string): LoadedClass {
  return { kind: 'LoadedClass', class: name, staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true }
}

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo', past: '', future: '', done: false, latestValue: '', latestMethod: '', traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = { kind: 'MarbleDiagramDataCollection', streams: [] }

function frame (method: string, line: number): StackFrame {
  const signature = method === 'main' ? 'void main (String[] args)' : `int ${method} (int n)`
  const clazz = method === 'main' ? 'Sum' : 'Helper'
  return {
    kind: 'StackFrame', line, class: clazz, method, signature, displaySignature: signature,
    localVariables: [], conditionValues: [], arrayAccessValues: [], internal: false, displayText: `${clazz}.${method}()`
  } as StackFrame
}

function state (stack: StackFrame[]): TraceState {
  return {
    kind: 'TraceState', sourceFileUri: 'Sum.java', line: stack.at(-1)!.line, stack, heap: [], loadedClasses: [loadedClass('Sum'), loadedClass('Helper')],
    output: '', error: '', input: '', inputBufferInfo, stepProcessingTime: 0, timeSinceLastStep: 0, streamVisualizationData
  }
}

const main = () => frame('main', 11)
const sum = (line: number) => frame('sum', line)
const foo = (line: number) => frame('foo', line)

/** `main` calls `sum(2)`, which recursively calls `sum(1)` and `sum(0)`; then all calls return. */
const recursion: StackFrame[][] = [
  [main()], //                                0
  [main(), sum(3)], //                        1: sum(2) entered, depth 1
  [main(), sum(6)], //                        2
  [main(), sum(6), sum(3)], //                3: sum(1) entered, depth 2
  [main(), sum(6), sum(6)], //                4
  [main(), sum(6), sum(6), sum(3)], //        5: sum(0) entered, depth 3
  [main(), sum(6), sum(6), sum(4)], //        6
  [main(), sum(6), sum(6)], //                7: sum(0) returned
  [main(), sum(6), sum(7)], //                8
  [main(), sum(6)], //                        9: sum(1) returned
  [main(), sum(7)], //                        10
  [main()], //                                11: sum(2) returned
  [main()] //                                 12
]

/** `main` calls `foo()` twice in a row: two different calls at the same depth. */
const twoCalls: StackFrame[][] = [
  [main()], //                 0
  [main(), foo(20)], //        1: first foo entered
  [main()], //                 2: first foo returned
  [main(), foo(20)], //        3: second foo entered
  [main(), foo(21)], //        4
  [main()] //                  5: second foo returned
]

function historyOf (stacks: StackFrame[][]): { history: SequenceDiagramHistory, trace: Trace } {
  // In the app, every state passes through Trace first, which sets the entry state indices.
  const trace = new Trace()
  stacks.forEach(stack => trace.addTraceStates([state(stack)]))
  const history = new SequenceDiagramHistory()
  history.addRecordedBatches(trace.trace, trace.getBatchStartIndices())
  return { history, trace }
}

const call = (method: string, depth: number, entry: number): HoverInfo[] => {
  const clazz = method === 'main' ? 'Sum' : 'Helper'
  return [createHoverMethodCall(clazz, method, depth, entry), createHoverClass(clazz)]
}

/** The boxes and call arrows of the recursion carry the call of the frame they were created for. */
export function assertBoxesAndCallArrowsCarryTheirCall (assert: typeof StrictAssert): void {
  const { history } = historyOf(recursion)
  const last = recursion.length - 1
  const boxes = history.getBoxes(last)
  const mainBox = boxes.find(box => box.callArrow?.kind === 'CallMain')!
  const sumBoxes = boxes.filter(box => box.callArrow?.kind === 'Call').sort((a, b) => a.start - b.start)
  assert.deepEqual(getBoxHoverInfos(mainBox), call('main', 0, 0), 'main box')
  assert.ok(sumBoxes.length >= 2, 'the history draws the boxes of sum(2) and sum(1)')
  assert.deepEqual(getBoxHoverInfos(sumBoxes[0]), call('sum', 1, 1), 'box of sum(2)')
  assert.deepEqual(getBoxHoverInfos(sumBoxes[1]), call('sum', 2, 3), 'box of sum(1)')
  for (const box of sumBoxes)
    assert.deepEqual(getArrowHoverInfos(box.callArrow!), getBoxHoverInfos(box), `call arrow of the box at ${box.start} sends the same call`)
}

/**
 * A return arrow sends the call of the frame that was popped, with the depth and entry state index
 * the call had when it was entered, also though that frame is no longer on the stack.
 */
export function assertReturnArrowsCarryThePoppedCall (assert: typeof StrictAssert): void {
  const { history, trace } = historyOf(recursion)
  const stateOfTime = history.getTimeIdxStateIdxMap()
  const returns = history.getArrows(recursion.length - 1).filter(arrow => arrow.kind === 'Return')
  assert.ok(returns.length >= 1, `the history draws return arrows, got ${returns.length}`)
  for (const arrow of returns) {
    const stateIndex = stateOfTime.get(arrow.time!)!
    const popped = trace.trace[stateIndex - 1].stack.at(-1) as StackFrame & { entryStateIndex: number }
    const depth = trace.trace[stateIndex - 1].stack.length - 1
    assert.deepEqual(getArrowHoverInfos(arrow), call('sum', depth, popped.entryStateIndex), `return arrow at state ${stateIndex}`)
  }
}

/** Two calls of foo one after the other at the same depth are two different calls. */
export function assertTwoCallsInARowDiffer (assert: typeof StrictAssert): void {
  const { history } = historyOf(twoCalls)
  const fooBoxes = history.getBoxes(twoCalls.length - 1)
    .filter(box => box.callArrow?.kind === 'Call')
    .sort((a, b) => a.start - b.start)
  assert.equal(fooBoxes.length, 2, 'two foo boxes')
  assert.deepEqual(getBoxHoverInfos(fooBoxes[0]), call('foo', 1, 1), 'first foo call')
  assert.deepEqual(getBoxHoverInfos(fooBoxes[1]), call('foo', 1, 3), 'second foo call')
  const returns = history.getArrows(twoCalls.length - 1).filter(arrow => arrow.kind === 'Return')
  assert.deepEqual(returns.map(getArrowHoverInfos), [call('foo', 1, 1), call('foo', 1, 3)], 'each return arrow sends its own call')
}

/** `main` calls `a`, which calls `b` and `c`; two frames are pushed at once and two are popped at once. */
const multiFrameSteps: StackFrame[][] = [
  [main()], //                                0
  [main(), frame('a', 30)], //                1: a entered
  [main(), frame('a', 31), frame('b', 40), frame('c', 50)], // 2: b and c entered in one step
  [main(), frame('a', 32)], //                3: c and b returned in one step
  [main()] //                                 4: a returned
]

/** A call as `method@depth#entryStateIndex`, for example `sum@1#1`. */
function callText (call: HoverMethodCall | undefined): string {
  return call ? `${call.method}@${call.stackDepth}#${call.entryStateIndex}` : '-'
}

/**
 * Everything the Sequence Diagram View draws after the last state, as short text lines, to compare the whole diagram.
 * Example line: `Call 'int sum (int n)' 0->1 box 0->1 depth 0->0 time 4 line 11 call sum@1#1`.
 */
function outline (history: SequenceDiagramHistory, stateIndex: number): string[] {
  return [
    ...history.getLifeLines(stateIndex).map(l => `LifeLine ${l.index} '${l.label}' ${l.className} start ${l.start}`),
    ...history.getArrows(stateIndex).map(a =>
      `${a.kind} '${a.label}' ${a.from?.index}->${a.to?.index} box ${a.fromBoxIndex}->${a.toBoxIndex} ` +
      `depth ${a.fromDepth}->${a.toDepth} time ${a.time} line ${a.line} call ${callText(a.call)}`),
    ...history.getBoxes(stateIndex).map(b => `Box ${b.index} lifeLine ${b.lifeLine.index} ${b.start}..${b.end} depth ${b.depth} call ${callText(b.call)}`)
  ]
}

/** The diagrams of the fixtures above, recorded before JW-827 turned the stack order around. */
const expectedOutlines: Record<string, string[]> = {
  recursion: [
    'LifeLine 0 \'Sum\' Sum start 1',
    'LifeLine 1 \'Helper\' Helper start 3',
    'CallMain \'void main (String[] args)\' 0->0 box 0->0 depth 0->0 time 2 line 11 call main@0#0',
    'Call \'int sum (int n)\' 0->1 box 0->1 depth 0->0 time 4 line 11 call sum@1#1',
    'Call \'int sum (int n)\' 1->1 box 1->2 depth 1->1 time 5 line 6 call sum@2#3',
    'Return \'return\' 1->0 box 1->0 depth 0->0 time 6 line 11 call sum@1#1',
    'Box 0 lifeLine 0 2..undefined depth 0 call main@0#0',
    'Box 1 lifeLine 1 4..6 depth 0 call sum@1#1',
    'Box 2 lifeLine 1 5..undefined depth 1 call sum@2#3',
    'Box 3 lifeLine 1 6..undefined depth 2 call sum@3#5'
  ],
  twoCalls: [
    'LifeLine 0 \'Sum\' Sum start 1',
    'LifeLine 1 \'Helper\' Helper start 3',
    'CallMain \'void main (String[] args)\' 0->0 box 0->0 depth 0->0 time 2 line 11 call main@0#0',
    'Call \'int foo (int n)\' 0->1 box 0->1 depth 0->0 time 4 line 11 call foo@1#1',
    'Return \'return\' 1->0 box 1->0 depth 0->0 time 5 line 11 call foo@1#1',
    'Call \'int foo (int n)\' 0->1 box 0->2 depth 0->0 time 6 line 11 call foo@1#3',
    'Return \'return\' 1->0 box 2->0 depth 0->0 time 7 line 11 call foo@1#3',
    'Box 0 lifeLine 0 2..undefined depth 0 call main@0#0',
    'Box 1 lifeLine 1 4..5 depth 0 call foo@1#1',
    'Box 2 lifeLine 1 6..7 depth 0 call foo@1#3'
  ],
  multiFrameSteps: [
    'LifeLine 0 \'Sum\' Sum start 1',
    'LifeLine 1 \'Helper\' Helper start 3',
    'CallMain \'void main (String[] args)\' 0->0 box 0->0 depth 0->0 time 2 line 11 call main@0#0',
    'Call \'int a (int n)\' 0->1 box 0->1 depth 0->0 time 4 line 11 call a@1#1',
    'Call \'int c (int n)\' 1->1 box 1->2 depth 1->1 time 5 line 30 call c@3#2',
    'Call \'int b (int n)\' 1->1 box 2->3 depth 2->2 time 6 line 30 call b@2#2',
    'Return \'return\' 1->1 box 3->2 depth 2->2 time 7 line 32 call c@3#2',
    'Return \'return\' 1->1 box 2->1 depth 1->1 time 8 line 32 call b@2#2',
    'Return \'return\' 1->0 box 1->0 depth 0->0 time 9 line 11 call a@1#1',
    'Box 0 lifeLine 0 2..undefined depth 0 call main@0#0',
    'Box 1 lifeLine 1 4..9 depth 0 call a@1#1',
    'Box 2 lifeLine 1 5..8 depth 1 call c@3#2',
    'Box 3 lifeLine 1 6..7 depth 2 call b@2#2'
  ]
}

/** The whole diagram stays the same with the stack listed `main` first (JW-827). */
export function assertDiagramsUnchanged (assert: typeof StrictAssert): void {
  const fixtures: Record<string, StackFrame[][]> = { recursion, twoCalls, multiFrameSteps }
  for (const [name, stacks] of Object.entries(fixtures)) {
    const { history } = historyOf(stacks)
    assert.deepEqual(outline(history, stacks.length - 1), expectedOutlines[name], name)
  }
}

