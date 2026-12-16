import type { StackFrame } from '@/dto/TraceState'
import type { HoverInfo, HoverMethodCall } from './types'

// Hover infos describe an element by its data (class, method, name, referenced object), not by an
// identifier string, so every view can match them against its own elements without knowing their ids.

export function createHoverLine (lineNr: number, localUri: string, stateIndex?: number): HoverInfo {
  return {
    kind: 'Line',
    lineNr,
    localUri,
    ...(stateIndex === undefined ? {} : { stateIndex })
  }
}

export function createHoverClass (clazz: string): HoverInfo {
  return {
    kind: 'Class',
    class: clazz
  }
}

export function createHoverMethod (clazz: string, method: string): HoverInfo {
  return {
    kind: 'Method',
    class: clazz,
    method
  }
}

export function createHoverMethodCall (clazz: string, method: string, stackDepth: number, entryStateIndex: number): HoverMethodCall {
  return {
    kind: 'MethodCall',
    class: clazz,
    method,
    stackDepth,
    entryStateIndex
  }
}

/** The call a stack frame stands for, given the frame's depth counted from `main` (0). */
export function methodCallOfFrame (frame: StackFrame, stackDepth: number): HoverMethodCall {
  return createHoverMethodCall(frame.class, frame.method, stackDepth, frame.entryStateIndex)
}

/**
 * The receiver a stack frame's call runs on: the object of `this`, or the class for a static method.
 * The Sequence Diagram View sends it together with the call, because a box or arrow sits on that receiver's lifeline.
 */
export function receiverOfFrame (frame: StackFrame): HoverInfo {
  return frame.this ? createHoverHeapObject(frame.this.reference) : createHoverClass(frame.class)
}

/** True if `a` and `b` are the same method call: entered in the same trace state at the same depth. */
export function sameMethodCall (a: HoverMethodCall, b: HoverMethodCall): boolean {
  return a.entryStateIndex === b.entryStateIndex && a.stackDepth === b.stackDepth
}

export function createHoverCondition (clazz: string, expression: string): HoverInfo {
  return {
    kind: 'Condition',
    class: clazz,
    expression
  }
}

export function createHoverLocal (clazz: string, method: string, name: string, reference: number, stackFrameNr?: number): HoverInfo {
  return {
    kind: 'Local',
    class: clazz,
    method,
    name,
    reference,
    ...(stackFrameNr === undefined ? {} : { stackFrameNr })
  }
}

export function createHoverStatic (clazz: string, name: string, reference: number): HoverInfo {
  return {
    kind: 'Static',
    class: clazz,
    name,
    reference
  }
}

export function createHoverThisVar (methodId: number, name: string, reference: number): HoverInfo {
  return {
    kind: 'ThisVar',
    methodId,
    name,
    reference
  }
}

export function createHoverHeapObject (objId: number): HoverInfo {
  return {
    kind: 'HeapObject',
    objId
  }
}

export function createHoverArrayCell (objId: number, index: number, reference: number): HoverInfo {
  return {
    kind: 'ArrayCell',
    objId,
    index,
    reference
  }
}

export function createHoverField (objId: number, name: string, reference: number): HoverInfo {
  return {
    kind: 'Field',
    objId,
    name,
    reference
  }
}
