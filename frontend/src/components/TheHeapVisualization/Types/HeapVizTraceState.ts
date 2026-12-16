import { ProcessedHeap, ProcessedHeapItem, ProcessedTraceState } from '@/dto/TraceState';
import { IHeapVizHeapItem } from './HeapVizHeapItem';
import { HeapVizHeapObject } from './HeapVizHeapObject';
import { HeapVizLoadedClass } from './HeapVizLoadedClass';
import { HeapVizStackFrame } from './HeapVizStackFrame';
import { HeapVizHeapString } from './HeapVizHeapString';
import { HeapVizHeapArray } from './HeapVizHeapArray';
import { NewLine } from '../constants';
import { HeapVizReferenceVal } from './HeapVizReferenceVal';
import { MemoryViewRenderContext } from '../MemoryViewRenderContext'

export class HeapVizTraceState {
  private getHeapTotalBytes (): number {
    // Compact Strings already count the bytes of their backing arrays.
    const aggregatedBackingArrays = new Set<number>()
    for (const item of this.heapAfterExecution.values()) {
      if (item instanceof HeapVizHeapString && !item.fieldIsVisible && item.backingArrayId !== undefined)
        aggregatedBackingArrays.add(item.backingArrayId)
    }

    let total = 0
    for (const item of this.heapAfterExecution.values()) {
      if (item instanceof HeapVizHeapArray && aggregatedBackingArrays.has(item.id))
        continue
      total += item.getTotalBytes()
    }
    return total
  }

  public getTotalBytes (): number {
    return this.loadedClassesAfterExecution.reduce((sum, loadedClass) => sum + loadedClass.getTotalBytes(), 0)
      + this.getHeapTotalBytes()
      + this.stackAfterExecution.reduce((sum, stackFrame) => sum + stackFrame.getTotalBytes(), 0)
  }

  public renderDetailsStatics (): string {
    return `<i>${this.loadedClassesAfterExecution.reduce((sum, loadedClass) => sum + loadedClass.getTotalBytes(), 0)} bytes</i>`
  }

  public renderDetailsHeap (): string {
    return `<i>${this.getHeapTotalBytes()} bytes</i>`
  }

  public renderDetailsStack (): string {
    return `<i>${this.stackAfterExecution.reduce((sum, stackFrame) => sum + stackFrame.getTotalBytes(), 0)} bytes</i>`
  }

  line: number; // currently active line
  stack: HeapVizStackFrame[]; // function stack; it depends on the StepRequest depth and class filters (defined in Main.kt) which methods appear here
  readonly heap: ReadonlyMap<number, IHeapVizHeapItem>;
  loadedClasses: HeapVizLoadedClass[]; // classes together with their static fields
  readonly heapAfterExecution: ReadonlyMap<number, IHeapVizHeapItem>;
  stackAfterExecution: HeapVizStackFrame[];
  loadedClassesAfterExecution: HeapVizLoadedClass[];

  constructor (model: ProcessedTraceState, private readonly renderContext: MemoryViewRenderContext = new MemoryViewRenderContext()) {
    this.line = model.line;
    const stackGrew = model.stackAfterExecution.length > model.stackBeforeExecution.length;
    this.line = model.line;
    // A frame's number is its index in the stack: main is 0, so local variable "port" and "identifier" names stay the same.
    this.stack = model.stackBeforeExecution.map((a, b) => new HeapVizStackFrame(a, b, renderContext));
    this.loadedClasses = model.loadedClassesBeforeExecution.map(e => new HeapVizLoadedClass(e, renderContext));
    this.heap = this.wrapHeap(model.heapBeforeExecution);
    this.loadedClassesAfterExecution = model.loadedClassesAfterExecution.map(e => new HeapVizLoadedClass(e, renderContext));
    this.heapAfterExecution = this.wrapHeap(model.heapAfterExecution);
    this.stackAfterExecution = model.stackAfterExecution.map((frame, stackFrameNumber) =>
      new HeapVizStackFrame(
        frame,
        stackFrameNumber,
        renderContext,
        stackGrew && stackFrameNumber === model.stackAfterExecution.length - 1
      ));
  }

  /** Gives each snapshot its own render wrappers while retaining the trace's IDs and draw order. */
  private wrapHeap (heap: ProcessedHeap): ReadonlyMap<number, IHeapVizHeapItem> {
    const items = new Map<number, IHeapVizHeapItem>()
    for (const [id, item] of heap)
      items.set(id, this.fromHeapItem(item))
    return items
  }

  public fromHeapItem (hi: ProcessedHeapItem): IHeapVizHeapItem {

    switch (hi.kind) {
      case 'HeapArray':
        return new HeapVizHeapArray(hi, this.renderContext);
      case 'HeapObject':
        return new HeapVizHeapObject(hi, this.renderContext);
      case 'HeapString': {
        return new HeapVizHeapString(hi, this.renderContext);
      }
    }
  }

  public edges ():string {

    let dotString = ''
    dotString += this.getStackEdges()
    dotString += this.getStaticsEdges()
    dotString += this.getFieldEdges()
    return dotString
  }

  private getFieldEdges (): string {

    const edges: string[] = []
    for (const item of this.heapAfterExecution.values()) {
      if (item.isVisible && (item instanceof HeapVizHeapArray || item instanceof HeapVizHeapObject || item instanceof HeapVizHeapString))
        edges.push(item.edges())
    }
    return edges.join(NewLine)

  }

  private getStackEdges () {
    let dotString = ''

    for (const frame of this.stackAfterExecution) {
      frame.localVariables.filter(e => e.isVisible && e.value instanceof HeapVizReferenceVal && e.isExpanded).forEach(e => dotString += e.edges())

      if (frame.this != undefined && frame.this.isExpanded)
        dotString += frame.this.edges()
    }
    return dotString
  }
  private getStaticsEdges () {

    let dotString = ''
    for (const lClass of this.loadedClassesAfterExecution.filter(e => e.isVisible && e.showFieldDetails)) {
      // The Statics rows lie above the Stack header, to which the Heap box is aligned. If these edges took part
      // in the layout, Graphviz would place the objects they reference above the Heap box's anchor and stretch the
      // box up past the Stack header.
      lClass.staticFields.filter(e => e.isVisible && e.value instanceof HeapVizReferenceVal && e.isExpanded).forEach(e => dotString += e.edges(false))
    }
    return dotString;
  }
}
