import type { HoverInfo } from '@/hover/types'

import { HeapVizTraceState } from './Types/HeapVizTraceState'
import { HeapVizHeapString } from './Types/HeapVizHeapString'
import { HeapVizHeapArray } from './Types/HeapVizHeapArray'
import { IHeapVizHeapItem } from './Types/HeapVizHeapItem'
import { HeapVizHeapObject } from './Types/HeapVizHeapObject'
import { HeapVizHeapArrayElementVar } from './Types/HeapVizHeapArrayElementVar'
import { HeapVizVar } from './Types/HeapVizVar'
import {
  createHoverField,
  createHoverClass,
  createHoverHeapObject,
  createHoverArrayCell,
  createHoverThisVar,
  createHoverStatic,
  createHoverLocal
} from '@/hover/hoverinfo-builder'
import { HeapVizReferenceVal } from './Types/HeapVizReferenceVal'

import { HeapVizStackFrame } from './Types/HeapVizStackFrame'
import { HeapVizLoadedClass } from './Types/HeapVizLoadedClass'
import { HeapVizVal } from './Types/HeapVizVal'
import { loadedClassIdentifier, stackFrameIdentifier } from '@/identifiers/trace-identifiers'

/**
 * What a record of the Memory View stands for, with the data needed to build its hover infos.
 * A record is a table row or header that has its own identifier, such as a local or a heap object.
 */
export type HoverTarget =
  | { kind: 'local', stackFrameNr: number, stackFrame: HeapVizStackFrame, variable: HeapVizVar }
  | { kind: 'this', stackFrameNr: number, variable: HeapVizVar }
  | { kind: 'static', loadedClass: HeapVizLoadedClass, variable: HeapVizVar }
  | { kind: 'field', heapObject: HeapVizHeapObject, variable: HeapVizVar }
  | { kind: 'arrayElement', array: HeapVizHeapArray, element: HeapVizHeapArrayElementVar }
  /** The `value` row of a String can expand the backing array when it is displayed. */
  | { kind: 'stringValue', heapString: HeapVizHeapString, variable: HeapVizVar }
  | { kind: 'heapItem', heapItem: IHeapVizHeapItem }
  | { kind: 'method', stackFrame: HeapVizStackFrame }
  | { kind: 'class', loadedClass: HeapVizLoadedClass }

/**
 * Maps the identifier of every record in `state` to what it stands for. The kind of a record is known
 * from where it sits in the state (a stack frame, a loaded class, a heap item), so no identifier is decoded.
 *
 * Example: for the local `n` in frame 1, `collectHoverTargets(state).get('local_1_n')` is
 * `{ kind: 'local', stackFrameNr: 1, stackFrame, variable }`.
 */
export function collectHoverTargets (state: HeapVizTraceState): Map<string, HoverTarget> {
  const targets = new Map<string, HoverTarget>()
  state.stackAfterExecution.forEach((stackFrame, stackFrameNr) => {
    targets.set(stackFrameIdentifier(stackFrameNr), { kind: 'method', stackFrame })
    if (stackFrame.this)
      targets.set(stackFrame.this.identifier, { kind: 'this', stackFrameNr, variable: stackFrame.this })
    for (const variable of stackFrame.localVariables)
      targets.set(variable.identifier, { kind: 'local', stackFrameNr, stackFrame, variable })
  })
  for (const loadedClass of state.loadedClassesAfterExecution) {
    if (loadedClass.staticFields.length > 0)
      targets.set(loadedClassIdentifier(loadedClass), { kind: 'class', loadedClass })
    for (const variable of loadedClass.staticFields)
      targets.set(variable.identifier, { kind: 'static', loadedClass, variable })
  }
  for (const heapItem of state.heapAfterExecution.values()) {
    targets.set(heapItem.identifier, { kind: 'heapItem', heapItem })
    if (heapItem instanceof HeapVizHeapObject) {
      for (const variable of heapItem.fields)
        targets.set(variable.identifier, { kind: 'field', heapObject: heapItem, variable })
    } else if (heapItem instanceof HeapVizHeapArray) {
      for (const element of heapItem.elements)
        targets.set(element.identifier, { kind: 'arrayElement', array: heapItem, element })
    } else if (heapItem instanceof HeapVizHeapString) {
      targets.set(heapItem.charArr.identifier, { kind: 'stringValue', heapString: heapItem, variable: heapItem.charArr })
    }
  }
  return targets
}

/** The referenced heap item id, or -1 for `null` and primitives. */
function referenceOf (value: HeapVizVal): number {
  return value instanceof HeapVizReferenceVal ? value.reference : -1
}

/**
 * The hover info the Memory View sends while the mouse is over `target`: the element under the mouse only.
 * The header of a heap item and the compact text of a String stand for the item itself.
 * The receiving views derive their highlights, such as the object a variable points to, themselves.
 */
export function hoverInfoForTarget (target: HoverTarget): HoverInfo {
  switch (target.kind) {
    case 'local':
      return createHoverLocal(target.stackFrame.class, target.stackFrame.method, target.variable.name, referenceOf(target.variable.value), target.stackFrameNr)
    case 'this':
      return createHoverThisVar(target.stackFrameNr, 'this', referenceOf(target.variable.value))
    case 'static':
      return createHoverStatic(target.loadedClass.class, target.variable.name, referenceOf(target.variable.value))
    case 'field':
      return createHoverField(target.heapObject.id, target.variable.name, referenceOf(target.variable.value))
    case 'arrayElement':
      return createHoverArrayCell(target.array.id, target.element.index, referenceOf(target.element.value))
    case 'stringValue':
      return target.heapString.fieldIsVisible
        ? createHoverField(target.heapString.id, target.variable.name, referenceOf(target.variable.value))
        : createHoverHeapObject(target.heapString.id)
    case 'heapItem':
      return createHoverHeapObject(target.heapItem.id)
    case 'method':
      return target.stackFrame.methodCall
    case 'class':
      return createHoverClass(target.loadedClass.class)
  }
}
