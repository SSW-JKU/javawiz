import type { strict as StrictAssert } from 'node:assert'
import { Trace } from '@/debugger/Trace'
import { SequenceDiagramHistory } from '@/components/TheSequenceDiagram/SequenceDiagramHistory'
import type { Arrow, Box, LifeLine } from '@/components/TheSequenceDiagram/types'
import { getLifeLineClassWithoutPackageAndOuterClass } from '@/components/TheSequenceDiagram/data-utils'
import type {
  HeapObject, InputBufferInfo, LoadedClass, MarbleDiagramDataCollection, StackFrame, TraceState, Val
} from '@/dto/TraceState'

// Calls made while a constructor runs: `super()`, a method of the new object, a static method of another class,
// and the constructor of another object. Each program below is stepped into from start to end; the states are
// those the debugger sends, reduced to what the Sequence Diagram View reads.

const inputBufferInfo: InputBufferInfo = {
  kind: 'InputBufferInfo', past: '', future: '', done: false, latestValue: '', latestMethod: '', traceSuccess: true
}

const streamVisualizationData: MarbleDiagramDataCollection = { kind: 'MarbleDiagramDataCollection', streams: [] }

const ref = (reference: number): Val => ({ kind: 'ReferenceVal', reference })
const int = (value: number): Val => ({ kind: 'PrimitiveVal', primitiveValue: `${value}`, vizValue: `${value}` })

function loadedClass (name: string): LoadedClass {
  return { kind: 'LoadedClass', class: name, staticFields: [], isHeapTraversalStop: false, isJavaDataStructure: false, hasCollectedFields: true }
}

function object (type: string, id: number, fields: Array<[name: string, fieldType: string, value: Val]>): HeapObject {
  return {
    kind: 'HeapObject', id, type, faked: false,
    fields: fields.map(([name, fieldType, value]) => ({ kind: 'Var', name, type: fieldType, value, heapObjectId: id, changed: false }))
  } as HeapObject
}

function frame (clazz: string, method: string, displaySignature: string, line: number, self: number | null): StackFrame {
  return {
    kind: 'StackFrame', line, class: clazz, method, signature: '', displaySignature, genericSignature: null,
    localVariables: [], conditionValues: [], arrayAccessValues: [], this: self === null ? null : ref(self), internal: false,
    displayText: `${clazz}.${method}(...)`
  } as StackFrame
}

const main = (line: number) => frame('HelloWorld', 'main', 'void main (String[] args)', line, null)

function state (stack: StackFrame[], heap: HeapObject[], classes: string[]): TraceState {
  return {
    kind: 'TraceState', sourceFileUri: 'HelloWorld.java', line: stack.at(-1)!.line, stack, heap,
    loadedClasses: ['HelloWorld', ...classes].map(loadedClass),
    output: '', error: '', input: '', inputBufferInfo, stepProcessingTime: 0, timeSinceLastStep: 0, streamVisualizationData
  }
}

type Diagram = { arrows: Arrow[], boxes: Box[], lifeLines: LifeLine[] }

/** Builds the diagram of the whole program, one state per batch, as when the user steps into every statement. */
function diagram (states: TraceState[]): Diagram {
  // In the app, every state passes through Trace first, which sets the entry state indices.
  const trace = new Trace()
  states.forEach(s => trace.addTraceStates([s]))
  const history = new SequenceDiagramHistory()
  history.addRecordedBatches(trace.trace, trace.getBatchStartIndices())
  const last = trace.trace.length - 1
  return { arrows: history.getArrows(last).filter(a => !a.isHidden), boxes: history.getBoxes(last), lifeLines: history.getLifeLines(last) }
}

const SUB = 'HelloWorld$Sub'
const BASE = 'HelloWorld$Base'
const S = 437

/**
 *   public class HelloWorld {
 *     static class Base {
 *       int v;
 *       Base() {
 *         v = 1;                    // line 5
 *       }
 *     }
 *     static class Sub extends Base {
 *       Sub() { super(); }          // line 9
 *     }
 *     public static void main(String[] args) {
 *       Sub s = new Sub();          // line 12
 *     }
 *   }
 *
 * Without `Sub() { super(); }`, that is with `static class Sub extends Base {}`, the debugger sends the same states,
 * with the implicit constructor of `Sub` on the line of its class declaration (line 8): `implicit` selects that variant.
 */
function superCallStates (implicit: boolean): TraceState[] {
  const subLine = implicit ? 8 : 9
  const mainLine = implicit ? 11 : 12
  const sub = () => frame(SUB, '<init>', 'void <init> ()', subLine, S)
  const base = (line: number) => frame(BASE, '<init>', 'void <init> ()', line, S)
  const unset = object(SUB, S, [['v', 'int', int(0)]])
  const set = object(SUB, S, [['v', 'int', int(1)]])
  const classes = [SUB, BASE]
  return [
    state([main(mainLine)], [], classes), //                           0
    state([main(mainLine), sub()], [unset], classes), //               1: new Sub() entered
    state([main(mainLine), sub(), base(4)], [unset], classes), //      2: super() entered
    state([main(mainLine), sub(), base(5)], [unset], classes), //      3
    state([main(mainLine), sub(), base(6)], [set], classes), //        4
    state([main(mainLine), sub()], [set], classes), //                 5: super() returned
    state([main(mainLine)], [set], classes), //                        6: new Sub() returned
    state([main(mainLine + 1)], [set], classes) //                     7
  ]
}

const NODE = 'HelloWorld$Node'
const HELPER = 'HelloWorld$Helper'
const N = 436

/**
 *   public class HelloWorld {
 *     static class Node {
 *       int v;
 *       Node(int v) {
 *         init(v);                  // line 5
 *         v = Helper.twice(v);      // line 6
 *       }
 *       void init(int v) {
 *         this.v = v;               // line 9
 *       }
 *     }
 *     static class Helper {
 *       static int twice(int x) {
 *         return 2 * x;             // line 14
 *       }
 *     }
 *     public static void main(String[] args) {
 *       Node n = new Node(1);       // line 18
 *       n.init(3);                  // line 19
 *     }
 *   }
 *
 * `staticCallFirst` swaps lines 5 and 6, so that the constructor's first call goes to another class.
 * The states are simplified: `v` changes only inside `init`.
 */
function constructorCallStates (staticCallFirst: boolean): TraceState[] {
  const node = (line: number) => frame(NODE, '<init>', 'void <init> (int v)', line, N)
  const init = (line: number) => frame(NODE, 'init', 'void init (int v)', line, N)
  const twice = frame(HELPER, 'twice', 'int twice (int x)', 14, null)
  const obj = (v: number) => object(NODE, N, [['v', 'int', int(v)]])
  const classes = [NODE, HELPER]
  const mainWithN = (line: number) => {
    const m = main(line)
    m.localVariables = [{ kind: 'Var', name: 'n', type: NODE, value: ref(N), class: 'HelloWorld', method: 'main(...)', changed: false } as never]
    return m
  }
  // The calls of the constructor, each with the states from its entry to its return, and the line of the next statement.
  const callInit = (line: number) => [
    state([main(18), node(line), init(9)], [obj(0)], classes), //   init(v) entered
    state([main(18), node(line), init(10)], [obj(1)], classes),
    state([main(18), node(line + 1)], [obj(1)], classes) //         init(v) returned
  ]
  const callTwice = (line: number) => [
    state([main(18), node(line), twice], [obj(0)], classes), //     Helper.twice(v) entered
    state([main(18), node(line)], [obj(0)], classes), //            Helper.twice(v) returned
    state([main(18), node(line + 1)], [obj(0)], classes)
  ]
  return [
    state([main(18)], [], classes), //                          new Node(1) next
    state([main(18), node(4)], [obj(0)], classes), //           new Node(1) entered
    state([main(18), node(5)], [obj(0)], classes),
    ...(staticCallFirst ? [...callTwice(5), ...callInit(6)] : [...callInit(5), ...callTwice(6)]),
    state([main(18)], [obj(1)], classes), //                    new Node(1) returned
    state([mainWithN(19)], [obj(1)], classes),
    state([mainWithN(19), init(9)], [obj(1)], classes), //      n.init(3) entered
    state([mainWithN(19), init(10)], [obj(3)], classes),
    state([mainWithN(20)], [obj(3)], classes) //                n.init(3) returned
  ]
}

const A = 'HelloWorld$A'
const B = 'HelloWorld$B'
const OBJ_A = 436
const OBJ_B = 438

/**
 *   public class HelloWorld {
 *     static class B {
 *       int x;
 *       B() {
 *         x = 1;                    // line 5
 *       }
 *     }
 *     static class A {
 *       B b;
 *       A() {
 *         b = new B();              // line 11
 *       }
 *     }
 *     public static void main(String[] args) {
 *       A a = new A();              // line 15
 *     }
 *   }
 */
function nestedConstructorStates (): TraceState[] {
  const a = (line: number) => frame(A, '<init>', 'void <init> ()', line, OBJ_A)
  const b = (line: number) => frame(B, '<init>', 'void <init> ()', line, OBJ_B)
  const objA = (withB: boolean) => object(A, OBJ_A, [['b', B, withB ? ref(OBJ_B) : { kind: 'NullVal', null: null } as Val]])
  const objB = (x: number) => object(B, OBJ_B, [['x', 'int', int(x)]])
  const classes = [A, B]
  return [
    state([main(15)], [], classes), //                                  0
    state([main(15), a(10)], [objA(false)], classes), //                1: new A() entered
    state([main(15), a(11)], [objA(false)], classes), //                2
    state([main(15), a(11), b(4)], [objB(0), objA(false)], classes), // 3: new B() entered
    state([main(15), a(11), b(5)], [objB(0), objA(false)], classes), // 4
    state([main(15), a(11), b(6)], [objB(1), objA(false)], classes), // 5
    state([main(15), a(11)], [objA(false), objB(1)], classes), //       6: new B() returned
    state([main(15), a(12)], [objA(true), objB(1)], classes), //        7
    state([main(15)], [objA(true), objB(1)], classes), //               8: new A() returned
    state([main(16)], [objA(true), objB(1)], classes) //                9
  ]
}

const lifeLineOf = (d: Diagram, objectId: number) => d.lifeLines.find(l => l.heapObjectId === objectId)!
const boxesOf = (d: Diagram, lifeLine: LifeLine) => d.boxes.filter(b => b.lifeLine === lifeLine).sort((x, y) => x.start - y.start)
// An arrow as text, with the classes of its lifelines as their headers show them, e.g. `Call "Base ()" Sub -> Sub`.
const shortClass = (l: LifeLine | undefined) => l ? getLifeLineClassWithoutPackageAndOuterClass(l.className) : '?'
const describe = (a: Arrow) => `${a.kind} "${a.label}" ${shortClass(a.from)} -> ${shortClass(a.to)}`

/**
 * `super()` is a call of the new object to itself, named after the superclass: `Base ()`, with its own box nested in
 * the box that the object gets for its constructor. Both boxes end, and the diagram goes on after the constructor.
 * Like every call of an object to itself, `Base ()` has a return arrow in the history, which the view does not draw.
 */
export function assertSuperCallIsASelfCall (assert: typeof StrictAssert, implicit: boolean): void {
  const d = diagram(superCallStates(implicit))
  const sub = lifeLineOf(d, S)
  assert.deepEqual(d.arrows.sort((x, y) => x.time! - y.time!).map(describe), [
    'Constructor "Sub ()" HelloWorld -> Sub',
    'Call "Base ()" Sub -> Sub',
    'Return "return" Sub -> Sub'
  ], 'arrows')
  const boxes = boxesOf(d, sub)
  assert.deepEqual(boxes.map(b => b.depth), [0, 1], 'box of the constructor of Sub, and the box of Base () inside it')
  assert.ok(boxes.every(b => b.end !== undefined), 'both boxes end when the constructors return')
  assert.ok(boxes[0].start > sub.start, 'the box of the constructor starts below the header of the lifeline')
  assert.equal(d.arrows.find(a => a.label === 'Base ()')!.fromBoxIndex, boxes[0].index, 'Base () starts from the box of the constructor')
}

/**
 * A constructor that calls a method of its object and a static method of another class, in either order: both calls
 * start from the box that the object gets for its constructor, both get their return arrows, and the box ends after
 * them, when the constructor returns, before main's later call `n.init(3)`, which is drawn as usual.
 */
export function assertCallsInAConstructorStartFromItsBox (assert: typeof StrictAssert, staticCallFirst: boolean): void {
  const d = diagram(constructorCallStates(staticCallFirst))
  const node = lifeLineOf(d, N)
  const callInit = ['Call "void init (int v)" Node -> Node', 'Return "return" Node -> Node']
  const callTwice = ['Call "int twice (int x)" Node -> Helper', 'Return "return" Helper -> Node']
  const arrows = d.arrows.sort((x, y) => x.time! - y.time!)
  assert.deepEqual(arrows.map(describe), [
    'Constructor "Node ()" HelloWorld -> Node',
    ...(staticCallFirst ? [...callTwice, ...callInit] : [...callInit, ...callTwice]),
    'Call "void init (int v)" HelloWorld -> Node',
    'Return "return" Node -> HelloWorld'
  ], 'arrows')
  const boxes = boxesOf(d, node)
  const constructorBox = boxes[0]
  assert.equal(constructorBox.depth, 0, 'the box of the constructor')
  const fromConstructor = arrows.filter(a => a.kind === 'Call' && a.from === node)
  assert.deepEqual(fromConstructor.map(a => a.fromBoxIndex), [constructorBox.index, constructorBox.index], 'calls start from the box of the constructor')
  const lastReturnInConstructor = arrows[4]
  const laterCall = arrows[5]
  assert.ok(constructorBox.end! > lastReturnInConstructor.time!, `the box of the constructor ends after '${describe(lastReturnInConstructor)}'`)
  assert.ok(constructorBox.end! <= laterCall.time!, 'the box of the constructor ends before n.init(3)')
  assert.ok(boxes.every(b => b.end !== undefined), 'every box of the object ends')
}

/**
 * A constructor that runs the constructor of another object: the constructor arrow `B ()` starts from the box of A's
 * constructor and points at the header of B's lifeline. B's constructor calls nothing, so B gets no box, as before.
 */
export function assertNestedConstructorStartsFromTheOuterBox (assert: typeof StrictAssert): void {
  const d = diagram(nestedConstructorStates())
  const a = lifeLineOf(d, OBJ_A)
  const b = lifeLineOf(d, OBJ_B)
  assert.deepEqual(d.arrows.sort((x, y) => x.time! - y.time!).map(describe), [
    'Constructor "A ()" HelloWorld -> A',
    'Constructor "B ()" A -> B'
  ], 'arrows')
  const aBoxes = boxesOf(d, a)
  assert.equal(aBoxes.length, 1, 'A gets one box for its constructor')
  assert.equal(d.arrows.find(x => x.label === 'B ()')!.fromBoxIndex, aBoxes[0].index, 'B () starts from the box of A')
  assert.ok(aBoxes[0].end !== undefined, 'the box of A ends when its constructor returns')
  assert.equal(boxesOf(d, b).length, 0, 'a constructor that calls nothing gives its object no box')
}
