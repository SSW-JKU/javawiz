import type { DataStructureGraphNode } from './dataStructureGraph'
import type { ProcessedHeapItem } from '@/dto/TraceState'

/**
 * True if the object of `node` was created in the step shown, so its box is drawn red ("changed") like a new object in
 * the Memory View. The answer comes from the trace (`isNew`), not from whether the box is new to the drawing: a view that
 * redraws from scratch, for example after a settings change, must not show old objects as new. At the first state,
 * every object counts as new.
 */
export function isNewNode (node: DataStructureGraphNode | undefined): boolean {
  return (node?.traceElement as ProcessedHeapItem | undefined)?.isNew === true
}
