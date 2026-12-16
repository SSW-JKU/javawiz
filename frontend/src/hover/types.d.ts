export type HoverLine = {
  readonly kind: 'Line'
  readonly lineNr: number
  readonly localUri: string
  /** Set when a Tabular View row is hovered: the trace state the row shows, so that view can find the row again. */
  readonly stateIndex?: number
}

export type HoverClass = {
  readonly kind: 'Class'
  readonly class: string
}

/**
 * A method independent of any call, for example a method declaration. It stands for no stack frame,
 * so the Memory View highlights no frame for it. A single call of a method is a `HoverMethodCall`.
 */
export type HoverMethod = {
  readonly kind: 'Method'
  readonly method: string
  readonly class: string
}

/**
 * One call of a method: the Memory View stack frame, the Tabular View method header, and the Sequence Diagram View
 * call arrow, activation box, and return arrow of that call.
 *
 * A call is identified by `entryStateIndex` and `stackDepth` (see `sameMethodCall`). The identity stays valid after
 * the call has returned, and two calls of the same method at the same depth differ in their entry state index.
 * Example: `main` calls `foo()` in state 1 and again in state 4: `{ method: 'foo', stackDepth: 1, entryStateIndex: 1 }`
 * and `{ method: 'foo', stackDepth: 1, entryStateIndex: 4 }`.
 */
export type HoverMethodCall = {
  readonly kind: 'MethodCall'
  /** The class that declares the method. */
  readonly class: string
  readonly method: string
  /** The depth the call had when it was entered, counted from `main` (0), as the Memory View numbers frames. */
  readonly stackDepth: number
  /** The index of the trace state in which the call was entered (`StackFrame.entryStateIndex`). */
  readonly entryStateIndex: number
}

export type HoverCondition = {
  readonly kind: 'Condition'
  readonly expression: string
  readonly class: string
}

export type HoverLocal = {
  readonly kind: 'Local'
  readonly class: string
  readonly method: string
  readonly name: string
  readonly reference: number
  /**
   * The Memory View's frame number of the local (main is 0), so a recursive method's locals can be
   * told apart. Views that do not know this numbering leave it unset, which matches every frame of the method.
   */
  readonly stackFrameNr?: number
}

export type HoverStatic = {
  readonly kind: 'Static'
  readonly class: string
  readonly name: string,
  readonly reference: number
}

export type HoverThisVar = {
  readonly kind: 'ThisVar'
  methodId: number
  readonly name: string,
  readonly reference: number
}

export type HoverHeapObject = {
  readonly kind: 'HeapObject'
  readonly objId: number
}

export type HoverArrayCell = {
  readonly kind: 'ArrayCell'
  readonly index: number
  readonly objId: number
  /** The object the element points to, or -1 for `null` and primitives. */
  readonly reference: number
}

export type HoverField = {
  readonly kind: 'Field'
  readonly name: string,
  readonly reference: number
  readonly objId: number
}

/**
 * Describes one element that a view can color, such as a variable, an object, or a code line.
 *
 * Two terms describe why an element is colored:
 * - A **hovered** element is directly under the mouse. The view under the mouse sends every hovered element
 *   through `HoverSynchronizer`; one mouse position can stand for several elements.
 * - A **highlighted** element changes its color because something is hovered. Each view derives its
 *   highlights itself (see `HighlightInfo`).
 */
// eslint-disable-next-line vue/max-len
export type HoverInfo = HoverLine | HoverClass | HoverMethod | HoverCondition | HoverLocal | HoverStatic | HoverThisVar | HoverHeapObject | HoverArrayCell | HoverField | HoverMethodCall

/** Why an element is highlighted. */
export type HighlightReason =
  /** The element itself is hovered: it is directly under the mouse. */
  | 'hovered'
  /** The object a hovered variable, field, or array element points to. */
  | 'target'
  /**
   * A part of a hovered element: a field, array element, or String content of a hovered object,
   * a variable of a hovered method call's stack frame, or a static of a hovered class.
   */
  | 'member'
  /** A variable, field, or array element that points to a hovered object. */
  | 'referrer'
  /**
   * With the "Transitive" hover setting: an object reachable from a `target` object through fields, array elements,
   * or String backing arrays, or a reference row on the way to it.
   */
  | 'reachable'
  /** The variable or condition that a hovered Tabular View row changed. */
  | 'changedInRow'

/**
 * An element that a view colors because something is hovered, and why.
 * A hovered element is highlighted too, with the reason `hovered`; it gets the hovered color.
 */
export type HighlightInfo = {
  readonly element: HoverInfo
  readonly reason: HighlightReason
}
