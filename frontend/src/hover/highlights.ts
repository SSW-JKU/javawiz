import type { HighlightInfo, HoverInfo } from './types'

// Coloring helpers for highlights. They depend on no store, so rendering code and its tests can use them
// without loading the application state.

/** True if a highlight with reason `hovered` names an element that `matches`: the element gets the hovered color. */
export function isHovered (highlights: readonly HighlightInfo[], matches: (element: HoverInfo) => boolean): boolean {
  return highlights.some(highlight => highlight.reason === 'hovered' && matches(highlight.element))
}

/**
 * True if any highlight names an element that `matches`, whatever the reason. An element that is not hovered
 * gets the highlighted color; rules that need both ends of an arrow check each end with this.
 */
export function isHighlighted (highlights: readonly HighlightInfo[], matches: (element: HoverInfo) => boolean): boolean {
  return highlights.some(highlight => matches(highlight.element))
}

/** The highlighted elements without their reasons, in order, for matchers that take a `HoverInfo[]`. */
export function highlightedElements (highlights: readonly HighlightInfo[]): HoverInfo[] {
  return highlights.map(highlight => highlight.element)
}

/** The hovered elements among the highlights (reason `hovered`), for matchers that take a `HoverInfo[]`. */
export function hoveredElements (highlights: readonly HighlightInfo[]): HoverInfo[] {
  return highlights.filter(highlight => highlight.reason === 'hovered').map(highlight => highlight.element)
}
