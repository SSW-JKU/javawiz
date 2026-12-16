import { ReferenceVal } from '@/dto/TraceState';
import { HeapVizElement } from './HeapVizElement';
import type { MemoryViewRenderContext } from '../MemoryViewRenderContext'
import { REFERENCE_BYTES } from '../MemorySize'

export class HeapVizReferenceVal extends HeapVizElement<ReferenceVal> {

  private identifierValue: string;

  public get identifier (): string {
    return  this.identifierValue
  }

  public readonly reference: number;

  constructor (model: ReferenceVal, identifier:string, renderContext: MemoryViewRenderContext) {
    super(model, renderContext);
    this.identifierValue = identifier;
    this.reference = model.reference;
  }

  /**
   * Renders the content of the value cell. An expanded reference shows only its arrow, so the cell stays empty;
   * the row gives the cell its width. A collapsed reference shows ➕, which expands it on click.
   */
  public render (): string {
    if (this.isExpanded) {
      return '';
    }

    // The emoji is always drawn black; the white font color has no visible effect.
    return '<font color="white">➕</font>';
  }

  public getTotalBytes (): number {
    return REFERENCE_BYTES;
  }

}
