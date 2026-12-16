import {
  DeskTestLine
} from '@/components/TheDeskTest/types'
import {
  HeapArray, HeapArrayElementVar, HeapById, HeapItem, HeapObject, HeapString, InputBufferInfo, LoadedClass,
  LocalVar, PrimitiveVal, ProcessedTraceState, ReferenceVal, StackFrame,
  StaticVar, MarbleDiagramDataCollection, TraceState, Val, Var
} from '@/dto/TraceState'
import { ConsoleLine } from '@Shared/Protocol'
import _ from 'lodash'
import sanitizer from '@/helpers/sanitizer'
import { sourceClassName } from '@/helpers/Common'
import { OverlayVar } from '@/components/TheFlowChart/types'
import { calculateDeskTestLine } from '@/components/TheDeskTest/line'
import { TraceData } from './TraceData'
import { processHeap } from './processedTraceState'
import { PetAnnotation } from '@/dto/DebuggerProtocol'
import { heapArrayElementIdentifier, stackLocalIdentifier } from '@/identifiers/trace-identifiers'

/**
 * Sets `entryStateIndex` on every frame of `current`, the trace state with index `stateIndex`.
 * A frame's index in the stack is its depth, counted from `main` (0).
 * A frame continues the frame at the same depth of `previous` when both run the same class and method and every
 * frame below it continued as well; it then keeps that frame's value. Otherwise it is a new call and gets `stateIndex`.
 * Example: main calls foo in state 1, foo returns in state 3, and main calls foo again in state 4: the two foo
 * frames get 1 and 4. A frame replaced by another call of the same method with no state in between keeps the old value.
 */
function assignEntryStateIndices (previous: TraceState | undefined, current: TraceState, stateIndex: number): void {
  const stack = current.stack
  const previousStack = previous?.stack ?? []
  let continued = true
  for (let depth = 0; depth < stack.length; depth++) {
    const frame = stack[depth]
    const before = previousStack[depth]
    continued = continued && before !== undefined && before.class === frame.class && before.method === frame.method
    frame.entryStateIndex = continued ? before.entryStateIndex : stateIndex
  }
}

export class Trace {
  public readonly trace: TraceState[]
  public readonly processedTrace: ProcessedTraceState[]
  private readonly deskTestLines: DeskTestLine[]
  private readonly initialConsoleLines: ConsoleLine[]
  // Index of the first state of every batch passed to addTraceStates, in order.
  private readonly batchStartIndices: number[]

  constructor () {
    this.trace = []
    this.processedTrace = []
    this.deskTestLines = []
    this.initialConsoleLines = []
    this.batchStartIndices = []
  }

  public getTraceData (stateIndex: number, previousStateIndex: number | undefined): TraceData | undefined {
    if (stateIndex < 0 || stateIndex >= this.traceLength) {
      return undefined
    }
    const state = this.trace[stateIndex]
    // Every view colors what changed since the state shown before. One action, such as Step over across a method
    // call, can cross many states, so the flags stored on `state` (which compare it with the state directly before it)
    // would only show the last statement's change. Without a state shown before, as right after Start or after Step
    // back to the beginning, the first state's own processed state marks everything as new.
    const processedTraceState = previousStateIndex === undefined
      ? this.firstStateChanges()
      : this.delta(previousStateIndex, stateIndex)
    const stack = processedTraceState.stackAfterExecution
    const loadedClasses = processedTraceState.loadedClassesAfterExecution
    return {
      consoleLines: this.getConsoleLines(stateIndex),
      inputBufferInfo: this.getInputBufferInfo(stateIndex),
      stateIndex,
      deskTestLines: this.getDeskTestLines(stateIndex),
      flowChartOverlayLocals: this.getFlowChartOverlayLocals(stack, state.heap),
      flowChartOverlayStatics: this.getFlowChartOverlayStatics(loadedClasses, state.heap),
      processedTraceState,
      stackFrames: this.getStackFrames(stateIndex),
      streamVisualizationData: this.getStreamVisualizationData(stateIndex)
    }
  }

  private getConsoleLines (stateIndex: number): ConsoleLine[] {
    const traceConsoleLines = this.trace
      .slice(0, stateIndex + 1)
      .map((state: TraceState) => {
        return { input: state.input, output: state.output, error: state.error }
      })
    return [
      ...this.initialConsoleLines,
      ...traceConsoleLines
    ]
  }

  public setPetDiagnostics (pets: PetAnnotation[]): void {
    this.initialConsoleLines.length = 0
    if (pets.length === 0) {
      return
    }
    this.initialConsoleLines.push({
      input: '',
      output: formatPetDiagnostics(pets),
      error: ''
    })
  }

  public addTraceStates (
    newStates: TraceState[]
  ): void {
    if (newStates.length > 0) {
      this.batchStartIndices.push(this.trace.length)
    }
    newStates.forEach((state: TraceState) => {
      sanitizer.sanitizeTraceState(state)
      assignEntryStateIndices(this.trace.at(-1), state, this.trace.length)
      this.trace.push(state)
    })
    let currentDeskTestLine = this.deskTestLines.at(-1)
    const lastAlreadyProcessedIdx = this.processedTrace.at(-1)?.stateIndex ?? -1
    let currentIdx = lastAlreadyProcessedIdx + 1
    let current: TraceState | undefined = this.trace[currentIdx]
    while (current && currentIdx + 1 < this.trace.length) {
      const nextIdx = currentIdx + 1
      const next = this.trace[nextIdx]

      const newProcessedTraceState = Trace.calculateProcessedTraceState(current, next, currentIdx)
      this.processedTrace.push(newProcessedTraceState)

      currentDeskTestLine = calculateDeskTestLine(currentDeskTestLine, newProcessedTraceState)
      this.deskTestLines.push(currentDeskTestLine)
      current = next
      currentIdx = nextIdx
    }

  }

  private getDeskTestLines (stateIndex: number): DeskTestLine[] {
    return this.deskTestLines.filter(line => line.stateIndex < stateIndex)
  }

  private getInputBufferInfo (stateIndex: number): InputBufferInfo {
    return this.trace[stateIndex].inputBufferInfo
  }

  private getStreamVisualizationData (stateIndex: number): MarbleDiagramDataCollection {
    return this.trace[stateIndex].streamVisualizationData
  }

  /**
   * Returns the index of the first state of every batch that addTraceStates received, in order.
   * A batch is one debugger response, usually one step. Views that build their own data step by step,
   * such as the Sequence Diagram View, use these indices to replay the stored states batch by batch.
   * Example: batches of 1, 2 and 3 states give [0, 1, 3].
   */
  getBatchStartIndices (): readonly number[] {
    return this.batchStartIndices
  }

  getStackFrames (stateIndex: number) {
    return this.trace[stateIndex].stack
  }

  getHeap (stateIndex: number) {
    return this.trace[stateIndex].heap
  }

  isInLiveMode (stateIdx: number): boolean {
    return stateIdx + 1 === this.trace.length
  }

  isInReplayMode (stateIdx: number): boolean {
    return stateIdx + 1 < this.trace.length
  }

  getTraceState (stateIndex: number): TraceState | undefined {
    return this.trace.at(stateIndex)
  }

  private delta (fromIndex: number, toIndex: number): ProcessedTraceState {
    return Trace.calculateProcessedTraceState(this.trace[fromIndex], _.cloneDeep(this.trace[toIndex]), fromIndex)
  }

  /**
   * The processed state of the first trace state, shown when no state was shown before: right after Start, or after
   * Step back to the beginning. Nothing was shown before it, so everything in it counts as new: every local variable
   * and static field is marked as changed and every heap item as new, and the views draw them in red.
   * It is built from a copy, so the stored first state keeps its flags and looks the same however it is reached.
   * Object fields and array elements are not marked: a new object is already drawn as new as a whole.
   */
  private firstStateChanges (): ProcessedTraceState {
    const first = _.cloneDeep(this.trace[0])
    const result = Trace.calculateProcessedTraceState(first, first, 0)
    result.stackAfterExecution.flatMap(frame => frame.localVariables).forEach(localVar => {
      localVar.changed = true
    })
    result.loadedClassesAfterExecution.flatMap(clazz => clazz.staticFields).forEach(staticVar => {
      staticVar.changed = true
    })
    result.heapAfterExecution.forEach(item => {
      item.isNew = true
    })
    return result
  }

  get traceLength (): number {
    return this.trace.length
  }

  /**
   * The local variables of the top stack frame for the Flowchart View, with their display text and changed flag.
   * `heap` is the shown state's heap; it only provides the display text of referenced strings, arrays, and objects.
   */
  private getFlowChartOverlayLocals (stack: StackFrame[], heap: HeapItem[]): OverlayVar[] {
    let localVariables
    if (stack.length === 1) {
      localVariables = stack[0].localVariables.filter(v => !(v.type === 'java.lang.String[]' && v.name.startsWith('a'))) // filter args
    } else {
      localVariables = stack.at(-1)!.localVariables
    }
    return localVariables.map(v => {
      const val = v.value
      switch (val.kind) {
        case 'NullVal': return { name: v.name, displayValue: 'null', changed: v.changed }
        case 'PrimitiveVal':
          return {
            name: v.name,
            displayValue: v.type === 'char' ? `'${val.vizValue}'` : val.vizValue,
            changed: v.changed
          }
        case 'ReferenceVal': {
          const item = heap.find(item => item.id === val.reference)
          if (!item) {
            console.warn('heap item not found')
            return { name: v.name, displayValue: '', changed: v.changed }
          }
          switch (item.kind) {
            case 'HeapArray': return { name: v.name, displayValue: sourceClassName(item.type), changed: v.changed }
            case 'HeapObject': return { name: v.name, displayValue: sourceClassName(item.type), changed: v.changed }
            case 'HeapString': return { name: v.name, displayValue: `"${item.vizString}"`, changed: v.changed }
          }
        }
      }
      throw new Error('unknown variable kind')
    })
  }

  /**
   * The static fields of the main class for the Flowchart View, with their display text and changed flag.
   * `heap` is the shown state's heap; it only provides the display text of referenced strings, arrays, and objects.
   */
  private getFlowChartOverlayStatics (loadedClasses: LoadedClass[], heap: HeapItem[]): OverlayVar[] {
    let mainClass = loadedClasses[0]
    if (loadedClasses.length > 1) {
      const mainClassName = this.trace.at(0)!.stack[0].class
      mainClass = loadedClasses.find(c => c.class === mainClassName)!
    }
    const staticFields = mainClass.staticFields

    return staticFields.map(v => {
      const val = v.value
      switch (val.kind) {
        case 'NullVal': return { name: v.name, displayValue: 'null', changed: v.changed }
        case 'PrimitiveVal':
          return {
            name: v.name,
            displayValue: v.type === 'char' ? `'${val.vizValue}'` : val.vizValue,
            changed: v.changed
          }
        case 'ReferenceVal': {
          const item = heap.find(item => item.id === val.reference)
          if (!item) {
            console.warn('heap item not found')
            return { name: v.name, displayValue: '', changed: v.changed }
          }
          switch (item.kind) {
            case 'HeapArray': return { name: v.name, displayValue: sourceClassName(item.type), changed: v.changed }
            case 'HeapObject': return { name: v.name, displayValue: sourceClassName(item.type), changed: v.changed }
            case 'HeapString': return { name: v.name, displayValue: `"${item.vizString}"`, changed: v.changed }
          }
        }
      }
      throw new Error('unknown field kind')
    })
  }

  private static calculateProcessedTraceState (
    current: TraceState,
    next: TraceState,
    index: number): ProcessedTraceState {
    const result: ProcessedTraceState = {
      kind: 'ProcessedTraceState',
      localUri: current.sourceFileUri,
      stateIndex: index,
      line: current.line,
      heapBeforeExecution: processHeap(current.heap, current.loadedClasses),
      stackBeforeExecution: current.stack,
      loadedClassesBeforeExecution: current.loadedClasses,
      heapAfterExecution: processHeap(next.heap, next.loadedClasses),
      stackAfterExecution: next.stack,
      loadedClassesAfterExecution: next.loadedClasses
    }

    if (!next) {
      return result
    }

    // local variables, identified by their frame's depth (main is 0)
    const currentLocalVarLookup = new Map<string, LocalVar>()
    current.stack.forEach(function(stackFrame: StackFrame, stackFrameNumber: number) {
      for (const localVar of stackFrame.localVariables) {
        currentLocalVarLookup.set(stackLocalIdentifier(stackFrameNumber, localVar), localVar)
      }
    })

    const nextLocalVarLookup = new Map<string, LocalVar>()
    next.stack.forEach(function(stackFrame: StackFrame, stackFrameNumber: number) {
      for (const localVar of stackFrame.localVariables) {
        nextLocalVarLookup.set(stackLocalIdentifier(stackFrameNumber, localVar), localVar)
      }
    })

    for (const nextLocalVar of nextLocalVarLookup.values()) {
      nextLocalVar.changed = false
    }
    for (const [key, nextLocalVar] of nextLocalVarLookup.entries()) {
      const currLocalVar = currentLocalVarLookup.get(key)
      if (currLocalVar) {
        nextLocalVar.changed = hasChanged(currLocalVar.value, result.heapBeforeExecution, nextLocalVar.value, result.heapAfterExecution)
      } else {
        nextLocalVar.changed = true
      }
    }

    const stackSizeIncreased = next.stack.length > current.stack.length

    // stack size increased -> top most stack frame will be a fresh method call -> local vars are the parameters -> all of them should be 'changed'
    if (stackSizeIncreased) {
      next.stack.at(-1)!.localVariables.forEach((localVar: LocalVar) => {
        localVar.changed = true
      })
    }

    // statics
    const currentStaticVars: StaticVar[] = current.loadedClasses
      .flatMap((clazz: LoadedClass) => clazz.staticFields)

    // loadedClassesAfterExecution will not be null at this point
    const nextStaticVars: StaticVar[] = next.loadedClasses
      .flatMap((clazz: LoadedClass) => clazz.staticFields)

    nextStaticVars.forEach((staticVar: StaticVar) => {
      staticVar.changed = false
    })
    _.differenceWith(nextStaticVars,
      currentStaticVars,
      (nextVar: StaticVar, currVar: StaticVar) => nextVar.class === currVar.class && nextVar.name === currVar.name &&
            !hasChanged(currVar.value, result.heapBeforeExecution, nextVar.value, result.heapAfterExecution))
      .forEach((changedStaticVar: StaticVar) => {
        changedStaticVar.changed = true
      })

    // heap objects
    const currObjFields: Var[] = current.heap
      .filter((heapItem): heapItem is HeapObject => heapItem.kind === 'HeapObject')
      .flatMap((heapObj: HeapObject) => heapObj.fields)

    // heapAfterExecution will not be null at this point
    const nextObjFields: Var[] = next.heap
      .filter((heapItem): heapItem is HeapObject => heapItem.kind === 'HeapObject')
      .flatMap((heapObj: HeapObject) => heapObj.fields)

    nextObjFields.forEach((field: Var) => {
      field.changed = false
    })

    _.differenceWith(nextObjFields,
      currObjFields,
      (next: Var, curr: Var) => next.heapObjectId === curr.heapObjectId && next.name === curr.name && _.isEqual(next.value, curr.value))
      .forEach((changedObjField: Var) => {
        changedObjField.changed = true
      })

    const currStringCharArr: Var[] = current.heap
      .filter((heapItem): heapItem is HeapString => heapItem.kind === 'HeapString')
      .flatMap((heapStr: HeapString) => heapStr.charArr)

    const nextStringCharArr: Var[] = next.heap
      .filter((heapItem): heapItem is HeapString => heapItem.kind === 'HeapString')
      .flatMap((heapStr: HeapString) => heapStr.charArr)

    nextStringCharArr.forEach((charArr: Var) => {
      charArr.changed = false
    })

    _.differenceWith(nextStringCharArr,
      currStringCharArr,
      (next: Var, curr: Var) => next.name === curr.name && _.isEqual(next.value, curr.value))
      .forEach((changedCharArr: Var) => {
        changedCharArr.changed = true
      })

    // heap array
    const currArrayElements =
        current.heap
          .filter((heapItem): heapItem is HeapArray => heapItem.kind === 'HeapArray')
          .flatMap((ha: HeapArray) => ha.elements)
    const currArrayElementsLookup = new Map<string, HeapArrayElementVar>()
    currArrayElements.forEach((elem: HeapArrayElementVar) => {
      currArrayElementsLookup.set(heapArrayElementIdentifier(elem), elem)
    })

    const nextArrayElements =
        next.heap
          .filter((heapItem): heapItem is HeapArray => heapItem.kind === 'HeapArray')
          .flatMap((ha: HeapArray) => ha.elements)

    nextArrayElements.forEach((elem: HeapArrayElementVar) => {
      elem.changed = false
    })

    nextArrayElements.forEach((elem: HeapArrayElementVar) => {
      const currElem = currArrayElementsLookup.get(heapArrayElementIdentifier(elem))
      if (currElem) {
        elem.changed = !_.isEqual(elem.value, currElem.value)
      } else {
        elem.changed = true
      }
    })

    // heap items that did not exist before; set on the processed copies, which do not share this flag with `next.heap`
    result.heapAfterExecution.forEach(item => {
      item.isNew = !result.heapBeforeExecution.has(item.id)
    })

    return result
  }
}

function formatPetDiagnostics (pets: PetAnnotation[]): string {
  const plural = pets.length === 1 ? '' : 's'
  const lines = [`[PET] ${pets.length} PET comment${plural} found.`]

  pets.forEach((pet, index) => {
    const payload = pet.payload ? `, payload="${pet.payload}"` : ''
    lines.push(
      `[PET] ${index + 1}. ${pet.uri}:${pet.lineNr} -> action="${pet.action}", view="${pet.view ?? ''}", target="${pet.target ?? ''}"${payload}`
    )
  })

  return `${lines.join('\n')}\n`
}

function hasChanged (current: Val, currentHeap: HeapById, next: Val, nextHeap: HeapById): boolean {
  if (current.kind !== next.kind) {
    return true
  }
  switch (current.kind) {
    case 'NullVal':
      return false
    case 'PrimitiveVal':
      return current.primitiveValue !== (next as PrimitiveVal).primitiveValue
    case 'ReferenceVal': {
      const currentObject = currentHeap.get(current.reference)
      const nextObject = nextHeap.get((next as ReferenceVal).reference)
      if (!currentObject && !nextObject) {
        return false
      } else if (!currentObject || !nextObject) {
        return true
      } else if (currentObject.kind !== nextObject.kind) {
        return true
      }
      switch (currentObject.kind) {
        case 'HeapObject':
          return currentObject.id !== nextObject.id
        case 'HeapString':
          return currentObject.string !== (nextObject as HeapString).string
        case 'HeapArray':
          return currentObject.id !== nextObject.id // TODO: check if we want to mark element changes as array changes
      }
    }
  }
}
