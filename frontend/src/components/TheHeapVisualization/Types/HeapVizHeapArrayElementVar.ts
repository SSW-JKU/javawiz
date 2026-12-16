import { HeapArrayElementVar } from '@/dto/TraceState';
import { NULL_VAL, WHITE } from '../constants';
import { HeapVizElement } from './HeapVizElement';
import { HeapVizVal } from './HeapVizVal';
import { HeapVizReferenceVal } from './HeapVizReferenceVal';
import type { MemoryViewRenderContext } from '../MemoryViewRenderContext'
import { variableIdentifier, type GraphvizNodeAndPort, heapArrayElementNodeAndPort, heapItemIdentifier } from '@/identifiers/trace-identifiers'
import type { HoverInfo } from '@/hover/types'
import { type EdgeStyle, referenceEdgeStyle, renderReferenceEdge } from '../ReferenceEdge'

export class HeapVizHeapArrayElementVar extends HeapVizElement<HeapArrayElementVar> {
  public override get bgColor (): string {
    return this.cellBackground(WHITE)
  }

  /** Gives every cell of this element the same hover color while preserving its default fill. */
  public cellBackground (normal: string): string {
    return this.renderContext.hoverBackground(info => this.isNamedBy(info), normal, false)
  }

  /** True when `info` names this array element. */
  private isNamedBy (info: HoverInfo): boolean {
    return info.kind === 'ArrayCell' && info.objId === this.arrayId && info.index === this.index
  }

  arrayId: any;
  index: number;
  private identifierValue: string
  public get identifier (): string {
    return this.identifierValue
  }

  /** Where this element's cell sits in the DOT graph, e.g. `{ node: 'obj_1', port: '3' }`. */
  readonly nodeAndPort: GraphvizNodeAndPort

  /** The Graphviz port of this element's cell, e.g. `3`. Its reference edge starts at this port. */
  public get port (): string { return this.nodeAndPort.port }

  readonly value: HeapVizVal;

  constructor (model: HeapArrayElementVar, arrayId: number, renderContext: MemoryViewRenderContext) {
    super(model, renderContext);

    this.arrayId = arrayId;
    this.index = model.index;
    this.changed = model.changed;
    this.nodeAndPort = heapArrayElementNodeAndPort({ arrayId, index: model.index });
    this.identifierValue = variableIdentifier(this.nodeAndPort);

    this.value = HeapVizVal.fromVal(model.value, this.identifier, model.type, renderContext, model.changed);

  }

  public render (): string {
    return this.value?.render() ?? NULL_VAL;
  }

  public edges (): string {

    if (!(this.value instanceof HeapVizReferenceVal))
      throw new Error('Not supported for ' + this.value.kind);

    return renderReferenceEdge(this.nodeAndPort, this.identifier, heapItemIdentifier({ id: this.value.reference }), this.edgeStyle)

  }

  /**
   * The reference arrow belongs to this cell. It is colored only when the object it references is highlighted:
   * hovered when the cell is hovered, highlighted when the cell is highlighted, for any reason. A hovered cell whose
   * object the hover settings leave uncolored therefore keeps a normal arrow.
   */
  private get edgeStyle (): EdgeStyle {
    const reference = (this.value as HeapVizReferenceVal).reference
    const targetHighlighted = this.renderContext.isHighlighted(info => info.kind === 'HeapObject' && info.objId === reference)
    const hovered = targetHighlighted && this.renderContext.isHovered(info => this.isNamedBy(info))
    const highlighted = targetHighlighted && this.renderContext.isHighlighted(info => this.isNamedBy(info))
    return referenceEdgeStyle(hovered, highlighted, this.model.changed)
  }

  public getTotalBytes (): number {
    return this.value.getTotalBytes();
  }

}
