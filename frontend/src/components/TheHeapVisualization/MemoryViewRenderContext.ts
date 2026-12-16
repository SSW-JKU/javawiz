import type { HighlightInfo, HoverInfo } from '@/hover/types'
import { isHighlighted, isHovered } from '@/hover/highlights'
import { hoverBackground } from './constants'
import {
  DEFAULT_DATA_STRUCTURE_VISIBILITY_SETTINGS,
  type DataStructureVisibilitySettings
} from './DataStructureVisibility'

/** Mutable rendering inputs that belong to exactly one Memory View chart. */
export class MemoryViewRenderContext {
  private _dataStructureVisibilitySettings: DataStructureVisibilitySettings = {
    ...DEFAULT_DATA_STRUCTURE_VISIBILITY_SETTINGS
  }
  private _showMemory = false
  private _highlights: () => readonly HighlightInfo[] = () => []

  public get dataStructureVisibilitySettings (): Readonly<DataStructureVisibilitySettings> {
    return this._dataStructureVisibilitySettings
  }

  public setDataStructureVisibilitySettings (settings: DataStructureVisibilitySettings): void {
    this._dataStructureVisibilitySettings = { ...settings }
  }

  public get showMemory (): boolean {
    return this._showMemory
  }

  public setShowMemory (showMemory: boolean): void {
    this._showMemory = showMemory
  }

  /**
   * Tells the context where to read the current highlights from. The chart passes its reactive highlights, so
   * every render reads the current ones; a test can pass a fixed list.
   */
  public setHighlightSource (highlights: () => readonly HighlightInfo[]): void {
    this._highlights = highlights
  }

  /** The background of a cell: hovered color, highlighted color, or `normal`, depending on the highlights that name it. */
  public hoverBackground (matches: (element: HoverInfo) => boolean, normal: string, header: boolean): string {
    const highlights = this._highlights()
    return hoverBackground(isHovered(highlights, matches), isHighlighted(highlights, matches), normal, header)
  }

  /** True if a hovered element (reason `hovered`) is one that `matches`. */
  public isHovered (matches: (element: HoverInfo) => boolean): boolean {
    return isHovered(this._highlights(), matches)
  }

  /** True if any highlight, including a hovered element, names an element that `matches`. */
  public isHighlighted (matches: (element: HoverInfo) => boolean): boolean {
    return isHighlighted(this._highlights(), matches)
  }
}
