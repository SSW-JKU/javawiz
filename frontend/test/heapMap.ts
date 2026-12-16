/**
 * Keys test heap items by id, the way trace state processing stores the heap
 * (`ProcessedTraceState.heapBeforeExecution`/`heapAfterExecution`). Tests write heaps as lists
 * like the backend sends them; this file has no `@/` imports, so tests run with and without Vite can use it.
 */
export function heapMap<T extends { readonly id: number }> (items: readonly T[]): Map<number, T> {
  return new Map(items.map(item => [item.id, item]))
}
