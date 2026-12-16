export const DEFINITIONS = {
  urls: {
    dot: 'url(#dot)',
    redDot: 'url(#dotRed)',
    // Markers of a hovered element's arrow are orange; markers of an arrow that is only highlighted are green.
    hoveredDot: 'url(#dotHovered)',
    highlightedDot: 'url(#dotHighlighted)',
    arrow: 'url(#arrow)',
    redArrow: 'url(#arrowRed)',
    hoveredArrow: 'url(#arrowHovered)',
    highlightedArrow: 'url(#arrowHighlighted)',
    thinArrow: 'url(#arrowThin)',
    thinHoveredArrow: 'url(#arrowThinHovered)',
    thinHighlightedArrow: 'url(#arrowThinHighlighted)'
  },
  triangle: '#triangle'
}

/**
 * The dot or arrowhead marker of a pointer: orange when the pointer belongs to a hovered element, green when it is
 * only highlighted, otherwise `normal` (for example the red marker of a changed pointer).
 * Example: `pointerMarker('Arrow', false, true, DEFINITIONS.urls.arrow)` gives the green `DEFINITIONS.urls.highlightedArrow`.
 */
export function pointerMarker (marker: 'Dot' | 'Arrow', hovered: boolean, highlighted: boolean, normal: string): string {
  if (hovered)
    return marker === 'Dot' ? DEFINITIONS.urls.hoveredDot : DEFINITIONS.urls.hoveredArrow
  if (highlighted)
    return marker === 'Dot' ? DEFINITIONS.urls.highlightedDot : DEFINITIONS.urls.highlightedArrow
  return normal
}
