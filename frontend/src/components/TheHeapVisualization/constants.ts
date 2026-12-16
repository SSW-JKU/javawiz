import { colors } from '@/helpers/colors'

export const DEFAULT_TRANSITION_TIME = 1250

export const MIN_WIDTH = 30

/**
 * Minimum width, in points, of the two cells around a reference's start dot: the empty cell left of the dot
 * and the value cell right of it. Graphviz needs it because these cells have no text when a reference is
 * expanded. 13 matches the width of two Courier characters at the content font size plus the cell border.
 * Wider values, such as numbers or `null`, are not affected.
 */
export const REFERENCE_DOT_CELL_WIDTH = 13

export const CLUSTER_TITLE_FONT_SIZE = 12
/**
 * Height of the Statics and Stack header cells. It matches the height Graphviz gives the Heap box's title strip
 * for a bold Arial title of CLUSTER_TITLE_FONT_SIZE, so the three blue bars are equally tall and the Stack and
 * Heap titles line up. Change it together with CLUSTER_TITLE_FONT_SIZE or FONT_FACE_CLUSTER_TITLE.
 */
export const MAIN_HEADER_HEIGHT = 24
export const CONTENT_FONT_SIZE = 9

export const MAX_ARRAY_ELEMENTS = 5

export const MAX_FIELDS_THRESHOLD = 7
export const MAX_SHOWN_FIELDS = 4 // actually shown object fields if above threshold was reached

export const WHITE = '#ffffff'

export const MAIN_HEADER_BG_COLOR = colors.secondaryBlue
// Text on main headers is white, because black text on the dark header blue is hard to read.
export const MAIN_HEADER_FONT_COLOR = WHITE
// A new heap item's title is red, like its frame and changed values. On the blue header this gives a contrast of
// about 2.0, which is accepted here so that the title clearly reads as red (JW-870).
export const NEW_HEAP_ITEM_HEADER_FONT_COLOR = '#ff0000'
// The dark green of highlighted headers must carry white and black text, so red on it would be unreadable (about
// 1.15). A highlighted new heap item therefore gets this darker green, on which red reaches about 2.0, as on the blue.
export const NEW_HEAP_ITEM_HIGHLIGHT_HEADER_BG = '#2e5a2a'
// A hovered header uses the light orange of hovered cells, on which white or red text is hard to read (contrast
// about 1.3 and 3.0). Black (15.8) and dark red (5.5) keep its title readable, also for a new heap item.
export const HOVERED_HEADER_FONT_COLOR = '#000000'
export const HOVERED_NEW_HEAP_ITEM_HEADER_FONT_COLOR = '#b00000'

export const HOVERED_BG = colors.hoveredBackground
export const HIGHLIGHT_BG = colors.highlightBackground
export const HIGHLIGHT_HEADER_BG = colors.highlightHeaderBackground

/**
 * Chooses the hover fill for a Memory View cell. A direct match takes precedence over a related match.
 * A hovered cell is light orange, also a header; a highlighted header keeps a darker green than a highlighted cell.
 */
export function hoverBackground (isHovered: boolean, isHighlighted: boolean, normal: string, header: boolean): string {
  if (isHovered)
    return HOVERED_BG
  if (isHighlighted)
    return header ? HIGHLIGHT_HEADER_BG : HIGHLIGHT_BG
  return normal
}

export const SUB_HEADER_BG_COLOR = colors.paleBlue
// This blue keeps bold type labels at 3:1 contrast against the light orange hover fill.
export const TYPE_FONT_COLOR = '#007aff'

export const TABLE_FORMAT = 'border="0" cellborder="1" cellspacing="0"'

// note KK: the font face set in the graph attributes does not apply to the "HTML-like" labels..
// viz.js says: "When used in Viz.js, Graphviz only knows about font metrics for Courier, Times, Helvetica, and Arial", this is most probably also true for d3-graphviz
export const FONT_FACE_TABLES = 'Courier'
export const FONT_FACE_CLUSTER_TITLE = 'Arial'
export const FONT_FACE_VALUES = 'Arial'

// const NULL_VAL = '&#9679;'
export const NULL_VAL = `<font face="${FONT_FACE_VALUES}"><i>null&nbsp;&nbsp;</i></font>`

export const CHANGED_VAR_COLOR = '#ff0000'
export const UNCHANGED_VAR_COLOR = '#000000'
export const CHANGED_VAR_TAG = 'b'
export const UNCHANGED_VAR_TAG = 'font'
export const NewLine = '\n\r'
