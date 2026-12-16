import { IVar } from '@/dto/TraceState';
import { MIN_WIDTH, REFERENCE_DOT_CELL_WIDTH, TYPE_FONT_COLOR, WHITE } from '../constants';
import { HeapVizElement } from './HeapVizElement';
import { HeapVizVal } from './HeapVizVal';
import { shortTypeName } from '@/helpers/Common';
import { HeapVizReferenceVal } from './HeapVizReferenceVal';
import type { MemoryViewRenderContext } from '../MemoryViewRenderContext'
import {
  variableIdentifier,
  type GraphvizNodeAndPort,
  heapItemIdentifier,
  injectedTitleAttributes,
  SVG_CELL_SUFFIXES,
  svgCellIdentifier
} from '@/identifiers/trace-identifiers'
import type { HoverInfo } from '@/hover/types'
import { type EdgeStyle, referenceEdgeStyle, renderReferenceEdge } from '../ReferenceEdge'

export class HeapVizVar extends HeapVizElement<IVar> {

  name: string;
  value: HeapVizVal;
  heapObjectId?: number;
  /** The Graphviz port of this variable's cell, e.g. `local_0_arr` or `next`. */
  public get port (): string { return this.nodeAndPort.port }
  identifier: string;

  public get varType (): string { return (this.model as IVar).type; }
  public override get bgColor (): string {
    return this.renderContext.hoverBackground(info => this.isNamedBy(info), WHITE, false)
  }

  /** True when `hoverInfo` names this variable itself, not only the object that it references. */
  private isNamedBy (hoverInfo: HoverInfo): boolean {
    switch (hoverInfo.kind) {
      case 'Field':
        return this.heapObjectId === hoverInfo.objId && this.name === hoverInfo.name
      case 'ThisVar':
        return this.name === 'this' && this.stackFrameNr === hoverInfo.methodId &&
          this.value instanceof HeapVizReferenceVal && this.value.reference === hoverInfo.reference
      case 'Static':
        return 'class' in this.model && this.model.class === hoverInfo.class && this.name === hoverInfo.name
      case 'Local':
        return 'class' in this.model &&
          'method' in this.model &&
          typeof this.model.method === 'string' &&
          this.model.class === hoverInfo.class &&
          // The backend names a local's method `visit(...)`, while stack frames and hovers use `visit`.
          this.model.method.split('(')[0] === hoverInfo.method &&
          this.name === hoverInfo.name &&
          (hoverInfo.stackFrameNr === undefined || hoverInfo.stackFrameNr === this.stackFrameNr)
      default:
        return false
    }
  }

  /**
   * The reference arrow belongs to this variable. It is colored only when the object it references is highlighted:
   * hovered when the variable is hovered, highlighted when the variable is highlighted, for any reason. A hovered
   * variable whose object the hover settings leave uncolored therefore keeps a normal arrow.
   */
  private get edgeStyle (): EdgeStyle {
    const reference = (this.value as HeapVizReferenceVal).reference
    const targetHighlighted = this.renderContext.isHighlighted(info => info.kind === 'HeapObject' && info.objId === reference)
    const hovered = targetHighlighted && this.renderContext.isHovered(info => this.isNamedBy(info))
    const highlighted = targetHighlighted && this.renderContext.isHighlighted(info => this.isNamedBy(info))
    return referenceEdgeStyle(hovered, highlighted, this.model.changed)
  }

  /**
   * @param stackFrameNr the Memory View's frame number for a local variable or `this` (main is 0),
   *   so that a hover identifies one frame of a recursive method. Fields and statics leave it unset.
   * @param nodeAndPort where the variable's cell sits in the DOT graph, from the matching `…NodeAndPort`
   *   function; the identifier is derived from it, so the two always match
   */
  constructor (
    model: IVar,
    readonly nodeAndPort: GraphvizNodeAndPort,
    renderContext: MemoryViewRenderContext,
    readonly stackFrameNr?: number
  ) {
    super(model, renderContext);
    this.name = model.name;
    this.changed = model.changed;
    this.heapObjectId = model.heapObjectId;
    this.identifier = variableIdentifier(nodeAndPort)
    this.value = HeapVizVal.fromVal(model.value, this.identifier, model.type, renderContext, model.changed);

  }

  /** Renders the reference edge of this variable; `dotEdgeConstraintAttribute` is passed on to `renderReferenceEdge`. */
  public edges (dotEdgeConstraintAttribute = true): string {

    if (!(this.value instanceof HeapVizReferenceVal))
      throw new Error('Not supported for ' + this.value.kind);

    return renderReferenceEdge(this.nodeAndPort, this.identifier, heapItemIdentifier({ id: this.value.reference }), this.edgeStyle, dotEdgeConstraintAttribute)

  }

  public render (): string {

    const typeAndNameTitle = injectedTitleAttributes({ id: svgCellIdentifier(this.identifier, SVG_CELL_SUFFIXES.typeAndName) })
    const pseudoTitle = injectedTitleAttributes({ id: svgCellIdentifier(this.identifier, SVG_CELL_SUFFIXES.pseudo) })
    const valueTitle = injectedTitleAttributes({ id: svgCellIdentifier(this.identifier, SVG_CELL_SUFFIXES.value) })
    const bytesTitle = injectedTitleAttributes({ id: svgCellIdentifier(this.identifier, SVG_CELL_SUFFIXES.bytes) })

    const memoryDetails = this.renderContext.showMemory
      ? `<td width="${MIN_WIDTH}" align="right" title="${bytesTitle}" bgcolor="${this.bgColor}" ><b>${this.renderDetails()}</b></td>`
      : ''
    const variableColumnSpan = this.renderContext.showMemory ? ' colspan="2"' : ' colspan="3"'
    // An expanded reference renders no value. Graphviz drops the whole label for an empty tag such as `<b></b>`.
    const value = this.value.render()
    const boldValue = value ? `<b>${value}</b>` : ''

    return `<tr>
           ${memoryDetails}
           <td${variableColumnSpan} width="${MIN_WIDTH}" align="right" title="${typeAndNameTitle}" bgcolor="${this.bgColor}">
             <font color="${TYPE_FONT_COLOR}">
               <b>&nbsp;${shortTypeName(this.varType.replace('-','UNKNOWN'))}</b>
             </font>
             <font color="${this.textColor}"><${this.textTag}>${this.name}</${this.textTag}></font>
           </td>

           <td align="right" cellpadding="0" cellspacing="0" title="${pseudoTitle}" port="${this.port}" sides="LTB" bgcolor="${this.bgColor}" width="${REFERENCE_DOT_CELL_WIDTH}"></td>

           <td align="left" cellpadding="0" cellspacing="0" title="${valueTitle}" sides="RTB" bgcolor="${this.bgColor}" width="${REFERENCE_DOT_CELL_WIDTH}">
             ${boldValue}
           </td>

         </tr>`;
  }

  public getTotalBytes (): number {
    return this.value.getTotalBytes();
  }

}
