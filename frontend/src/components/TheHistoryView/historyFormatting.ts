import type { HeapArray, HeapById, ProcessedTraceState, Val } from '../../dto/TraceState'
import { sourceClassName } from '../../helpers/Common.ts'

const CONSTRUCTOR_LOOKBACK_LIMIT = 2000

export interface HistoryFormatter {
  formatCall: (traceIndex: number) => string
  formatValue: (value: Val, heap: HeapById, type?: string, traceIndex?: number) => string
}

/**
 * Creates the value and call formatter used while building Event History View
 * entries.
 *
 * Constructor lookups are cached for the lifetime of the formatter because the
 * same referenced value can appear in several entries from one dataset build.
 *
 * @param trace - Processed trace used to resolve calls and constructors.
 * @returns Formatting operations bound to the supplied trace.
 */
export function createHistoryFormatter (trace: readonly ProcessedTraceState[]): HistoryFormatter {
  const constructorParamsCache = new Map<string, string | null>()

  /**
   * Formats a trace value for display in a history entry.
   *
   * @param value - Trace value to format.
   * @param heap - Heap snapshot used to resolve references.
   * @param type - Optional declared type used for character formatting.
   * @param traceIndex - Optional processed-trace index used to reconstruct constructors.
   * @returns A human-readable representation of the value.
   */
  function formatValue (value: Val, heap: HeapById, type?: string, traceIndex?: number): string {
    if (value.kind === 'PrimitiveVal') {
      return type === 'char' ? `'${value.vizValue}'` : value.vizValue
    }
    if (value.kind === 'ReferenceVal') {
      return formatHeapReference(value.reference, heap, traceIndex)
    }
    return 'null'
  }

  /**
   * Resolves and formats a heap reference for display in a history entry.
   *
   * @param reference - Heap object ID referenced by the trace value.
   * @param heap - Heap snapshot containing the referenced item.
   * @param traceIndex - Optional processed-trace index used to reconstruct constructors.
   * @returns A human-readable heap value or an unknown-reference marker.
   */
  function formatHeapReference (reference: number, heap: HeapById, traceIndex?: number): string {
    const heapItem = heap.get(reference)
    if (!heapItem) return 'Unknown reference'

    if (heapItem.kind === 'HeapString') {
      return `"${heapItem.vizString}"`
    }
    if (heapItem.kind === 'HeapArray') {
      return `new ${formatArrayType(heapItem, heap)}`
    }

    const type = sourceClassName(heapItem.type)
    if (traceIndex !== undefined) {
      const params = getConstructorParams(reference, traceIndex)
      if (params !== null) return `${type}(${params})`
    }
    return `${type} object`
  }

  /**
   * Resolves concrete dimensions for a possibly nested array type.
   *
   * @param heapArray - Outermost array to format.
   * @param heap - Heap snapshot used to follow nested array references.
   * @returns Array type with every resolvable dimension replaced by its length.
   */
  function formatArrayType (heapArray: HeapArray, heap: HeapById): string {
    let result = sourceClassName(heapArray.type)
    let currentArray = heapArray

    while (result.includes('[]')) {
      result = result.replace('[]', `[${currentArray.elements.length}]`)
      const firstElement = currentArray.elements[0]
      if (firstElement?.value.kind !== 'ReferenceVal') break

      const nestedArrayId = firstElement.value.reference
      const nestedArray = heap.get(nestedArrayId)
      if (!nestedArray || nestedArray.kind !== 'HeapArray') break
      currentArray = nestedArray
    }

    return result
  }

  /**
   * Finds and formats constructor arguments for a heap object by scanning a
   * bounded number of preceding processed trace states.
   *
   * @param reference - Heap object ID of the constructed object.
   * @param currentIndex - Processed-trace index from which to search backwards.
   * @returns Comma-separated constructor argument values, or `null` if no matching call is found.
   */
  function getConstructorParams (reference: number, currentIndex: number): string | null {
    const cacheKey = `${reference}:${currentIndex}`
    if (constructorParamsCache.has(cacheKey)) {
      return constructorParamsCache.get(cacheKey) ?? null
    }

    const start = Math.max(0, currentIndex - CONSTRUCTOR_LOOKBACK_LIMIT)
    for (let index = currentIndex - 1; index >= start; index--) {
      const state = trace[index]
      // The arguments of the `new` call, not those of a `super(...)` or `this(...)` call that runs on the same object.
      if (getConstructedObjectId(state) !== reference) continue
      const frame = state.stackAfterExecution.at(-1)!

      const params = frame.localVariables
        .filter(variable => variable.name !== 'this')
        .map(variable => formatValue(variable.value, state.heapAfterExecution, variable.type, index))
        .join(', ')
      constructorParamsCache.set(cacheKey, params)
      return params
    }

    constructorParamsCache.set(cacheKey, null)
    return null
  }

  /**
   * Formats a method argument, preferring a caller-local or caller-field alias
   * over its raw value.
   *
   * @param value - Argument value from the callee frame.
   * @param traceIndex - Zero-based processed-trace index of the call.
   * @returns The best available source-level alias or formatted value.
   */
  function formatParam (value: Val, traceIndex: number): string {
    const state = trace[traceIndex]
    if (!state) return ''

    if (value.kind === 'ReferenceVal' && traceIndex > 0) {
      const callerFrame = state.stackBeforeExecution.at(-1)
      const callerLocal = callerFrame?.localVariables.find(variable =>
        variable.value.kind === 'ReferenceVal' && variable.value.reference === value.reference
      )
      if (callerLocal) return callerLocal.name

      const thisReference = callerFrame?.this
      if (thisReference?.kind === 'ReferenceVal') {
        const thisObject = state.heapBeforeExecution.get(thisReference.reference)
        if (thisObject?.kind === 'HeapObject') {
          const field = thisObject.fields.find(candidate =>
            candidate.value.kind === 'ReferenceVal' && candidate.value.reference === value.reference
          )
          if (field) return `this.${field.name}`
        }
      }
    }

    return formatValue(value, state.heapAfterExecution, undefined, traceIndex)
  }

  /**
   * Formats a method-call, constructor-call, or static-initializer history entry.
   *
   * @param traceIndex - Zero-based processed-trace index of the call.
   * @returns A human-readable description of the call and its arguments.
   */
  function formatCall (traceIndex: number): string {
    const state = trace[traceIndex]
    const frame = state?.stackAfterExecution.at(-1)
    if (!state || !frame) return 'Unknown call'

    const className = sourceClassName(frame.class)
    let receiverName = className
    if (frame.this?.kind === 'ReferenceVal') {
      const callerFrame = state.stackBeforeExecution.at(-1)
      const callerLocal = callerFrame?.localVariables.find(variable =>
        variable.value.kind === 'ReferenceVal' && variable.value.reference === frame.this?.reference
      )
      if (callerLocal) {
        receiverName = callerLocal.name
      } else {
        const receiver = state.heapAfterExecution.get(frame.this.reference)
        if (receiver?.kind === 'HeapObject') receiverName = sourceClassName(receiver.type)
        if (receiver?.kind === 'HeapString') receiverName = `"${receiver.vizString}"`
      }
    }

    const params = frame.localVariables
      .map(variable => `${variable.name}=${formatParam(variable.value, traceIndex)}`)
      .join(', ')

    if (frame.method === '<init>') {
      if (getConstructedObjectId(state) !== undefined) return `Constructor: new ${className}(${params})`
      // `super(...)` or `this(...)` runs this constructor on the object that an outer `new` created, so the entry
      // does not say `new`: `Constructor: HelloWorld.Base() via super()`. The calling constructor (the frame below)
      // belongs to the same class for `this(...)` and to a subclass for `super(...)`.
      const invocation = state.stackAfterExecution.at(-2)?.class === frame.class ? 'this' : 'super'
      return `Constructor: ${className}(${params}) via ${invocation}(${params ? '...' : ''})`
    }
    if (frame.method === '<clinit>') return `Static Initializer: ${className}`
    return `Call: ${receiverName}.${frame.method}(${params})`
  }

  return { formatCall, formatValue }
}

/**
 * Finds the object that a constructor call in a trace state creates.
 *
 * Only the outermost constructor call, the one that `new` starts, creates the object. A constructor reached through
 * `super(...)` or `this(...)` works on an object that already exists before the step.
 *
 * @param state - Processed trace state to inspect.
 * @returns The heap ID of the new frame's `this` when the state enters a constructor (`<init>`) and that object
 *   did not exist before, otherwise `undefined`.
 */
export function getConstructedObjectId (state: ProcessedTraceState): number | undefined {
  if (state.stackAfterExecution.length <= state.stackBeforeExecution.length) return undefined
  const frame = state.stackAfterExecution.at(-1)
  if (frame?.method !== '<init>' || frame.this?.kind !== 'ReferenceVal') return undefined
  return state.heapBeforeExecution.has(frame.this.reference) ? undefined : frame.this.reference
}
