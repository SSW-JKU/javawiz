import type { ArrayAccess } from './TraceState'

interface AstItem {
  begin: number
  end: number
  uuid: string
}

export interface MethodCallExpr extends AstItem {
  deltaBegin: number,
  length: number,
  name: string,
  candidates: string[] // uuids of possible methods
}

export interface Statement extends AstItem {
  readonly kind: 'Statement'
  code: string,
  methodCallExpressions: MethodCallExpr[]
  endOfStatementList: boolean,
  type: 'OTHER' | 'RETURN' | 'BREAK' | 'CONTINUE' | 'THROW' | 'YIELD'
}

export interface Block extends AstItem {
  readonly kind: 'Block',
  statements: AstElement[]
}

export interface Method extends AstItem {
  readonly kind: 'Method'
  name: string
  signature: string
  body: Block
  className: string,
  nargs: number
}

export type Conditional = AstItem & {
  condition: string
  beginCondition: number
  endCondition: number
  trueCase: Block,
  methodCallExpressions: MethodCallExpr[]
} & ({
  readonly kind: 'Conditional'
  type: 'IF' | 'WHILE' | 'FOR' | 'DO_WHILE'
} | {
  readonly kind: 'IfStatement'
  falseCase: Block | null | undefined
  type: 'IF'
})

export type IfStatement = Conditional & {
  readonly kind: 'IfStatement',
  falseCase: Block | null | undefined
  type: 'IF'
}

export interface SwitchEntry extends AstItem {
  readonly kind: 'SwitchEntry'
  block: Block
  labels: string[],
  isDefault: boolean
}
export interface Switch extends AstItem {
  readonly kind: 'Switch'
  entries: SwitchEntry[]
  selector: string
  defaultEntry?: SwitchEntry
}

export interface Class extends AstItem {
  readonly kind: 'Class'
  name: string
  methods: Method[]
  /** The declaration line of each static field, by field name. */
  staticFieldLines: Record<string, number>
}

export interface CatchClause extends AstItem {
  readonly kind: 'CatchClause',
  parameter: string,
  beginParameter: number,
  endParameter: number
  body: Block
}

export interface TryCatchFinally extends AstItem {
  readonly kind: 'TryCatchFinally',
  tryBlock: Block,
  catchClauses: CatchClause[],
  finallyBlock?: Block
}

export interface AstFile extends AstItem {
  readonly kind: 'AstFile',
  classes: Class[]
}

export type AstElement = Block | Method | Class | Conditional | IfStatement | Statement | Switch | SwitchEntry | TryCatchFinally | CatchClause | AstFile

export type AbstractSyntaxTree = {
  file: AstFile
  localFileUri: string
  /** What the backend learned about this file while compiling it; see {@link SourceFileInfo}. */
  readonly sourceInfo: SourceFileInfo
}

/**
 * What the backend learns about one source file while compiling it. The backend uses it to step through the program
 * and sends it with the file's syntax tree, so views can use it too.
 *
 * Example: for this file, `typeNames` is `['Counter']`, `mainClass` is `'Counter'`, `initializerLines` is `[2]`, and
 * `methodLines` is `[3, 4, 5]`.
 * ```java
 * 1 public class Counter {
 * 2   int count = 1;
 * 3   Counter() {
 * 4   }
 * 5   public static void main(String[] args) { }
 * 6 }
 * ```
 */
export interface SourceFileInfo {
  /**
   * The JVM names of every class, interface, enum, and record this file declares, with the package, and nested
   * types as `Outer$Inner`, for example `p.Outer$Inner`. Use them as keys to find the file of a class named in a
   * trace state; show them to users only through `sourceClassName` (`Outer.Inner`).
   */
  readonly typeNames: string[]
  /**
   * The JVM name of the first top-level class in this file with a `main` method JavaWiz can start, or `null`.
   * Several files can have one: the backend runs the one in the file open in the editor, otherwise the first it finds.
   */
  readonly mainClass: string | null
  /**
   * The 1-based lines from the first to the last line of every method and constructor in the file's syntax tree
   * (`Method.begin` to `Method.end`), including the declaration lines. A step inside a constructor on a line that is
   * neither here nor in `initializerLines` belongs to a hidden constructor that the source does not declare, and is
   * not shown. A constructor the source does not declare is in the syntax tree on its class line; that line is here
   * only when its steps are shown, which is when its superclasses lead to a constructor written in the source.
   */
  readonly methodLines: number[]
  /**
   * The 1-based lines of instance field initializers (`int b = 2;`) and instance initializer blocks (`{ c = 7; }`)
   * in the classes whose constructor steps are shown: those that declare a constructor in the source, and those whose
   * superclasses lead to a constructor written in the source. Java runs them in every constructor right after
   * `super(...)`, so the trace stops on them inside the constructor. The other classes without a constructor in the
   * source are left out: their initializers stay hidden together with the constructor Java adds.
   */
  readonly initializerLines: number[]
  /**
   * The condition of every `if`, `while`, `do`-`while`, and `for` statement in this file, indexed by condition ID.
   * Conditions of `? :` and conditions that contain `instanceof` are not recorded. The text is the condition as
   * javac prints it, not as the source writes it: spacing is normalized, and the conditions of `if`, `while`, and
   * `do`-`while` keep their parentheses, for example `(c.count > 1)` for `if (c.count>1)`.
   * The `id` of a condition value in a trace state indexes this list for the file of its stack frame. IDs start at 0
   * in each file.
   */
  readonly conditions: string[]
  /**
   * Every array access in this file that the backend records: only accesses to an array named by a variable, such as
   * `values[0]`, not through another expression, such as `c.values[0]`. `ArrayAccessValue.arrayAccess.id` in a trace
   * state matches `id` here, for the file of its stack frame. IDs start at 0 in each file. Find an access by its `id`,
   * not by its position: in `a[b[i]]`, `b[i]` comes first in the list but has the higher ID.
   */
  readonly arrayAccesses: ArrayAccess[]
}
