import assert from 'node:assert/strict'
import test from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// Tests for `createTempInlinedFnMap`, which finds the method of every stack frame so the Flowchart View can draw
// the methods on the stack inside each other. The syntax trees below are cut down to what it reads, and mirror the
// programs of JW-919.

type CallFixture = { uuid: string, line: number, candidates: string[] }

/** A statement on `line` whose method call expressions are constructor calls (`new X(...)` or `super(...)`). */
function statement (line: number, code: string, calls: CallFixture[] = [], name = '<init>') {
  return {
    kind: 'Statement',
    begin: line,
    end: line,
    uuid: `stmt-${line}`,
    code,
    type: 'OTHER',
    endOfStatementList: false,
    methodCallExpressions: calls.map(c => ({ begin: c.line, end: c.line, uuid: c.uuid, deltaBegin: 0, length: 0, name, candidates: c.candidates }))
  }
}

function method (uuid: string, name: string, className: string, begin: number, end: number, statements: any[]) {
  return { kind: 'Method', uuid, name, signature: name, className, nargs: 0, begin, end, body: { kind: 'Block', uuid: `${uuid}-body`, begin, end, statements } }
}

function clazz (name: string, begin: number, end: number, methods: any[]) {
  return { kind: 'Class', uuid: `class-${name}`, name, begin, end, methods, staticFieldLines: {} }
}

/**
 * Example 1 of JW-919:
 * ```java
 *  1 public class HelloWorld {
 *  2     static class Node {
 *  3         int value;
 *  4         Node(int value) { this.value = value; }
 *  5     }
 *  6     static class Sub extends Node {
 *  7         int extra = 2;
 *  8         Sub(int v) { super(v); }
 *  9     }
 * 10     public static void main(String[] args) {
 * 11         Sub s = new Sub(3);
 * 12     }
 * 13 }
 * ```
 * `Sub()` on line 9 is an extra overload, listed first, so that picking the first constructor would be wrong.
 */
function subExample () {
  const nodeCtor = method('node-ctor', '<init>', 'Node', 4, 4, [statement(4, 'this.value = value;')])
  const subNoArgs = method('sub-ctor-noargs', '<init>', 'Sub', 9, 9, [statement(9, 'super(0);', [{ uuid: 'mce-super0', line: 9, candidates: ['node-ctor'] }])])
  const subCtor = method('sub-ctor', '<init>', 'Sub', 8, 8, [statement(8, 'super(v);', [{ uuid: 'mce-super', line: 8, candidates: ['node-ctor'] }])])
  const main = method('main', 'main', 'HelloWorld', 10, 12, [statement(11, 'Sub s = new Sub(3)', [{ uuid: 'mce-new-sub', line: 11, candidates: ['sub-ctor'] }])])
  const classes = [
    clazz('HelloWorld', 1, 13, [main]),
    clazz('HelloWorld$Node', 2, 5, [nodeCtor]),
    clazz('HelloWorld$Sub', 6, 9, [subNoArgs, subCtor])
  ]
  return { classes, nodeCtor, subCtor }
}

/**
 * Example 2 of JW-919:
 * ```java
 *  1 public class HelloWorld {
 *  2     static class Node {
 *  3         int b = twice(2);
 *  4         int c;
 *  5         { c = 7; }
 *  6         Node() {
 *  7             c = c + 1;
 *  8         }
 *  9         static int twice(int x) {
 * 10             return 2 * x;
 * 11         }
 * 12     }
 * 13     public static void main(String[] args) {
 * 14         Node n = new Node();
 * 15     }
 * 16 }
 * ```
 */
function twiceExample () {
  // The `super();` that Java adds to `Node()` calls `Object()`, so the backend leaves it out (JW-937).
  const nodeCtor = method('node-ctor', '<init>', 'Node', 6, 8, [statement(7, 'c = c + 1;')])
  const twice = method('twice', 'twice', 'Node', 9, 11, [statement(10, 'return 2 * x;')])
  const main = method('main', 'main', 'HelloWorld', 13, 15, [statement(14, 'Node n = new Node()', [{ uuid: 'mce-new-node', line: 14, candidates: ['node-ctor'] }])])
  const classes = [clazz('HelloWorld', 1, 16, [main]), clazz('HelloWorld$Node', 2, 12, [nodeCtor, twice])]
  return { classes, nodeCtor }
}

/** Loads `ast-utils.ts` through Vite (for its `@/` and D3 imports) and returns what `run` returns. */
async function withAstUtils<T> (run: (createTempInlinedFnMap: (classes: any[], stack: any[]) => Map<string, any>) => T): Promise<T> {
  const vite = await createTestServer()
  try {
    const { createTempInlinedFnMap } = await vite.ssrLoadModule('/src/components/TheFlowChart/ast-utils.ts')
    return run(createTempInlinedFnMap)
  } finally {
    await vite.close()
  }
}

/** Runs `run` and returns what it wrote to `console.error`. */
function consoleErrorsOf (run: () => void): string[] {
  const errors: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => { errors.push(args.join(' ')) }
  try {
    run()
  } finally {
    console.error = original
  }
  return errors
}

const frame = (method: string, cls: string, line: number) => ({ method, class: cls, line })

test('keeps the constructor of a step on a field initializer, which lies outside the constructor', async () => {
  const { classes, subCtor } = subExample()
  await withAstUtils(createTempInlinedFnMap => {
    const inlined = createTempInlinedFnMap(classes, [frame('main', 'HelloWorld', 11), frame('<init>', 'HelloWorld$Sub', 7)])
    assert.deepEqual([...inlined.keys()], ['mce-new-sub'])
    assert.equal(inlined.get('mce-new-sub')?.uuid, subCtor.uuid, 'the constructor that `new Sub(3)` calls, not the overload listed first')
  })
})

test('draws the constructor without throwing when a method is called from an initializer', async () => {
  const { classes, nodeCtor } = twiceExample()
  await withAstUtils(createTempInlinedFnMap => {
    let inlined: Map<string, any> | undefined
    const errors = consoleErrorsOf(() => {
      inlined = createTempInlinedFnMap(classes, [frame('main', 'HelloWorld', 14), frame('<init>', 'HelloWorld$Node', 3), frame('twice', 'HelloWorld$Node', 10)])
    })
    assert.deepEqual([...inlined!.keys()], ['mce-new-node'])
    assert.equal(inlined!.get('mce-new-node')?.uuid, nodeCtor.uuid)
    assert.deepEqual(errors, [], 'a call from an initializer is expected and is not an error')
  })
})

test('still inlines a constructor chain whose steps lie inside the constructors', async () => {
  const { classes, nodeCtor, subCtor } = subExample()
  await withAstUtils(createTempInlinedFnMap => {
    const inlined = createTempInlinedFnMap(classes, [frame('main', 'HelloWorld', 11), frame('<init>', 'HelloWorld$Sub', 8), frame('<init>', 'HelloWorld$Node', 4)])
    assert.deepEqual([...inlined.entries()].map(([key, m]) => [key, m.uuid]), [['mce-new-sub', subCtor.uuid], ['mce-super@mce-new-sub', nodeCtor.uuid]])
  })
})

/**
 * JW-935, JW-938: the implicit constructor of a class whose superclasses lead to a constructor written in the source
 * has its steps shown, and the backend gives it its class line as its range, with one `super();` statement on that line.
 * ```java
 *  1 public class HelloWorld {
 *  2     static class Base {
 *  3         int v;
 *  4         Base() {
 *  5             v = 1;
 *  6         }
 *  7     }
 *  8     static class Sub extends Base {
 *  9     }
 * 10     public static void main(String[] args) {
 * 11         Sub s = new Sub();
 * 12     }
 * 13 }
 * ```
 */
test('draws the superclass constructor inside a shown implicit constructor', async () => {
  const baseCtor = method('base-ctor', '<init>', 'Base', 4, 6, [statement(5, 'v = 1;')])
  const subCtor = method('sub-ctor', '<init>', 'Sub', 8, 8, [statement(8, 'super();', [{ uuid: 'mce-super', line: 8, candidates: ['base-ctor'] }])])
  const main = method('main', 'main', 'HelloWorld', 10, 12, [statement(11, 'Sub s = new Sub()', [{ uuid: 'mce-new-sub', line: 11, candidates: ['sub-ctor'] }])])
  const classes = [clazz('HelloWorld', 1, 13, [main]), clazz('HelloWorld$Base', 2, 7, [baseCtor]), clazz('HelloWorld$Sub', 8, 9, [subCtor])]
  await withAstUtils(createTempInlinedFnMap => {
    const inlined = createTempInlinedFnMap(classes, [frame('main', 'HelloWorld', 11), frame('<init>', 'HelloWorld$Sub', 8), frame('<init>', 'HelloWorld$Base', 5)])
    assert.deepEqual([...inlined.entries()].map(([key, m]) => [key, m.uuid]), [['mce-new-sub', subCtor.uuid], ['mce-super@mce-new-sub', baseCtor.uuid]])
  })
})

/**
 * JW-938: the implicit constructors of `Sub` and `Mid` both lead to `Base()`, written in the source, so the Flowchart
 * View draws `Base()` inside `Mid()` inside `Sub()`. The step on the field initializer of `Mid` lies outside the
 * range of its constructor, the class line, and keeps the boxes of `Sub()` and `Mid()` (JW-919).
 * ```java
 *  1 public class HelloWorld {
 *  2     static class Base {
 *  3         int v;
 *  4         Base() {
 *  5             v = 1;
 *  6         }
 *  7     }
 *  8     static class Mid extends Base {
 *  9         int m = 2;
 * 10     }
 * 11     static class Sub extends Mid {
 * 12         int s = 3;
 * 13     }
 * 14     public static void main(String[] args) {
 * 15         Sub s = new Sub();
 * 16     }
 * 17 }
 * ```
 */
test('draws a chain of shown implicit constructors inside each other', async () => {
  const baseCtor = method('base-ctor', '<init>', 'Base', 4, 6, [statement(5, 'v = 1;')])
  const midCtor = method('mid-ctor', '<init>', 'Mid', 8, 8, [statement(8, 'super();', [{ uuid: 'mce-mid-super', line: 8, candidates: ['base-ctor'] }])])
  const subCtor = method('sub-ctor', '<init>', 'Sub', 11, 11, [statement(11, 'super();', [{ uuid: 'mce-sub-super', line: 11, candidates: ['mid-ctor'] }])])
  const main = method('main', 'main', 'HelloWorld', 14, 16, [statement(15, 'Sub s = new Sub()', [{ uuid: 'mce-new-sub', line: 15, candidates: ['sub-ctor'] }])])
  const classes = [
    clazz('HelloWorld', 1, 17, [main]),
    clazz('HelloWorld$Base', 2, 7, [baseCtor]),
    clazz('HelloWorld$Mid', 8, 10, [midCtor]),
    clazz('HelloWorld$Sub', 11, 13, [subCtor])
  ]
  await withAstUtils(createTempInlinedFnMap => {
    const outer = [frame('main', 'HelloWorld', 15), frame('<init>', 'HelloWorld$Sub', 11)]
    const inBase = createTempInlinedFnMap(classes, [...outer, frame('<init>', 'HelloWorld$Mid', 8), frame('<init>', 'HelloWorld$Base', 5)])
    assert.deepEqual([...inBase.entries()].map(([key, m]) => [key, m.uuid]), [
      ['mce-new-sub', subCtor.uuid],
      ['mce-sub-super@mce-new-sub', midCtor.uuid],
      ['mce-mid-super@mce-sub-super@mce-new-sub', baseCtor.uuid]
    ])
    const onFieldInitializer = createTempInlinedFnMap(classes, [...outer, frame('<init>', 'HelloWorld$Mid', 9)])
    assert.deepEqual([...onFieldInitializer.entries()].map(([key, m]) => [key, m.uuid]), [
      ['mce-new-sub', subCtor.uuid],
      ['mce-sub-super@mce-new-sub', midCtor.uuid]
    ])
  })
})

/**
 * JW-937: the backend leaves the `super();` that Java adds out of the syntax tree when it calls a constructor whose
 * steps are hidden, such as the implicit constructor of `A`. A method called from a field initializer of `A` still
 * puts that constructor on the stack, above the step of `B()` on the line of its opening brace. There is no call
 * to draw it at, so `B()` is drawn without it, and that is not an error.
 * ```java
 *  1 public class HelloWorld {
 *  2     static class A {
 *  3         int a = twice(1);
 *  4         static int twice(int x) {
 *  5             return 2 * x;
 *  6         }
 *  7     }
 *  8     static class B extends A {
 *  9         int b;
 * 10         B()
 * 11         {
 * 12             b = 2;
 * 13         }
 * 14     }
 * 15     public static void main(String[] args) {
 * 16         B o = new B();
 * 17     }
 * 18 }
 * ```
 */
test('draws a constructor without its added super(); call of a hidden constructor and without an error', async () => {
  const aCtor = method('a-ctor', '<init>', 'A', 2, 0, [])
  const twice = method('twice', 'twice', 'A', 4, 6, [statement(5, 'return 2 * x;')])
  const bCtor = method('b-ctor', '<init>', 'B', 10, 13, [statement(12, 'b = 2;')])
  bCtor.body.begin = 11
  const main = method('main', 'main', 'HelloWorld', 15, 17, [statement(16, 'B o = new B()', [{ uuid: 'mce-new-b', line: 16, candidates: ['b-ctor'] }])])
  const classes = [clazz('HelloWorld', 1, 18, [main]), clazz('HelloWorld$A', 2, 7, [aCtor, twice]), clazz('HelloWorld$B', 8, 14, [bCtor])]
  await withAstUtils(createTempInlinedFnMap => {
    let inlined: Map<string, any> | undefined
    const errors = consoleErrorsOf(() => {
      inlined = createTempInlinedFnMap(classes, [
        frame('main', 'HelloWorld', 16), frame('<init>', 'HelloWorld$B', 11), frame('<init>', 'HelloWorld$A', 3), frame('twice', 'HelloWorld$A', 5)
      ])
    })
    assert.deepEqual([...inlined!.entries()].map(([key, m]) => [key, m.uuid]), [['mce-new-b', bCtor.uuid]])
    assert.deepEqual(errors, [])
  })
})
