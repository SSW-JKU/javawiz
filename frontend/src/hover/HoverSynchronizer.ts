import { shallowRef } from 'vue'
import { HoverInfo } from './types'

/**
 * Holds the hovered elements, the elements directly under the mouse, for all views.
 *
 * The view under the mouse calls `hover` with every element at the mouse position. Every view reads the
 * hovered elements reactively, usually through `useHighlights`, and derives its own highlights from them.
 */
export class HoverSynchronizer {
  // The arrays are always replaced, never changed in place, so `shallowRef` only needs to track the
  // reference; tracking every element deeply would only cost time.
  private static readonly current = shallowRef<readonly HoverInfo[]>([])

  /**
   * Stores the hovered elements; an empty array means that nothing is hovered. A mouse move inside the same
   * cell sends the same elements again, so an unchanged hover is ignored instead of making every view update.
   *
   * Example: `HoverSynchronizer.hover([createHoverLine(6, uri), createHoverLocal('A', 'main', 'n', 10, 0)])`.
   */
  public static hover (hovered: readonly HoverInfo[]) {
    // Hover infos are small plain objects, so comparing their JSON is cheap and exact.
    if (JSON.stringify(hovered) === JSON.stringify(HoverSynchronizer.current.value))
      return
    HoverSynchronizer.current.value = [...hovered]
  }

  /** The hovered elements, in the order the view under the mouse sent them. Reading it inside a `computed` or `watch` tracks changes. */
  public static hovered (): readonly HoverInfo[] {
    return HoverSynchronizer.current.value
  }

  public static clear () {
    HoverSynchronizer.hover([])
  }
}
