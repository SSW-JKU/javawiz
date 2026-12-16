import type { HoverInfo, HoverMethodCall } from '@/hover/types'
import { HoverSynchronizer } from '@/hover/HoverSynchronizer'
import { Arrow, Box, LifeLine } from '@/components/TheSequenceDiagram/types'
import { createHoverClass, createHoverHeapObject, sameMethodCall } from '@/hover/hoverinfo-builder'

// A call arrow, its activation box, and its return arrow are three drawings of one method call (`call`), which runs on
// the object or class of a lifeline (`receiver`). Hovering any of them sends both as hovered elements. Every view then
// colors the parts of that call and the receiver orange, wherever it shows them.
//
// The `isHovered…` matchers tell whether an element is hovered itself, so the view colors it orange. The `isHighlighted…`
// matchers take every highlight, the hovered ones included, and also match elements derived from a hovered element,
// such as the arrows a hovered call makes inside its box, which the view colors green.

/** True if `infos` contain `call`, the call a box or arrow stands for. */
function containsCall (infos: readonly HoverInfo[], call: HoverMethodCall | undefined): boolean {
  return call !== undefined && infos.some(info => info.kind === 'MethodCall' && sameMethodCall(info, call))
}

/** True if the hovered elements contain the call this box stands for. */
export function isHoveredBox (hovered: readonly HoverInfo[], box: Box): boolean {
  return containsCall(hovered, box.call)
}

/** True if the hovered elements contain the call this arrow belongs to: its call arrow, or its return arrow. */
export function isHoveredArrow (hovered: readonly HoverInfo[], arrow: Arrow): boolean {
  return containsCall(hovered, arrow.call)
}

/**
 * True if the object or class this lifeline stands for is hovered: the lifeline header itself, the receiver of a hovered
 * box or arrow, or the same object or class hovered in another view.
 */
export function isHoveredLifeLine (hovered: readonly HoverInfo[], lifeLine: LifeLine): boolean {
  return hovered.some(info =>
    (info.kind === 'HeapObject' && lifeLine.heapObjectId !== undefined && info.objId === lifeLine.heapObjectId) ||
    (info.kind === 'Class' && lifeLine.heapObjectId === undefined && info.class === lifeLine.className))
}

/** True if any highlight names the call this arrow belongs to. */
export function isHighlightedArrow (highlighted: HoverInfo[], arrow: Arrow): boolean {
  return containsCall(highlighted, arrow.call)
}

/** True if any highlight names the call this box stands for. */
export function isHighlightedBox (highlighted: HoverInfo[], box: Box): boolean {
  return containsCall(highlighted, box.call)
}

/**
 * True if `arrow` is made inside the box of a highlighted call, for example the calls a hovered method makes.
 * A constructor arrow counts from the box's start; the box's own return arrow does not count.
 */
export function isHighlightedRefArrow (highlighted: HoverInfo[], arrow: Arrow, boxes: Box[], timeIdx: number): boolean {
  if (arrow.time === undefined || arrow.kind === 'Return')
    return false
  return boxes.some(box => {
    if (arrow.fromBoxIndex !== box.index || !containsCall(highlighted, box.call) || containsCall([box.call!], arrow.call))
      return false
    const end = box.end ?? timeIdx
    return arrow.kind === 'Constructor'
      ? arrow.time! >= box.start && arrow.time! <= end
      : arrow.time! > box.start && arrow.time! < end
  })
}

/** True if any highlight names this lifeline's object or class, or a variable named like the lifeline that points to its object. */
export function isHighlightedLifeLine (highlighted: HoverInfo[], lifeLine: LifeLine): boolean {
  return isHoveredLifeLine(highlighted, lifeLine) ||
    highlighted.some(info => info.kind === 'Local' && info.name === lifeLine.label && info.reference === lifeLine.heapObjectId)
}

/**
 * The lifeline as a hover target: its object, or only its class for a static lifeline.
 * A lifeline without a heap object id (or with id 0, which no object has) is static.
 */
function lifeLineTarget (lifeLine: LifeLine): { class: string, heapObjectId?: number } {
  return lifeLine.heapObjectId ? { class: lifeLine.className, heapObjectId: lifeLine.heapObjectId } : { class: lifeLine.className }
}

/**
 * The hovered elements of a call arrow or return arrow: its method call and the call's receiver.
 * A constructor arrow drawn for an object found in a field stands for no call; it sends the object it creates.
 */
export function getArrowHoverInfos (arrow: Arrow): HoverInfo[] {
  if (arrow.call && arrow.receiver)
    return [arrow.call, arrow.receiver]
  return arrow.to ? [getLifeLineHoverInfo(arrow.to)] : []
}

/**
 * The hovered elements of an activation box: its method call and the call's receiver.
 * A box drawn for an object found in a field stands for no call; it sends the object of its lifeline.
 */
export function getBoxHoverInfos (box: Box): HoverInfo[] {
  if (box.call && box.receiver)
    return [box.call, box.receiver]
  return [getLifeLineHoverInfo(box.lifeLine)]
}

/** The hover info for a lifeline: its object, or its class for a static lifeline. */
export function getLifeLineHoverInfo (lifeLine: LifeLine): HoverInfo {
  const { class: clazz, heapObjectId } = lifeLineTarget(lifeLine)
  return heapObjectId !== undefined ? createHoverHeapObject(heapObjectId) : createHoverClass(clazz)
}

/** Sends the elements under the mouse: one element, or a method call together with its receiver. */
export function onHover (hovered: readonly HoverInfo[]) {
  HoverSynchronizer.hover(hovered)
}
