import { DebuggerProtocol } from '@/dto/DebuggerProtocol'
import { StackFrame, TraceState } from '@/dto/TraceState'
import { Trace } from '@/debugger/Trace'
import * as d3 from 'd3'
import { COMPILING, CONNECTED, DONE, DebuggerState, INITIAL, INPUT_EXPECTED, RUNNING, WAITING, CONNECTING } from './DebuggerState'
import { ExtensionCommunication } from '@/helpers/ExtensionCommunication'
import { TraceData } from './TraceData'
import { useGeneralStore } from '@/store/GeneralStore'
import { useHeapVizMetaStore } from '@/store/HeapVizMetaStore'
import { NotificationType } from '@/components/TheNotifications/types'
import { NotificationGroups } from '@/components/TheNotifications/Notifications'
import { usePetStore } from '@/store/PetStore'
import { reactive } from 'vue'

export class Debugger {
  private websocket: WebSocket | null
  private port: number
  private trace: Trace
  private undoStack: number[]
  private stateIndex: number
  private state: DebuggerState
  /**
   * Whether the shown step is the live step at which the program asked for input. Reading input
   * adds no step: "landed on the line that reads" and "the read waits for input" are the same
   * recorded step. After the user leaves it for the history, returning to it shows the first case,
   * without input, until the user steps again and the program asks again. See {@link inputExpected}.
   */
  private inputRequestShown = false
  private compileErrorMessage: string | undefined
  private compiledClasses = reactive<string[]>([])
  // Source files of the compilation in progress; published to compiledSources only when it succeeds.
  private pendingSources: readonly DebuggerProtocol.ClassContent[] = []
  private compiledSources = reactive<DebuggerProtocol.ClassContent[]>([])
  // Resolves the promise of requestDiagnostics() when the backend's answer arrives.
  private pendingDiagnostics: ((data: DebuggerProtocol.DiagnosticsData) => void) | undefined
  private generalStore
  private heapVizMetaStore

  constructor () {
    this.websocket = null
    this.port = 51234
    this.state = INITIAL
    this.trace = new Trace()
    this.undoStack = []
    this.stateIndex = 0
    this.generalStore = useGeneralStore()
    this.heapVizMetaStore = useHeapVizMetaStore()
  }

  public shareInitialState () {
    this.handleDebugStateChange() // send initial debug state to extension
  }

  public setPort (port: number) {
    this.port = port
  }

  /** Returns the reactive class list reported by the most recent successful compilation. */
  public getCompiledClasses (): readonly string[] {
    return this.compiledClasses
  }

  /**
   * Returns the source files of the most recent successful compilation, which
   * the current trace's file names and line numbers refer to. Later editor
   * changes do not affect it. Reactive.
   */
  public getCompiledSources (): readonly DebuggerProtocol.ClassContent[] {
    return this.compiledSources
  }

  public getCompileErrorMessage (): string | undefined {
    return this.compileErrorMessage
  }

  private clearNotifications (group: string) {
    this.generalStore.notifications.clear(group)
  }

  private showNotification (notification: NotificationType) {
    this.generalStore.notifications.show(notification)
  }

  public connect (): Promise<boolean> {
    return new Promise((resolve, reject) => {
      if (this.connected) {
        resolve(true)
        return
      }
      if (this.state === CONNECTING) {
        resolve(false)
        return
      }

      this.resetTrace()
      this.state = CONNECTING

      this.showNotification({ kind: 'Connecting' })
      this.websocket = new WebSocket(`ws://localhost:${this.port}`)

      this.websocket.onopen = (_e: Event) => {
        this.handleOpen()
        resolve(true)
      }
      this.websocket.onmessage = (e: MessageEvent<string>) => this.handleMessage(e)
      this.websocket.onerror = (e: Event) => {
        this.handleError(e)
        reject(e)
      }
      this.websocket.onclose = (e: CloseEvent) => this.handleClose(e)
    })
  }

  private handleOpen (): void {
    this.state = CONNECTED
    this.clearNotifications(NotificationGroups.debug)
    this.showNotification({ kind: 'ConnectionSuccess' })
  }

  private pushStateIndex (idx: number) {
    this.undoStack.push(this.stateIndex)
    this.stateIndex = idx
    this.handleDebugStateChange()
  }

  private popStateIndex () {
    this.stateIndex = this.undoStack.pop() ?? 0
    this.handleDebugStateChange()
  }

  private resetStack () {
    this.undoStack = []
    this.stateIndex = 0
    this.handleDebugStateChange()
  }

  private handleDebugStateChange () {
    if (!this.isLive) {
      this.inputRequestShown = false
    }
    if (this.generalStore.vscExtensionMode) {
      ExtensionCommunication.sendHighlightLine(this.latestTraceState?.line ?? -1, this.latestTraceState?.sourceFileUri ?? '')
      ExtensionCommunication.sendSetConsoleEnabled(this.inputExpected)
      ExtensionCommunication.sendChangeConsoleHistory(this.currentTraceData?.consoleLines ?? [])
    }
  }

  private handleClose (_event: CloseEvent): void {
    this.state = INITIAL
    this.websocket = null
    this.clearNotifications(NotificationGroups.connect)
    this.showNotification({ kind: 'ConnectionClosed' })
  }

  private handleError (_event: Event) {
    this.state = INITIAL
    this.websocket = null
    this.clearNotifications(NotificationGroups.connect)
    this.showNotification({ kind: 'ConnectionFailed', port: this.port })
  }

  private handleMessage (event: MessageEvent<string>): void {
    const response = Object.freeze(JSON.parse(event.data)) as DebuggerProtocol.Response
    switch (response.kind) {
      case 'CompileSuccessResponse': {
        this.resetTrace()
        const data = response.data

        usePetStore().setPets(data.pets)
        this.trace.setPetDiagnostics(data.pets)

        const result = data.firstStepResult
        const states = result.traceStates
        if (result.vmrunning) {
          this.state = RUNNING
        } else {
          this.state = DONE
          if (states.length > 0) {
            this.trace.addTraceStates(states)
          }
        }
        this.showNotification({ kind: 'CompileSuccess' })
        if (data.featureWarnings.length > 0) {
          this.showNotification({ kind: 'FeatureWarning', warnings: data.featureWarnings })
        }
        if (data.skippedFiles.length > 0) {
          this.showNotification({ kind: 'SkippedFiles', files: data.skippedFiles })
        }
        this.generalStore.asts = data.asts
        this.generalStore.javaExecutable = data.javaExecutable
        this.compiledClasses.splice(0, this.compiledClasses.length, ...data.compiledClasses)
        this.compiledSources.splice(0, this.compiledSources.length, ...this.pendingSources)
        if (states && result.vmrunning) {
          this.trace.addTraceStates(states)
          this.handleDebugStateChange()
        }
        break
      }

      case 'CompileFailResponse': {
        this.resetTrace()
        this.compileErrorMessage = response.error
        if (this.generalStore.vscExtensionMode) {
          ExtensionCommunication.sendCompileError(response.error)
        }
        break
      }

      case 'StepResultResponse':
      case 'InputResponse': {
        const stepResult = response.data
        if (!stepResult) {
          break
        }
        const newStates = stepResult.traceStates
        if (!stepResult.vmrunning) {
          this.state = DONE
          if (newStates.length > 0) {
            this.trace.addTraceStates(newStates)
          }
          this.pushStateIndex(this.trace.traceLength - 1)
          break
        }
        if (stepResult.isWaitingForInput) {
          this.state = INPUT_EXPECTED
          this.inputRequestShown = true
          this.showNotification({ kind: 'InputExpected' })
          this.handleDebugStateChange()
        } else {
          this.state = RUNNING
        }
        if (newStates && newStates.length > 0) {
          this.trace.addTraceStates(newStates)
          this.pushStateIndex(this.trace.traceLength - 1)
        }
        break
      }

      case 'DiagnosticsResponse': {
        this.pendingDiagnostics?.(response.data)
        break
      }

      case 'ErrorResponse': {
        this.resetTrace()
        this.showNotification({ kind: 'RuntimeError', reason: response.error })
        break
      }
    }
  }

  /**
   * Asks the backend for the logs of its current run, which the report popup attaches to bug reports.
   * Leaves the debugger state and notifications unchanged. Fails when no backend is connected or
   * when the answer takes longer than 5 seconds.
   */
  public requestDiagnostics (): Promise<DebuggerProtocol.DiagnosticsData> {
    if (!this.connected) {
      return Promise.reject(new Error('The JavaWiz backend is not connected.'))
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingDiagnostics = undefined
        reject(new Error('The JavaWiz backend did not send its logs within 5 seconds.'))
      }, 5000)
      this.pendingDiagnostics = data => {
        clearTimeout(timeout)
        this.pendingDiagnostics = undefined
        resolve(data)
      }
      this.sendToDebugger({ task: 'DIAGNOSTICS' })
    })
  }

  public getUndoStack (): number[] {
    return this.undoStack
  }

  public get connected (): boolean {
    return this.state.connected
  }

  public get talking (): boolean {
    return this.state.talking
  }

  /**
   * Whether the consoles accept input now: the program waits for input, and the user is at the live
   * step where it asked. False while the user looks at the history, and also after returning to
   * that step, until the program asks again (see {@link inputRequestShown}).
   */
  public get inputExpected (): boolean {
    return this.state.inputExpected && this.inputRequestShown
  }

  public get running (): boolean {
    return this.state.running
  }

  public get compiling (): boolean {
    return this.state.compiling
  }

  public get compiled (): boolean {
    return this.state.compiled
  }

  public startCompilation (
    classContents: DebuggerProtocol.ClassContent[],
    excludeFromSteppingPatterns: string[] | undefined,
    heapTraversalStopPatterns: string[] | undefined,
    dataStructurePatterns: string[] | undefined
  ) {
    if (this.compiling) {
      return
    }
    this.state = COMPILING
    this.pendingSources = classContents
    this.sendToDebugger({
      task: 'COMPILE',
      classContents,
      vscExtensionActive: this.generalStore.vscExtensionMode,
      openEditorLocalUri: this.generalStore.openEditorLocalUri,
      excludeFromSteppingPatterns,
      heapTraversalStopPatterns,
      dataStructurePatterns
    })
    this.showNotification({ kind: 'Compiling' })
  }

  public sendInput (inputValue: string) {
    if (this.inputExpected && inputValue !== '') {
      this.sendToDebugger({ task: 'INPUT', text: inputValue })
      this.generalStore.inputValue = ''
      this.state = RUNNING
    }
  }

  public stepBack () {
    if (!this.stepBackEnabled) {
      return
    }
    if (this.stateIndex !== 0) {
      this.popStateIndex()
    }
  }

  public stepInto () {
    if (!this.stepForwardEnabled) {
      return
    }
    this.step({ task: 'STEP_INTO' }, (_stateIdx: number) => false)
  }

  public stepOver () {
    if (!this.stepForwardEnabled) {
      return
    }
    const referenceStackDepth = this.latestTraceState?.stack?.length ?? 0
    this.step(
      {
        task: 'STEP_OVER',
        referenceStackDepth
      },
      (stateIdx: number) => {
        return (this.trace.getTraceState(stateIdx)?.stack.length ?? 0) > referenceStackDepth
      }
    )
  }

  public stepOut () {
    if (!this.stepForwardEnabled) {
      return
    }
    const referenceStackDepth = this.latestTraceState?.stack?.length ?? 0
    this.step(
      {
        task: 'STEP_OUT',
        referenceStackDepth
      },
      (stateIdx: number) => {
        return (this.trace.getTraceState(stateIdx)?.stack.length ?? 0) >= referenceStackDepth
      }
    )
  }

  public jumpToState (index: number) {
    if (index >= 0 && index < this.trace.traceLength) {
      this.pushStateIndex(index)
    }
  }

  public runToLine (line: number) {
    if (!this.stepForwardEnabled) {
      return
    }

    if (line >= 0) {
      this.step(
        {
          task: 'RUN_TO_LINE',
          line,
          className: this.latestTopStackFrame?.class ?? ''
        },
        (stateIdx: number) => (this.trace.getTraceState(stateIdx)?.line ?? -1) !== line
      )
    } else {
      d3.select('.run-to-arrow')
        .classed('jiggle', true)
        .on('animationend', function() {
          d3.select(this).classed('jiggle', false)
        })
    }
  }

  public resetTrace (): void {
    this.resetStack()
    this.trace = new Trace()
    this.state = CONNECTED
    this.compileErrorMessage = undefined

    this.generalStore.inputValue = ''
    this.heapVizMetaStore.reset()
    this.clearNotifications(NotificationGroups.debug)
  }

  get latestTraceState (): TraceState | undefined {
    return this.trace.getTraceState(this.stateIndex)
  }

  get stepBackEnabled (): boolean {
    return this.stateIndex > 0 && !this.talking
  }

  get stepForwardEnabled (): boolean {
    return !this.talking && !this.hasReachedEnd
  }

  get hasReachedEnd (): boolean {
    return !this.running && !this.isInReplayMode(this.stateIndex)
  }

  private isInReplayMode (index: number): boolean {
    if (!this.compiled) {
      return false
    }
    return index + 1 < this.trace.traceLength
  }

  public step (request: DebuggerProtocol.StepRequest, replayStepPredicate: (stateIndex: number) => boolean): void {
    let newStateIndex = this.stateIndex
    if (this.isInReplayMode(newStateIndex)) {
      do {
        newStateIndex++
      } while (this.isInReplayMode(newStateIndex) && replayStepPredicate(newStateIndex))

      if (!replayStepPredicate(newStateIndex)) {
        this.pushStateIndex(newStateIndex)
        return
      }
    }

    if (this.isInLiveMode(newStateIndex) && !this.talking) {
      this.sendToDebugger(request)
      this.state = WAITING
    }
  }

  private isInLiveMode (stateIdx: number): boolean {
    return stateIdx + 1 === this.trace.traceLength
  }

  get latestTopStackFrame (): StackFrame | undefined {
    return this.latestTraceState?.stack?.at(-1)
  }

  get currentTraceData (): TraceData | undefined {
    const previousStateIndex = this.undoStack.at(-1)
    return this.trace.getTraceData(this.stateIndex, previousStateIndex)
  }

  get isLive (): boolean {
    return this.isInLiveMode(this.stateIndex)
  }

  get fullTrace (): Trace {
    return this.trace
  }

  private sendToDebugger (message: DebuggerProtocol.Request) {
    const ws = this.websocket
    if (ws) {
      ws.send(JSON.stringify(message))
    }
  }
}
