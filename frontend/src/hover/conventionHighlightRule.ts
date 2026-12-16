import type { ProcessedHeapItem, ProcessedTraceState, Val } from '@/dto/TraceState'
import type { HighlightInfo, HighlightReason, HoverInfo, HoverMethodCall } from './types'
import type { HighlightRule } from './hoverState'
import { type HoverSettings, type ReferenceHighlightSource, useSettingsStore } from '@/store/SettingsStore'
import {
  createHoverArrayCell,
  createHoverField,
  createHoverHeapObject,
  createHoverLocal,
  createHoverStatic,
  createHoverThisVar
} from './hoverinfo-builder'

// The hover convention that every view follows when the mouse is over an element, in this view or in another one:
// - a variable, field, or array element highlights the object it points to;
// - an object highlights its fields or elements and everything pointing to it;
// - a method call highlights `this` and the local variables of its stack frame;
// - a class highlights its static fields.
// The user's hover settings (Settings overlay, "Hover Settings") refine this for every view alike. One of them decides
// which kinds of hovered elements also highlight the objects their variables point to: by default only variables,
// fields, and array elements do.
// docs/diagrams/hover-highlight-rule.svg shows the path through this file and where each setting decides;
// test/hoverSettingCombinations.testSupport.ts checks every combination of the settings.

/**
 * What the hovered elements highlight under the given hover settings, each with its reason, without the hovered
 * elements themselves (`useHighlights` adds those). Each highlight names exactly one element, such as an object's
 * header, a variable, a field, or a static; each view highlights the elements it shows.
 *
 * Example: a hovered reference local highlights only its target object (`target`), so other variables pointing to
 * the same object are not highlighted. A hovered object highlights its fields (`member`) and every variable pointing
 * to it (`referrer`).
 */
export function highlightsByConvention (
  hovered: readonly HoverInfo[], state: ProcessedTraceState | undefined, settings: HoverSettings
): HighlightInfo[] {
  return hovered.flatMap(element => {
    const own = highlightsOf(element, state, settings)
    if (highlightsTransitively(settings) && state) {
      // "Transitive": also everything reachable from the objects the element points to.
      return [...own, ...reachableHighlights(own, state, settings)]
    } else {
      // "Directly Pointed", or no trace state to follow references in.
      return own
    }
  })
}

/**
 * The highlight rule of every view, with the user's hover settings. `useHighlights` calls it inside a computed value,
 * so reading the settings store here makes every view recalculate its highlights when a setting changes, also while
 * the mouse rests on an element.
 */
export const conventionHighlightRule: HighlightRule = (hovered, state) =>
  highlightsByConvention(hovered, state, useSettingsStore().hover)

// The hover settings as questions the rule asks. The settings are a plain object, because the store saves them as JSON,
// so these are functions rather than methods.

/** Whether a hovered element of the kind `source` highlights the objects it points to ("Which things should highlight referenced objects?"). */
function highlightsReferencedObjects (source: ReferenceHighlightSource | undefined, settings: HoverSettings): boolean {
  // Elements no choice covers, such as a line, never highlight referenced objects.
  if (source === undefined)
    return false
  return settings.referenceHighlightSources.includes(source)
}

/** Whether also every object reachable from a referenced object is highlighted ("Transitive" instead of "Directly Pointed"). */
function highlightsTransitively (settings: HoverSettings): boolean {
  return settings.referencedObjectScope === 'transitive'
}

/** Whether a referenced object is highlighted with its contents ("Full Object" instead of "Header"). */
function highlightsFullObject (settings: HoverSettings): boolean {
  return settings.referencedObjectExtent === 'fullObject'
}

/**
 * The elements one hovered element highlights: its own parts and referrers, and, when the user checked its kind in the
 * hover setting, the objects that it or its parts point to (reason `target`).
 *
 * Example: a hovered object highlights its fields and referrers; only with "Objects" checked also the objects its
 * fields point to.
 */
function highlightsOf (hovered: HoverInfo, state: ProcessedTraceState | undefined, settings: HoverSettings): HighlightInfo[] {
  const own = ownHighlights(hovered, state)
  const source = referenceHighlightSource(hovered)
  if (!highlightsReferencedObjects(source, settings))
    return own
  let pointers: HoverInfo[]
  if (source === 'variables') {
    // A hovered variable, field, or array element points to its object itself.
    pointers = [hovered]
  } else {
    // An object, method call, or class points to objects through its parts (reason `member`), not through its
    // referrers, which point back to the hovered object.
    pointers = own.filter(({ reason }) => reason === 'member').map(({ element }) => element)
  }
  // Each object once, also when several parts point to it. A `reference` of -1 stands for a primitive or null.
  const targets = new Set<number>()
  for (const element of pointers) {
    if ('reference' in element && element.reference !== -1)
      targets.add(element.reference)
  }
  return [...own, ...[...targets].flatMap(objId => referencedObject(objId, 'target', state, settings))]
}

/** The choice of the hover setting that decides whether `hovered` highlights referenced objects, or none for kinds it does not cover. */
function referenceHighlightSource (hovered: HoverInfo): ReferenceHighlightSource | undefined {
  switch (hovered.kind) {
    case 'Local':
    case 'ThisVar':
    case 'Static':
    case 'Field':
    case 'ArrayCell':
      return 'variables'
    case 'HeapObject':
      return 'objects'
    case 'MethodCall':
      return 'methods'
    case 'Class':
      return 'classes'
    case 'Method':
    case 'Line':
    case 'Condition':
      return undefined
  }
}

/** What a hovered element highlights whatever the settings: the parts of an object, method call, or class, and an object's referrers. */
function ownHighlights (hovered: HoverInfo, state: ProcessedTraceState | undefined): HighlightInfo[] {
  switch (hovered.kind) {
    case 'HeapObject':
      // Without a trace state, neither the object's contents nor its referrers are known.
      if (!state)
        return []
      return [
        ...heapContents(state.heapAfterExecution.get(hovered.objId)).map(element => highlight(element, 'member')),
        ...referencesTo(hovered.objId, state, { includeStringBackingFields: true }).map(element => highlight(element, 'referrer'))
      ]
    case 'MethodCall':
      return frameVariables(hovered, state).map(element => highlight(element, 'member'))
    case 'Class': {
      const loadedClass = state?.loadedClassesAfterExecution.find(candidate => candidate.class === hovered.class)
      const statics = loadedClass?.staticFields.map(field => createHoverStatic(loadedClass.class, field.name, referenceId(field.value))) ?? []
      return statics.map(element => highlight(element, 'member'))
    }
    // A variable highlights only the object it points to, which depends on the settings. A method without a call
    // stands for no stack frame, so it highlights none.
    default:
      return []
  }
}

/**
 * The highlights of an object that a highlighted variable points to: its header, or with the "Full Object" setting
 * also its fields, array elements, or String content. The contents get the object's `reason`, not `member`, which
 * stays reserved for the parts of a hovered element.
 */
function referencedObject (
  objId: number, reason: HighlightReason, state: ProcessedTraceState | undefined, settings: HoverSettings
): HighlightInfo[] {
  const elements: HoverInfo[] = [createHoverHeapObject(objId)]
  // "Full Object" adds the contents; "Header" keeps only the header.
  if (highlightsFullObject(settings))
    elements.push(...heapContents(state?.heapAfterExecution.get(objId)))
  return elements.map(element => highlight(element, reason))
}

/**
 * With the "Transitive" setting: every object reachable from the objects in `own` that have reason `target`, and the
 * reference rows on the way, all with reason `reachable`. The rows make the Memory View highlight the arrows between
 * the objects, because an arrow is highlighted when both its ends are.
 */
function reachableHighlights (own: readonly HighlightInfo[], state: ProcessedTraceState, settings: HoverSettings): HighlightInfo[] {
  const targets: number[] = []
  for (const { element, reason } of own) {
    if (reason === 'target' && element.kind === 'HeapObject')
      targets.push(element.objId)
  }
  return reachableObjectIds(targets, state).flatMap(objId => {
    const rows = referenceRows(state.heapAfterExecution.get(objId)).map(({ row }) => highlight(row, 'reachable'))
    if (targets.includes(objId)) {
      // A start object already has its highlights with reason `target`; only the rows leading on are added.
      return rows
    } else {
      return [...referencedObject(objId, 'reachable', state, settings), ...rows]
    }
  })
}

/**
 * The IDs of the objects in `start` and of every object reachable from them through fields, array elements, and
 * String backing arrays, each once, so cycles end. Example: for `a.next = b`, `b.next = a`, `[a]` gives `[a, b]`.
 */
export function reachableObjectIds (start: readonly number[], state: ProcessedTraceState): number[] {
  const reached = new Set(start)
  const queue = [...reached]
  for (let objId = queue.shift(); objId !== undefined; objId = queue.shift()) {
    for (const { reference } of referenceRows(state.heapAfterExecution.get(objId))) {
      if (!reached.has(reference)) {
        reached.add(reference)
        queue.push(reference)
      }
    }
  }
  return [...reached]
}

/** The fields, array elements, or String backing field of a heap item that point to another heap item, each with its target. */
function referenceRows (heapItem: ProcessedHeapItem | undefined): { row: HoverInfo, reference: number }[] {
  // A row with a primitive or null value points nowhere and is left out.
  const row = (element: HoverInfo, value: Val) => {
    if (value.kind === 'ReferenceVal')
      return [{ row: element, reference: value.reference }]
    else
      return []
  }
  switch (heapItem?.kind) {
    case 'HeapObject':
      return heapItem.fields.flatMap(field => row(createHoverField(heapItem.id, field.name, referenceId(field.value)), field.value))
    case 'HeapArray':
      return heapItem.elements.flatMap(element => row(createHoverArrayCell(heapItem.id, element.index, referenceId(element.value)), element.value))
    case 'HeapString':
      return row(createHoverField(heapItem.id, heapItem.charArr.name, referenceId(heapItem.charArr.value)), heapItem.charArr.value)
    default:
      return []
  }
}

/** A highlight of `element` for `reason`. */
function highlight (element: HoverInfo, reason: HighlightReason): HighlightInfo {
  return { element, reason }
}

/** The referenced object ID from a trace value, or -1 for a primitive or null. */
function referenceId (value: Val): number {
  if (value.kind === 'ReferenceVal')
    return value.reference
  else
    return -1
}

/** The fields or elements of a heap item, each addressed independently of its outgoing reference. */
function heapContents (heapItem: ProcessedHeapItem | undefined): HoverInfo[] {
  switch (heapItem?.kind) {
    case 'HeapObject':
      return heapItem.fields.map(field => createHoverField(heapItem.id, field.name, referenceId(field.value)))
    case 'HeapArray':
      return heapItem.elements.map(element => createHoverArrayCell(heapItem.id, element.index, referenceId(element.value)))
    case 'HeapString':
      return [createHoverField(heapItem.id, heapItem.charArr.name, -1)]
    default:
      return []
  }
}

/**
 * The receiver and locals of the one frame a method call names, if that frame runs the call's method.
 */
function frameVariables (call: HoverMethodCall, state: ProcessedTraceState | undefined): HoverInfo[] {
  const frame = state?.stackAfterExecution[call.stackDepth]
  // Another call at the same depth, or no frame there at all, means this call is not on the stack.
  if (!frame || frame.entryStateIndex !== call.entryStateIndex)
    return []
  const variables: HoverInfo[] = []
  // A static method has no `this`.
  if (frame.this)
    variables.push(createHoverThisVar(call.stackDepth, 'this', frame.this.reference))
  for (const local of frame.localVariables)
    variables.push(createHoverLocal(frame.class, frame.method, local.name, referenceId(local.value), call.stackDepth))
  return variables
}

/**
 * Every static field, `this`, local variable, array element, and object field that points to the heap item `objId`,
 * in this order: statics, the stack frames from `main` to the innermost call, then the heap.
 * Frames are numbered by their stack depth, like in the Memory View: `main` is 0, the method it calls is 1, and so on.
 * The Memory View also uses the String backing fields when it displays them as reference rows.
 */
export function referencesTo (
  objId: number, state: ProcessedTraceState, options?: { includeStringBackingFields: boolean }
): HoverInfo[] {
  const references: HoverInfo[] = []

  for (const loadedClass of state.loadedClassesAfterExecution) {
    for (const staticField of loadedClass.staticFields) {
      if (staticField.value.kind === 'ReferenceVal' && staticField.value.reference === objId)
        references.push(createHoverStatic(loadedClass.class, staticField.name, objId))
    }
  }

  state.stackAfterExecution.forEach((frame, stackFrameNr) => {
    if (frame.this?.reference === objId)
      references.push(createHoverThisVar(stackFrameNr, 'this', objId))
    for (const local of frame.localVariables) {
      if (local.value.kind === 'ReferenceVal' && local.value.reference === objId)
        references.push(createHoverLocal(frame.class, frame.method, local.name, objId, stackFrameNr))
    }
  })

  for (const heapItem of state.heapAfterExecution.values()) {
    if (heapItem.kind === 'HeapArray') {
      for (const element of heapItem.elements) {
        if (element.value.kind === 'ReferenceVal' && element.value.reference === objId)
          references.push(createHoverArrayCell(element.arrayId, element.index, objId))
      }
    } else if (heapItem.kind === 'HeapObject') {
      for (const field of heapItem.fields) {
        if (field.value.kind === 'ReferenceVal' && field.value.reference === objId)
          references.push(createHoverField(field.heapObjectId ?? -1, field.name, objId))
      }
    } else if (options?.includeStringBackingFields && heapItem.charArr.value.kind === 'ReferenceVal' && heapItem.charArr.value.reference === objId) {
      references.push(createHoverField(heapItem.id, heapItem.charArr.name, objId))
    }
  }

  return references
}
