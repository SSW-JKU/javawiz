import type { strict as StrictAssert } from 'node:assert'
import { createPinia, setActivePinia } from 'pinia'
import { Trace } from '@/debugger/Trace'
import { HeapVizChart } from '@/components/TheHeapVisualization/HeapVizChart'
import { HeapVizTraceState } from '@/components/TheHeapVisualization/Types/HeapVizTraceState'
import type { MemoryViewRenderContext } from '@/components/TheHeapVisualization/MemoryViewRenderContext'
import { SequenceDiagramHistory } from '@/components/TheSequenceDiagram/SequenceDiagramHistory'
import { getLifeLineClassWithoutPackageAndOuterClass } from '@/components/TheSequenceDiagram/data-utils'
import type { Arrow, Box, LifeLine } from '@/components/TheSequenceDiagram/types'
import { buildFilteredHistoryStates, createHistoryLookup, historyEntryIndentLevel } from '@/components/TheHistoryView/historyFiltering'
import { createHistoryFormatter } from '@/components/TheHistoryView/historyFormatting'
import type {
  HeapItem, InputBufferInfo, LoadedClass, MarbleDiagramDataCollection, StackFrame, TraceState, Val
} from '@/dto/TraceState'

// JW-938: how the views show a chain of implicit constructors. Two programs, each stepped into from start to end. The
// states are those the backend sent for them, in the form it sends them: `Trace` adds what the app adds on receipt.
//
// Shown chain: the implicit constructors of `Sub` and `Mid` lead to `Base()`, written in the source, so every
// constructor of the chain has its steps shown.
//
//    1 public class HelloWorld {
//    2     static class Base {
//    3         int v;
//    4         Base() {
//    5             v = 1;
//    6         }
//    7     }
//    8     static class Mid extends Base {
//    9         int m = 2;
//   10     }
//   11     static class Sub extends Mid {
//   12         int s = 3;
//   13     }
//   14     public static void main(String[] args) {
//   15         Sub s = new Sub();
//   16         System.out.println(s.v + s.m + s.s);
//   17     }
//   18 }
//
// Hidden chain: no constructor of the chain is written in the source, so the debugger stops in none of them, and
// `new C()` takes one more step on its line, in which the object appears with its initialized fields.
//
//    1 public class HelloWorld {
//    2     static class A {
//    3         int a = 1;
//    4     }
//    5     static class B extends A {
//    6     }
//    7     static class C extends B {
//    8         int c = 3;
//    9     }
//   10     public static void main(String[] args) {
//   11         C c = new C();
//   12         System.out.println(c.a + c.c);
//   13     }
//   14 }

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo', past: '', future: '', done: false, latestValue: 'no value', latestMethod: 'no method called', traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = { kind: 'MarbleDiagramDataCollection', streams: [] }

const ARGS = 434
const OBJ = 438

const ref = (reference: number): Val => ({ kind: 'ReferenceVal', reference })
const int = (value: number): Val => ({ kind: 'PrimitiveVal', primitiveValue: `${value}` } as Val)

type Field = [name: string, value: number, changed?: boolean]

function object (type: string, fields: Field[], faked = false): HeapItem {
  return {
    kind: 'HeapObject', id: OBJ, type, faked,
    fields: fields.map(([name, value, changed]) => ({ kind: 'Var', name, type: 'int', value: int(value), heapObjectId: OBJ, changed: changed ?? false }))
  } as HeapItem
}

const args = { kind: 'HeapArray', id: ARGS, type: 'java.lang.String[]', faked: false, elements: [] } as unknown as HeapItem

function frame (clazz: string, method: string, line: number, locals: Array<[name: string, type: string, value: Val, changed?: boolean]> = []): StackFrame {
  const isMain = method === 'main'
  return {
    kind: 'StackFrame', line, class: clazz, method,
    signature: isMain ? '([Ljava/lang/String;)V' : '()V',
    displaySignature: isMain ? 'void main (String[] args)' : 'void <init> ()',
    genericSignature: null,
    localVariables: locals.map(([name, type, value, changed]) => ({ kind: 'Var', name, type, value, changed: changed ?? false })),
    conditionValues: [], arrayAccessValues: [], this: isMain ? null : ref(OBJ), internal: false
  } as unknown as StackFrame
}

function state (classes: string[], stack: StackFrame[], heap: HeapItem[], output = ''): TraceState {
  return {
    kind: 'TraceState', sourceFileUri: 'HelloWorld.java', line: stack.at(-1)!.line, stack, heap,
    loadedClasses: ['HelloWorld', ...classes].map(name => ({
      kind: 'LoadedClass', class: name, staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true
    } as LoadedClass)),
    output, error: '', input: '', inputBufferInfo, stepProcessingTime: 0, timeSinceLastStep: 0, streamVisualizationData
  }
}

const SUB = 'HelloWorld$Sub'
const MID = 'HelloWorld$Mid'
const BASE = 'HelloWorld$Base'

/** The states of the shown chain, as the backend sent them. */
export function shownChainStates (): TraceState[] {
  const classes = [BASE, MID, SUB]
  const main = (line: number, s?: [Val, boolean]) =>
    frame('HelloWorld', 'main', line, [['args', 'java.lang.String[]', ref(ARGS)], ...(s ? [['s', SUB, s[0], s[1]] as [string, string, Val, boolean]] : [])])
  const sub = (line: number) => frame(SUB, '<init>', line)
  const mid = (line: number) => frame(MID, '<init>', line)
  const base = (line: number) => frame(BASE, '<init>', line)
  // Fields as the debugger lists them, subclass first. `changed` marks a field that the previous step set.
  const obj = (s: number, m: number, v: number, changed: string[] = [], faked = false) =>
    object(SUB, [['s', s, changed.includes('s')], ['m', m, changed.includes('m')], ['v', v, changed.includes('v')]], faked)
  return [
    state(classes, [main(15)], [args]), //                                                  0
    state(classes, [main(15), sub(11)], [obj(0, 0, 0, ['s', 'm', 'v']), args]), //          1: new Sub(), super() on the class line
    state(classes, [main(15), sub(11), mid(8)], [obj(0, 0, 0), args]), //                  2: Mid(), super() on the class line
    state(classes, [main(15), sub(11), mid(8), base(4)], [obj(0, 0, 0), args]), //         3: Base()
    state(classes, [main(15), sub(11), mid(8), base(5)], [obj(0, 0, 0), args]), //         4
    state(classes, [main(15), sub(11), mid(8), base(6)], [obj(0, 0, 1, ['v']), args]), //  5
    state(classes, [main(15), sub(11), mid(9)], [obj(0, 0, 1), args]), //                  6: int m = 2;
    state(classes, [main(15), sub(12)], [obj(0, 2, 1, ['m']), args]), //                   7: int s = 3;
    state(classes, [main(15)], [args, obj(3, 2, 1, ['s'], true)]), //                       8: new Sub() returned
    state(classes, [main(16, [ref(OBJ), true])], [args, obj(3, 2, 1)]), //                  9
    state(classes, [main(17, [ref(OBJ), false])], [args, obj(3, 2, 1)], '6\n') //          10
  ]
}

const C = 'HelloWorld$C'

/** The states of the hidden chain, as the backend sent them. */
export function hiddenChainStates (): TraceState[] {
  const classes = ['HelloWorld$A', 'HelloWorld$B', C]
  const main = (line: number, c?: boolean) =>
    frame('HelloWorld', 'main', line, [['args', 'java.lang.String[]', ref(ARGS)], ...(c === undefined ? [] : [['c', C, ref(OBJ), c] as [string, string, Val, boolean]])])
  return [
    state(classes, [main(11)], [args]), //                                                         0
    state(classes, [main(11)], [args, object(C, [['c', 3, true], ['a', 1, true]], true)]), //       1: new C() returned
    state(classes, [main(12, true)], [args, object(C, [['c', 3], ['a', 1]])]), //                   2
    state(classes, [main(13, false)], [args, object(C, [['c', 3], ['a', 1]])], '4\n') //            3
  ]
}

/** Passes the states through `Trace`, one batch per step, as when the user steps into every statement. */
function traceOf (states: TraceState[]): Trace {
  const trace = new Trace()
  states.forEach(s => trace.addTraceStates([structuredClone(s)]))
  return trace
}

// --- Memory View ---------------------------------------------------------------------------------------------------

interface HeapVizChartInternals {
  readonly renderContext: MemoryViewRenderContext
  traceState: HeapVizTraceState
  calculateNodeVisibility: () => void
}

/** The DOT source the Memory View draws for the step at `stateIndex`. */
function memoryViewDot (states: TraceState[], stateIndex: number): string {
  setActivePinia(createPinia())
  const trace = traceOf(states)
  const chart = new HeapVizChart()
  const internals = chart as unknown as HeapVizChartInternals
  internals.traceState = new HeapVizTraceState(trace.processedTrace[stateIndex], internals.renderContext)
  internals.calculateNodeVisibility()
  return chart.render()
}

/** The frame headers of the Memory View's stack, from `main` to the current frame. */
const frameHeaders = (dot: string) => [...dot.matchAll(/(HelloWorld\.main\(\.\.\.\)|Constructor of [\w.]+)/g)].map(m => m[1])

/**
 * In `Base()`, the stack shows a frame for every constructor of the chain, outermost first, each with a `this` that
 * points at the one new object. In the hidden chain, no constructor frame appears: the object is already there,
 * initialized, in the step that `new C()` takes on its line.
 */
export function assertMemoryViewStack (assert: typeof StrictAssert): void {
  const inBase = memoryViewDot(shownChainStates(), 4)
  assert.deepEqual(frameHeaders(inBase),
    ['HelloWorld.main(...)', 'Constructor of HelloWorld.Sub', 'Constructor of HelloWorld.Mid', 'Constructor of HelloWorld.Base'],
    'one frame per constructor of the shown chain')
  assert.deepEqual([...inBase.matchAll(/(local_\d+_this)\S* -> obj_(\d+)/g)].map(m => [m[1], Number(m[2])]),
    [['local_1_this', OBJ], ['local_2_this', OBJ], ['local_3_this', OBJ]],
    'the this of every constructor frame points at the new object')

  const hidden = memoryViewDot(hiddenChainStates(), 1)
  assert.deepEqual(frameHeaders(hidden), ['HelloWorld.main(...)'], 'no constructor frame in the hidden chain')
  assert.match(hidden, /obj_438\[label=/, 'the new object is drawn')
}

// --- Tabular View --------------------------------------------------------------------------------------------------

/** The rows of the Tabular View after the last step: one per executed step, with its line. */
const tabularRows = (states: TraceState[]) => traceOf(states).getTraceData(states.length - 1, undefined)!.deskTestLines

/**
 * The Tabular View has a row for every step that ran, so the shown chain lists the class lines of `Sub` and `Mid`
 * (their `super()` calls), `Base()`, and the field initializers, and the hidden chain only `new C()` twice. The
 * constructor frames are headers of the row in `Base()`, from the current frame down to `main`.
 */
export function assertTabularViewRows (assert: typeof StrictAssert): void {
  const shown = tabularRows(shownChainStates())
  assert.deepEqual(shown.map(row => row.line), [15, 11, 8, 4, 5, 6, 9, 12, 15, 16], 'rows of the shown chain')
  assert.deepEqual(shown[4].methods.map(m => `${m.class}.${m.displayText}`),
    [`${BASE}.<init>`, `${MID}.<init>`, `${SUB}.<init>`, 'HelloWorld.main'], 'frame headers of the step in Base()')

  const hidden = tabularRows(hiddenChainStates())
  assert.deepEqual(hidden.map(row => row.line), [11, 11, 12], 'rows of the hidden chain')
  assert.ok(hidden.every(row => row.methods.every(m => m.displayText === 'main')), 'no constructor header in the hidden chain')
}

// --- Sequence Diagram View -----------------------------------------------------------------------------------------

type Diagram = { arrows: Arrow[], boxes: Box[], lifeLines: LifeLine[] }

function diagram (states: TraceState[]): Diagram {
  const trace = traceOf(states)
  const history = new SequenceDiagramHistory()
  history.addRecordedBatches(trace.trace, trace.getBatchStartIndices())
  const last = trace.trace.length - 1
  return { arrows: history.getArrows(last).filter(a => !a.isHidden), boxes: history.getBoxes(last), lifeLines: history.getLifeLines(last) }
}

const shortClass = (l: LifeLine | undefined) => l ? getLifeLineClassWithoutPackageAndOuterClass(l.className) : '?'
const describe = (a: Arrow) => `${a.kind} "${a.label}" ${shortClass(a.from)} -> ${shortClass(a.to)}`

/**
 * The shown chain is the constructor arrow of `new Sub()`, then `Mid ()` and `Base ()` as calls of the object to
 * itself, each with its box nested in the one before. The hidden chain is the constructor arrow alone, with no box on
 * the object's lifeline.
 */
export function assertSequenceDiagram (assert: typeof StrictAssert): void {
  const shown = diagram(shownChainStates())
  assert.deepEqual(shown.arrows.sort((x, y) => x.time! - y.time!).map(describe), [
    'Constructor "Sub ()" HelloWorld -> Sub',
    'Call "Mid ()" Sub -> Sub',
    'Call "Base ()" Sub -> Sub',
    'Return "return" Sub -> Sub',
    'Return "return" Sub -> Sub'
  ], 'arrows of the shown chain')
  const sub = shown.lifeLines.find(l => l.heapObjectId === OBJ)!
  const boxes = shown.boxes.filter(b => b.lifeLine === sub).sort((x, y) => x.start - y.start)
  assert.deepEqual(boxes.map(b => b.depth), [0, 1, 2], 'the boxes of Sub (), Mid (), and Base () inside each other')
  assert.ok(boxes.every(b => b.end !== undefined), 'every box ends when its constructor returns')

  const hidden = diagram(hiddenChainStates())
  assert.deepEqual(hidden.arrows.map(a => a.kind), ['Constructor'], 'only the constructor arrow of new C ()')
  const c = hidden.lifeLines.find(l => l.heapObjectId === OBJ)!
  assert.deepEqual(hidden.boxes.filter(b => b.lifeLine === c), [], 'no box on the lifeline of the new object')
}

// --- Event History View --------------------------------------------------------------------------------------------

/** The entries of the Event History View with its default settings, as `<line> <text>` after one space per level. */
function historyEntries (states: TraceState[]): string[] {
  const trace = traceOf(states).processedTrace
  return buildFilteredHistoryStates({
    trace,
    showFieldAssignments: true,
    showArrayInitialization: false,
    showObjectInitialization: false,
    isShownMethod: () => true,
    getStaticFieldDeclaration: () => undefined,
    formatter: createHistoryFormatter(trace),
    lookup: createHistoryLookup()
  }).flatMap(s => s.entries.map(e => `${' '.repeat(historyEntryIndentLevel(s.state, e))}${e.location?.line ?? s.state.line} ${e.text}`))
}

/**
 * The shown chain lists the call of the constructor and the fields each constructor of the chain sets, inside the
 * constructor that sets it. The hidden chain has no constructor entry: it lists the new object's fields and the
 * variable that `new C()` sets.
 */
export function assertEventHistory (assert: typeof StrictAssert): void {
  const shown = historyEntries(shownChainStates())
  assert.equal(shown[0], '15 Constructor: new HelloWorld.Sub()', 'the call of the outermost constructor')
  assert.deepEqual(shown.filter(e => !e.includes('Constructor')), [
    '   5 this.v = 1',
    '  9 this.m = 2',
    ' 12 this.s = 3',
    '15 s = HelloWorld.Sub()'
  ], 'each field set inside the constructor that sets it, then the variable')
  // JW-942: only `new Sub()` creates an object; the implicit `super()` calls run the constructors of Mid and Base on it.
  assert.deepEqual(shown.filter(e => e.includes('Constructor')), [
    '15 Constructor: new HelloWorld.Sub()',
    ' 11 Constructor: HelloWorld.Mid() via super()',
    '  8 Constructor: HelloWorld.Base() via super()'
  ], 'a call entry for Sub (), Mid (), and Base (), of which only the first creates the object')

  const hidden = historyEntries(hiddenChainStates())
  assert.ok(hidden.every(e => !e.includes('Constructor')), 'no constructor entry in the hidden chain')
  assert.equal(hidden.at(-1), '11 c = HelloWorld.C object', 'the variable that new C() sets')
}
