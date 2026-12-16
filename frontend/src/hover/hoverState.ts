import { computed, type ComputedRef, toRaw } from 'vue'
import type { ProcessedTraceState } from '@/dto/TraceState'
import { useGeneralStore } from '@/store/GeneralStore'
import { HoverSynchronizer } from './HoverSynchronizer'
import type { HighlightInfo, HoverInfo } from './types'

/**
 * Derives a view's highlights from all hovered elements and the trace state the view shows.
 * A rule returns only what it derives; the hovered elements themselves are added by `useHighlights`.
 *
 * Example: for the hovered local `head` pointing to object 7, a rule returns `[{ element: HeapObject 7, reason: 'target' }]`.
 */
export type HighlightRule = (hovered: readonly HoverInfo[], state: ProcessedTraceState | undefined) => HighlightInfo[]

/**
 * The highlights of one view: every hovered element with reason `hovered`, followed by what `rule` derives,
 * each highlight once. This is the one place where highlights are recalculated: the result updates whenever
 * the hovered elements or the trace state change, so a step taken while the mouse rests on an element updates
 * the highlights too.
 *
 * `traceState` defaults to the trace state every view shows; a view that keeps its own copy passes it instead.
 *
 * Usage in a view: `const highlights = useHighlights(conventionHighlightRule)` and `watch(highlights, () => redraw())`.
 */
export function useHighlights (
  rule: HighlightRule,
  traceState: () => ProcessedTraceState | undefined = currentProcessedTraceState
): ComputedRef<readonly HighlightInfo[]> {
  return computed(() => {
    const hovered = HoverSynchronizer.hovered()
    if (hovered.length === 0)
      return []
    return uniqueHighlights([
      ...hovered.map((element): HighlightInfo => ({ element, reason: 'hovered' })),
      ...rule(hovered, traceState())
    ])
  })
}

/** The processed trace state the views show, or `undefined` before the program has started. */
export function currentProcessedTraceState (): ProcessedTraceState | undefined {
  // The store's trace data is reactive; the views work on the plain objects, as they get them elsewhere.
  return toRaw(useGeneralStore().currentTraceData)?.processedTraceState
}

/** Keeps the first of several equal highlights (same element and reason). */
function uniqueHighlights (highlights: readonly HighlightInfo[]): HighlightInfo[] {
  const seen = new Set<string>()
  return highlights.filter(highlight => {
    const key = JSON.stringify(highlight)
    if (seen.has(key))
      return false
    seen.add(key)
    return true
  })
}
