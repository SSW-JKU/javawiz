import { select } from 'd3-selection'
import { ProcessedTraceState } from '@/dto/TraceState'
import { buildDataStructureGraph } from './dataStructureGraph'

/**
 * Moves element from fromPos to toPos, if toPos is -1 element is appended
 * @param array array which should be changed
 * @param fromPos position from which the element should be cut
 * @param toPos position to which the element should be moved, -1 for appending
 */
export function moveElemInArray (array: any[] | undefined, fromPos: number, toPos: number) {
  if (!array) {
    return
  }
  const element = array[fromPos]
  array.splice(fromPos, 1)
  if (toPos === -1) {
    array.push(element)
  } else {
    array.splice(toPos, 0, element)
  }
}

/**
 * removes all children of the DOM-element with the given selector
 * @param selector selector to get the element of which the children should be deleted
 */
export function removeChildren (selector: string) {
  select(selector).selectAll('*')
    .remove()
}

/**
 * Builds the data-structure graph of the shown trace state (see `buildDataStructureGraph`) from its classes, stack,
 * and heap after execution. At the first state these mark everything as new, as in every other view.
 */
export function getDataStructureGraph (
  traceState: ProcessedTraceState,
  onlyCurrentStackFrame?: boolean
) {
  return buildDataStructureGraph(
    traceState.loadedClassesAfterExecution,
    traceState.stackAfterExecution,
    traceState.heapAfterExecution,
    onlyCurrentStackFrame
  )
}
