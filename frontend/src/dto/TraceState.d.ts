export type VarLocation = 'STATIC' | 'STACK' | 'FIELD' | 'ARR_ELEMENT' | 'STRING_ARR'

export interface PrimitiveVal {
  readonly kind: 'PrimitiveVal'
  title: string | undefined // value displayed in a title tag (visible on hover)
  vizValue: string // value displayed as text, which might differ from original value e.g. when truncating float mantissa
  readonly primitiveValue: string
}

export interface ReferenceVal {
  readonly kind: 'ReferenceVal'
  readonly reference: number
}

export interface NullVal {
  readonly kind: 'NullVal'
}

export type Val = PrimitiveVal | ReferenceVal | NullVal

interface IVar { // interface to include these fields in all members of the union type Var
  readonly kind: 'Var' // the backend does not distinguish static vars and local vars, everything therefore has kind Var
  readonly name: string
  readonly type: string
  readonly value: Val
  changed: boolean
  heapObjectId?: number
}

export interface LocalVar extends IVar {
  class: string
  method: string
}

export interface StaticVar extends IVar {
  class: string
}

export interface LocalCondition {
  readonly id: number
  readonly expression: string
  readonly value: boolean
  readonly evaluated: boolean
}

export interface IndexExpression {
  readonly expression: string,
  readonly isVariable: boolean
}

export interface ArrayAccessTarget {
  readonly kind: 'ArrayAccessTarget'
  readonly id: number
}

export interface VariableTarget {
  readonly kind: 'VariableTarget'
  readonly name: string
}

export type AssignmentTarget = ArrayAccessTarget | VariableTarget

export interface ArrayAccess {
  readonly kind: 'ArrayAccess'
  readonly id: number
  readonly indexExpressions: IndexExpression[]
  readonly assignmentSourceVariableNames: string[]
  readonly assignmentTarget: AssignmentTarget | null,
  readonly isWrittenTo: boolean
}

export type ArrayAccessValue = {
  readonly indexValues: number[]
  readonly evaluated: boolean
  readonly arrayObjectId: number
  readonly arrayAccess: ArrayAccess
}

export interface Condition extends LocalCondition {
  readonly class: string
  readonly method: string
}

export interface HeapArrayElementVar {
  readonly kind: 'HeapArrayElementVar'
  readonly arrayId: number
  readonly type: string
  readonly value: Val
  readonly index: number
  changed: boolean
}

export type Var = LocalVar | StaticVar

interface IHeapItem {
  readonly id: number
  readonly type: string
  readonly faked: boolean
}

export interface HeapArray extends IHeapItem {
  readonly kind: 'HeapArray'
  readonly elements: HeapArrayElementVar[]
}

export interface HeapString extends IHeapItem {
  readonly kind: 'HeapString'
  string: string
  vizString: string
  readonly charArr: Var
}

export interface HeapObject extends IHeapItem {
  readonly kind: 'HeapObject'
  readonly fields: Var[]
}

export type HeapItem = HeapArray | HeapString | HeapObject

interface IProcessedHeapItem {
  readonly loadedClass: LoadedClass | undefined
  /** Set by the frontend: true if no heap item with this id existed in the state shown before. */
  isNew?: boolean
}

export type ProcessedHeapArray = HeapArray & IProcessedHeapItem
export type ProcessedHeapString = HeapString & IProcessedHeapItem
export type ProcessedHeapObject = HeapObject & IProcessedHeapItem
export type ProcessedHeapItem = ProcessedHeapArray | ProcessedHeapString | ProcessedHeapObject
/**
 * The heap of a processed trace state, keyed by heap item id.
 * Iteration order is the order of the backend's heap list (a Map keeps insertion order).
 */
export type ProcessedHeap = ReadonlyMap<number, ProcessedHeapItem>
/** Heap items keyed by id; a `ProcessedHeap` is one, and `heapById` builds one from a backend heap list. */
export type HeapById = ReadonlyMap<number, HeapItem>

export interface StackFrame {
  readonly kind: 'StackFrame'
  readonly line: number
  readonly class: string
  readonly method: string
  readonly signature: string
  readonly genericSignature?: string
  readonly displaySignature: string
  readonly localVariables: LocalVar[]
  readonly conditionValues: LocalCondition[]
  readonly arrayAccessValues: ArrayAccessValue[]
  readonly this?: ReferenceVal
  readonly internal: boolean
  displayText: string
  /**
   * The index of the trace state in which this frame first appeared on the stack. Set by `Trace` when the state
   * arrives; the backend does not send it. Together with the frame's stack depth it identifies one method call,
   * also after the call has returned: two calls of the same method at the same depth have different values.
   */
  entryStateIndex: number
}

export interface LoadedClass {
  readonly kind: 'LoadedClass'
  readonly class: string
  readonly staticFields: StaticVar[]
  readonly isHeapTraversalStop: boolean
  readonly isJavaDataStructure: boolean
  readonly hasCollectedFields: boolean
}

export type LatestMethod =
  '' |
  'no method called' |
  'read()' |
  'readChar()'|
  'readBoolean()' |
  'readIdentifier()' |
  'readWord()' |
  'readLine()' |
  'readFile()' |
  'readQuoted()' |
  'readInt()' |
  'readLong()' |
  'readFloat()' |
  'readDouble()' |
  'peek()' |
  'open()' |
  'close()'

export interface InputBufferInfo {
  readonly kind: 'InputBufferInfo'
  readonly past: string
  readonly future: string
  readonly done: boolean
  readonly latestValue: string,
  readonly latestMethod: LatestMethod,
  readonly traceSuccess: boolean
}

export interface TraceState {
  readonly kind: 'TraceState'
  readonly sourceFileUri: string,
  readonly line: number // currently active line
  readonly stack: StackFrame[] // function stack from `main` (index 0) to the current frame (last), so a frame's index is its stack depth; it depends on the StepRequest depth and class filters (defined in Main.kt) which methods appear here
  readonly heap: HeapItem[] // active references to Arrays, Strings and Objects
  readonly loadedClasses: LoadedClass[] // classes together with their static fields
  readonly output: string // stdout output produced since the last step
  readonly error: string // stderr output produced since the last step
  readonly input: string // stdin since the last step
  readonly inputBufferInfo: InputBufferInfo // info on how far the input buffer was read
  readonly stepProcessingTime : number // time passed between receiving the step requesst and building the trace state
  readonly timeSinceLastStep : number, // milliseconds since last step was processed
  readonly streamVisualizationData: MarbleDiagramDataCollection // info for stream visualization
}

export interface ProcessedTraceState {
  readonly kind: 'ProcessedTraceState',
  readonly stateIndex: number, // the original index within the trace
  readonly localUri: string,
  readonly line: number,
  readonly heapBeforeExecution: ProcessedHeap,
  readonly stackBeforeExecution: StackFrame[],
  readonly loadedClassesBeforeExecution: LoadedClass[],
  readonly heapAfterExecution: ProcessedHeap,
  readonly stackAfterExecution: StackFrame[],
  readonly loadedClassesAfterExecution: LoadedClass[],
}

export interface MarbleDiagramDataCollection {
  readonly kind: 'MarbleDiagramDataCollection',
  readonly streams: MarbleDiagramData[],
}

export interface MarbleDiagramData {
  readonly kind: 'MarbleDiagramData',
  readonly id: number,
  readonly parentStreamId: number | null,
  readonly marbles: MarbleDiagramMarble[],
  readonly links: MarbleDiagramLink[],
  readonly operationLanes: Readonly<Record<string, MarbleDiagramLane>>,
  readonly layoutCursorX: number,
  readonly previousOperationId: number
}

export interface MarbleDiagramMarble {
  readonly kind: 'MarbleDiagramMarble',
  readonly playbackStep: number,
  // Identifies the marble as "elementId.operationId"; equal for all marbles of one element in one lane.
  // Links and items refer to marbles by this key and only compare it.
  readonly marbleKey: string,
  readonly x: number,
  readonly y: number,
  readonly type: string | null,
  readonly label: string,
  readonly operationId: number,
  readonly operation: string,
  readonly color: string,
  readonly eventKind: 'START' | 'IN' | 'OUT' | 'END',
  // Contents of List, Set, and Array marbles (`items`) and Map marbles (`entries`); their label is empty.
  // A stream element that is an array or a collection, such as `int[]` or a `List`, also lists its elements in `items`
  // and keeps its text, such as `[1, 2]`, as label.
  readonly items: MarbleDiagramItem[] | null,
  readonly entries: MarbleDiagramEntry[] | null
}

/** A value inside a list or map marble: a link to an element marble, or a plain value of `type`. */
export interface MarbleDiagramItem {
  readonly kind: 'MarbleDiagramItem',
  readonly marbleKey: string | null,
  readonly type: string | null,
  readonly value: string | null
}

/** One map entry: its key as text and its values. A single value is a list with one item. */
export interface MarbleDiagramEntry {
  readonly kind: 'MarbleDiagramEntry',
  readonly key: string,
  readonly items: MarbleDiagramItem[]
}

export interface MarbleDiagramLink {
  readonly kind: 'MarbleDiagramLink',
  readonly source: string,
  readonly target: string,
  readonly visibleFromStep: number
}

export interface MarbleDiagramLane {
  readonly kind: 'MarbleDiagramLane',
  readonly operation: string,
  readonly type: string | null,
  readonly parameter: string | null,
  readonly y: number
}

export type Recordable = Val | Var | LocalVar | HeapItem | StackFrame | LoadedClass | TraceState | ProcessedTraceState | InputBufferInfo
