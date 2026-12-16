import type { strict as StrictAssert } from 'node:assert'
import { shallowRef } from 'vue'
import { heapMap } from './heapMap'
import type { ProcessedTraceState } from '@/dto/TraceState'
import type { TraceData } from '@/debugger/TraceData'
import type { HighlightInfo, HoverInfo } from '@/hover/types'
import { createHoverHeapObject, createHoverLine, createHoverLocal } from '@/hover/hoverinfo-builder'
import { HoverSynchronizer } from '@/hover/HoverSynchronizer'
import { currentProcessedTraceState, type HighlightRule, useHighlights } from '@/hover/hoverState'
import { highlightedElements, isHighlighted, isHovered } from '@/hover/highlights'
import { useGeneralStore } from '@/store/GeneralStore'

const line = createHoverLine(6, 'file:///A.java')
const head = createHoverLocal('A', 'main', 'head', 10, 0)
const alias = createHoverLocal('A', 'main', 'alias', 10, 0)

/** Every hovered variable highlights its target object, so two aliases derive the same highlight twice. */
const targetRule: HighlightRule = hovered => hovered.flatMap(info =>
  info.kind === 'Local' && info.reference !== -1 ? [{ element: createHoverHeapObject(info.reference), reason: 'target' } as const] : [])

function state (stateIndex: number, objectIds: number[] = []): ProcessedTraceState {
  const heap = objectIds.map(id => ({ kind: 'HeapObject', id, type: 'A', faked: false, loadedClass: undefined, fields: [] } as const))
  return {
    kind: 'ProcessedTraceState', localUri: '', line: 1, stateIndex,
    heapBeforeExecution: heapMap(heap), stackBeforeExecution: [], loadedClassesBeforeExecution: [],
    heapAfterExecution: heapMap(heap), stackAfterExecution: [], loadedClassesAfterExecution: []
  }
}

/** `useHighlights` lists every hovered element with reason `hovered`, then the derived highlights, each once. */
export function runHighlightAssertions (assert: typeof StrictAssert): void {
  try {
    const highlights = useHighlights(targetRule, () => undefined)
    assert.deepEqual(highlights.value, [], 'nothing is highlighted while nothing is hovered')

    HoverSynchronizer.hover([line, head, alias])
    assert.deepEqual(highlights.value, [
      { element: line, reason: 'hovered' },
      { element: head, reason: 'hovered' },
      { element: alias, reason: 'hovered' },
      { element: createHoverHeapObject(10), reason: 'target' }
    ], 'every hovered element is highlighted as hovered, even one the rule derives nothing for, and duplicates are removed')

    HoverSynchronizer.hover([head])
    assert.deepEqual(highlights.value, [
      { element: head, reason: 'hovered' },
      { element: createHoverHeapObject(10), reason: 'target' }
    ], 'the highlights follow a new hover')

    HoverSynchronizer.clear()
    assert.deepEqual(highlights.value, [], 'clearing the hover clears the highlights')
  } finally {
    HoverSynchronizer.clear()
  }
}

/** A step taken while the mouse rests on an element updates the highlights without a new hover. */
export function runTraceStateChangeAssertions (assert: typeof StrictAssert): void {
  try {
    const traceState = shallowRef(state(1, [10]))
    // Highlights the hovered object only while it exists in the shown trace state.
    const existingObjectRule: HighlightRule = (hovered, shown) => hovered.flatMap(info =>
      info.kind === 'Local' && shown?.heapAfterExecution.has(info.reference)
        ? [{ element: createHoverHeapObject(info.reference), reason: 'target' } as const]
        : [])
    const highlights = useHighlights(existingObjectRule, () => traceState.value)

    HoverSynchronizer.hover([head])
    assert.ok(highlights.value.some(highlight => highlight.reason === 'target'), 'object 10 exists in the first state')

    traceState.value = state(2, [])
    assert.deepEqual(highlights.value, [{ element: head, reason: 'hovered' }], 'the next state no longer has object 10')
  } finally {
    HoverSynchronizer.clear()
  }
}

/** The views get the processed trace state of the trace data as it is, at the first step too. */
export function runFirstStepAssertions (assert: typeof StrictAssert): void {
  const first = state(0)
  const store = useGeneralStore()
  store.currentTraceData = { processedTraceState: first } as unknown as TraceData

  assert.equal(currentProcessedTraceState(), first, 'at the first step, the processed first state is used as it is')

  try {
    const shown: (ProcessedTraceState | undefined)[] = []
    const highlights = useHighlights((_, traceState) => { shown.push(traceState); return [] })
    HoverSynchronizer.hover([head])
    void highlights.value
    assert.equal(shown.at(-1)?.stateIndex, 0, 'by default, the rule gets the first-step state')

    const later = state(5)
    store.currentTraceData = { processedTraceState: later } as unknown as TraceData
    assert.equal(currentProcessedTraceState()?.stateIndex, 5, 'after the first step, the processed trace state is used as it is')
    void highlights.value
    assert.equal(shown.at(-1)?.stateIndex, 5, 'the highlights follow the store')
  } finally {
    HoverSynchronizer.clear()
    store.currentTraceData = undefined
  }
}

/** Hovered wins over every other reason; a highlight of any reason makes an element highlighted. */
export function runColoringHelperAssertions (assert: typeof StrictAssert): void {
  const isHead = (element: HoverInfo) => element.kind === 'Local' && element.name === 'head'
  const isObject = (element: HoverInfo) => element.kind === 'HeapObject' && element.objId === 10
  const highlights: HighlightInfo[] = [
    { element: head, reason: 'hovered' },
    { element: head, reason: 'referrer' },
    { element: createHoverHeapObject(10), reason: 'target' }
  ]
  assert.equal(isHovered(highlights, isHead), true, 'a hovered element that is also a referrer counts as hovered')
  assert.equal(isHighlighted(highlights, isHead), true)
  assert.equal(isHovered(highlights, isObject), false, 'a target is not hovered')
  assert.equal(isHighlighted(highlights, isObject), true, 'a target is highlighted')
  assert.equal(isHighlighted([], isObject), false)
  assert.deepEqual(highlightedElements(highlights), [head, head, createHoverHeapObject(10)], 'the elements, in order, without reasons')
}
