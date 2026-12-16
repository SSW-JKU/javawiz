import { InputBufferInfo, ProcessedTraceState, StackFrame, MarbleDiagramDataCollection } from '@/dto/TraceState'
import { ConsoleLine } from '@Shared/Protocol'
import { DeskTestLine } from '@/components/TheDeskTest/types'
import { OverlayVar } from '@/components/TheFlowChart/types'

type TraceData = {
  consoleLines: ConsoleLine[],
  /** What changed since the state shown before; at the first state, everything counts as new. */
  processedTraceState: ProcessedTraceState,
  stateIndex: number,
  inputBufferInfo: InputBufferInfo,
  deskTestLines: DeskTestLine[],
  flowChartOverlayLocals: OverlayVar[],
  flowChartOverlayStatics: OverlayVar[],
  stackFrames: StackFrame[],
  streamVisualizationData: MarbleDiagramDataCollection
}
