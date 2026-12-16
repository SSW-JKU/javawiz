import type { strict as StrictAssert } from 'node:assert'
import { Trace } from '@/debugger/Trace'
import { SequenceDiagramHistory } from '@/components/TheSequenceDiagram/SequenceDiagramHistory'
import { getLifeLineClassWithoutPackageAndOuterClass } from '@/components/TheSequenceDiagram/data-utils'
import type { Arrow, LifeLine } from '@/components/TheSequenceDiagram/types'
import type {
  HeapObject, InputBufferInfo, LoadedClass, LocalVar, MarbleDiagramDataCollection, StackFrame, TraceState, Val
} from '@/dto/TraceState'

// The states the debugger sends for this program, stepped into from start to end:
//
//   public class HelloWorld {
//     static class Node {
//       int val;
//       Node next;
//       Node(int val) { this.val = val; }
//       int sum() { return next == null ? val : val + next.sum(); }
//     }
//     public static void main(String[] args) {
//       Node head = new Node(1);       // line 10
//       head.next = new Node(2);       // line 11
//       int total = head.sum();        // line 12
//       System.out.println(total);     // line 13
//     }
//   }
//
// The nested class arrives as `HelloWorld$Node`. While a constructor runs, no variable refers to the new object yet.

const NODE = 'HelloWorld$Node'
const HEAD = 436
const SECOND = 437

function loadedClass (name: string): LoadedClass {
  return { kind: 'LoadedClass', class: name, staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true }
}

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo', past: '', future: '', done: false, latestValue: '', latestMethod: '', traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = { kind: 'MarbleDiagramDataCollection', streams: [] }

const ref = (reference: number): Val => ({ kind: 'ReferenceVal', reference })
const nullVal: Val = { kind: 'NullVal', null: null }
const int = (value: number): Val => ({ kind: 'PrimitiveVal', primitiveValue: `${value}`, vizValue: `${value}` })

function local (name: string, type: string, value: Val): LocalVar {
  return { kind: 'Var', name, type, value, class: 'HelloWorld', method: 'main(...)', changed: false } as LocalVar
}

function node (id: number, val: number, next: number | null): HeapObject {
  return {
    kind: 'HeapObject', id, type: NODE, faked: false,
    fields: [
      { kind: 'Var', name: 'val', type: 'int', value: int(val), heapObjectId: id, changed: false },
      { kind: 'Var', name: 'next', type: NODE, value: next === null ? nullVal : ref(next), heapObjectId: id, changed: false }
    ]
  } as HeapObject
}

function frame (clazz: string, method: string, displaySignature: string, line: number, self: number | null, localVariables: LocalVar[] = []): StackFrame {
  return {
    kind: 'StackFrame', line, class: clazz, method, signature: '', displaySignature, genericSignature: null,
    localVariables, conditionValues: [], arrayAccessValues: [], this: self === null ? null : ref(self), internal: false,
    displayText: `${clazz}.${method}(...)`
  } as StackFrame
}

/** `main` at a line, with the locals `head` and `total` once they are set. */
function main (line: number, head: boolean): StackFrame {
  const locals = [local('args', 'java.lang.String[]', ref(434))]
  if (head) locals.push(local('head', NODE, ref(HEAD)))
  return frame('HelloWorld', 'main', 'void main (String[] args)', line, null, locals)
}
const constructor = (self: number) => frame(NODE, '<init>', 'void <init> (int val)', 5, self)
const sum = (self: number) => frame(NODE, 'sum', 'int sum ()', 6, self)

function state (stack: StackFrame[], heap: HeapObject[]): TraceState {
  return {
    kind: 'TraceState', sourceFileUri: 'HelloWorld.java', line: stack.at(-1)!.line, stack, heap,
    loadedClasses: [loadedClass('HelloWorld'), loadedClass(NODE)],
    output: '', error: '', input: '', inputBufferInfo, stepProcessingTime: 0, timeSinceLastStep: 0, streamVisualizationData
  }
}

function states (): TraceState[] {
  const first = node(HEAD, 1, null)
  const firstUnset = node(HEAD, 0, null)
  const secondUnset = node(SECOND, 0, null)
  const second = node(SECOND, 2, null)
  const linked = node(HEAD, 1, SECOND)
  return [
    state([main(10, false)], []), //                                       0
    state([main(10, false), constructor(HEAD)], [firstUnset]), //          1: new Node(1) entered
    state([main(10, false)], [first]), //                                  2
    state([main(11, true)], [first]), //                                   3
    state([main(11, true), constructor(SECOND)], [secondUnset, first]), // 4: new Node(2) entered
    state([main(11, true)], [first, second]), //                           5
    state([main(12, true)], [linked, second]), //                          6
    state([main(12, true), sum(HEAD)], [linked, second]), //               7: head.sum() entered
    state([main(12, true), sum(HEAD), sum(SECOND)], [second, linked]), //  8: next.sum() entered
    state([main(12, true), sum(HEAD)], [linked, second]), //               9
    state([main(12, true)], [linked, second]), //                          10
    state([main(13, true)], [linked, second]), //                          11
    state([main(14, true)], [linked, second]) //                           12
  ]
}

function diagram (): { arrows: Arrow[], lifeLines: LifeLine[] } {
  // In the app, every state passes through Trace first, which sets the entry state indices.
  const trace = new Trace()
  states().forEach(s => trace.addTraceStates([s]))
  const history = new SequenceDiagramHistory()
  history.addRecordedBatches(trace.trace, trace.getBatchStartIndices())
  const last = trace.trace.length - 1
  return { arrows: history.getArrows(last).filter(a => !a.isHidden), lifeLines: history.getLifeLines(last) }
}

const constructorArrows = (arrows: Arrow[]) => arrows.filter(a => a.kind === 'Constructor').sort((a, b) => a.time! - b.time!)

/** Both constructor arrows name the constructed class, and both object lifelines have it as their class. */
export function assertConstructorArrowsNameTheConstructedClass (assert: typeof StrictAssert): void {
  const { arrows } = diagram()
  const constructors = constructorArrows(arrows)
  assert.deepEqual(constructors.map(a => a.label), ['Node ()', 'Node ()'], 'constructor arrow labels')
  assert.deepEqual(constructors.map(a => a.to?.heapObjectId), [HEAD, SECOND], 'each arrow goes to the lifeline of its object')
  assert.deepEqual(constructors.map(a => getLifeLineClassWithoutPackageAndOuterClass(a.to!.className)), ['Node', 'Node'],
    'class shown in the header of each object lifeline')
}

/**
 * A constructor arrow is drawn lower than other arrows, so that it points at the header of the new lifeline
 * one time step later. It must therefore come right before that lifeline's start, and the next arrow after it.
 */
export function assertConstructorArrowsPointAtTheNewHeader (assert: typeof StrictAssert): void {
  const { arrows } = diagram()
  const constructors = constructorArrows(arrows)
  for (const arrow of constructors)
    assert.equal(arrow.time, arrow.to!.start - 1, `'${arrow.label}' at time ${arrow.time} for the lifeline that starts at ${arrow.to!.start}`)
  const firstCall = arrows.find(a => a.kind === 'Call')!
  const secondLifeLine = constructors[1].to!
  assert.ok(firstCall.time! > secondLifeLine.start,
    `'${firstCall.label}' at time ${firstCall.time} comes after the header of the second Node at ${secondLifeLine.start}`)
}

/** While its constructor runs, no variable refers to the object: its lifeline has no name and reads `: Node`. */
export function assertUnnamedObjectsHaveAnEmptyLabel (assert: typeof StrictAssert): void {
  const { lifeLines } = diagram()
  const objects = lifeLines.filter(l => l.heapObjectId !== undefined)
  assert.deepEqual(objects.map(l => [l.heapObjectId, l.label]), [[HEAD, ''], [SECOND, '']], 'object lifelines and their labels')
}
