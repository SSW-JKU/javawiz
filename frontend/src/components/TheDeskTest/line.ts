import { StackFrame, HeapById, LocalVar, StaticVar, LocalCondition, ProcessedTraceState, HeapArrayElementVar, HeapString, Val } from '@/dto/TraceState'
import { DeskTestLineMethod, DeskTestVal, DeskTestConditionVal, DeskTestMethod, DeskTestStatic, DeskTestVar, DeskTestCondition, DeskTestLine } from './types'
import { HoverInfo } from '@/hover/types'
import { createHoverCondition, createHoverLine, createHoverLocal, createHoverStatic, methodCallOfFrame } from '@/hover/hoverinfo-builder'
import { staticFieldIdentifier } from '@/identifiers/trace-identifiers'

/**
 * Key of a local variable's column, used to look up its current value in a line.
 * The view shows one column per method and variable name (a recursive call shares the column of
 * the earlier call), so this is not a stack-frame identifier. Data that changes from step to step,
 * such as the referenced object, must not be part of the key, or the value would no longer be found.
 * Example: `deskTestVarKey({ class: 'Main', method: 'main', name: 'i' })` → `["Main","main","i"]`.
 */
export function deskTestVarKey (variable: Pick<DeskTestVar, 'class' | 'method' | 'name'>): string {
  return JSON.stringify([variable.class, variable.method, variable.name])
}

/** Key of a static field's column: the shared static field identifier, e.g. `static_Main_count`. */
export function deskTestStaticKey (field: Pick<DeskTestStatic, 'class' | 'name'>): string {
  return staticFieldIdentifier(field, field)
}

export function calculateDeskTestLine (
  previous: DeskTestLine | undefined,
  state: ProcessedTraceState
): DeskTestLine {
  function toDeskTestLineMethod (frame: StackFrame, heap: HeapById): DeskTestLineMethod {
    const vars = new Map<string, DeskTestVal>()
    frame.localVariables
      .filter(v => v.changed)
      .forEach(variable => {
        vars.set(
          deskTestVarKey(toDeskTestVar(variable, frame)),
          toDeskTestVal(heap, variable)
        )
      })
    // Conditions are not variables. Their key holds only data that stays the same from step to step.
    const conditions = new Map<string, DeskTestConditionVal>()
    frame.conditionValues
      .filter(c => c.evaluated)
      .forEach(condition => {
        conditions.set(
          JSON.stringify(toDeskTestCondition(condition, frame.class)),
          { primitive: String(condition.value) }
        )
      })

    return {
      name: frame.method,
      class: frame.class,
      vars,
      conditions
    }
  }
  function toDeskTestVal (heap: HeapById, variable: LocalVar | StaticVar): DeskTestVal {
    return getDeskTestValue(heap, variable)
  }

  /** The header of one stack frame's columns: it stands for that frame's call. `stackDepth` counts frames from `main` (0). */
  function toDeskTestMethod (frame: StackFrame, stackDepth: number): DeskTestMethod {
    return {
      displayText: frame.method,
      class: frame.class,
      vars: frame.localVariables.map(v => toDeskTestVar(v, frame)),
      conditions: frame.conditionValues.map(c => toDeskTestCondition(c, frame.class)),
      hoverInfo: methodCallOfFrame(frame, stackDepth)
    }
  }

  function toDeskTestStatic (field: StaticVar): DeskTestStatic {
    let reference = -1
    if (field.value.kind === 'ReferenceVal') {
      reference = field.value.reference
    }
    return {
      name: field.name,
      class: field.class,
      type: field.type,
      hoverInfo: createHoverStatic(field.class, field.name, reference)
    }
  }

  function toDeskTestVar (variable: LocalVar, frame: StackFrame): DeskTestVar {
    let reference = -1
    if (variable.value.kind === 'ReferenceVal') {
      reference = variable.value.reference
    }
    return {
      class: variable.class,
      name: variable.name,
      method: frame.method,
      type: variable.type,
      hoverInfo: createHoverLocal(variable.class, frame.method, variable.name, reference)
    }
  }

  function toDeskTestCondition (condition: LocalCondition, clazz: string): DeskTestCondition {
    return {
      expression: condition.expression,
      id: condition.id,
      class: clazz,
      hoverInfo: createHoverCondition(clazz, condition.expression)
    }
  }

  const methods: DeskTestMethod[] = []

  // One header per frame, the current (innermost) frame first. A frame's index in the stack is its depth (main is 0).
  const stack = state.stackAfterExecution
  for (let depth = stack.length - 1; depth >= 0; depth--) {
    methods.push(toDeskTestMethod(stack[depth], depth))
  }

  const statics = [...(previous?.statics ?? [])]
  state.loadedClassesAfterExecution.filter(c => !c.isHeapTraversalStop).flatMap(c => c.staticFields)
    .forEach(field => {
      if (!statics.some(s => s.class === field.class && s.name === field.name)) {
        statics.push(toDeskTestStatic(field))
      }
    })

  const currentMethods: DeskTestLineMethod[] = []
  // From the current frame down to `main`: when a recursive call happens, only the top stack frame for this method is displayed
  for (let depth = stack.length - 1; depth >= 0; depth--) {
    const frame = stack[depth]
    if (!currentMethods.some(m => m.name === frame.method && m.class === frame.class)) {
      currentMethods.push(toDeskTestLineMethod(frame, state.heapAfterExecution))
    }
  }

  const currentStatics = new Map<string, DeskTestVal>()
  state.loadedClassesAfterExecution
    .filter(c => !c.isHeapTraversalStop)
    .flatMap(c => c.staticFields)
    .filter(f => f.changed)
    .forEach(field => {
      currentStatics.set(
        deskTestStaticKey(field),
        toDeskTestVal(
          state.heapAfterExecution,
          field
        )
      )
    })

  const currentVars = new Map<string, DeskTestVal>()
  const currentConditions = new Map<string, DeskTestConditionVal>()
  currentMethods.forEach(m => {
    for (const [key, value] of m.vars.entries()) {
      currentVars.set(key, value)
    }
    for (const [key, value] of m.conditions.entries()) {
      currentConditions.set(key, value)
    }
  })

  return {
    line: state.line,
    localUri: state.localUri,
    stateIndex: state.stateIndex,
    methods,
    statics,
    currentVars,
    currentConditions,
    currentStatics,
    hoverInfo: createHoverLine(state.line, state.localUri, state.stateIndex),
    changedHoverInfo: changedHoverInfo(state)
  }
}

/**
 * The column a row highlights in the Tabular View while it is hovered, so at most one column per row:
 * the first evaluated condition of the innermost method, else its first changed local, else the first changed static.
 */
function changedHoverInfo (state: ProcessedTraceState): HoverInfo | undefined {
  const frame = state.stackAfterExecution.at(-1)!
  const condition = frame.conditionValues.find(condition => condition.evaluated)
  if (condition)
    return createHoverCondition(frame.class, condition.expression)

  const localVariable = frame.localVariables.find(localVariable => localVariable.changed)
  if (localVariable)
    return createHoverLocal(frame.class, frame.method, localVariable.name, referenceOf(localVariable.value))

  for (const clazz of state.loadedClassesAfterExecution) {
    if (clazz.isHeapTraversalStop) continue
    const staticField = clazz.staticFields.find(staticField => staticField.changed)
    if (staticField)
      return createHoverStatic(clazz.class, staticField.name, referenceOf(staticField.value))
  }
  return undefined
}

/** The referenced heap item id, or -1 for `null` and primitives. */
function referenceOf (value: Val): number {
  return value.kind === 'ReferenceVal' ? value.reference : -1
}

/**
 * @desc Get all the values relevant for the representation of a variable in the Tabular View.
 * @param {array} heap
 * @param {LocalVar | StaticVar} variable
 */
export function getDeskTestValue (heap: HeapById, variable: LocalVar | StaticVar): DeskTestVal {
  const repValue: DeskTestVal = {}
  switch (variable.value.kind) {
    case 'PrimitiveVal': {
      repValue.title = variable.value.title
      if (variable.type === 'char') {
        repValue.char = variable.value.vizValue
      } else {
        repValue.primitive = variable.value.vizValue
      }
      return repValue
    }
    case 'ReferenceVal': {
      const reference = variable.value.reference
      const obj = heap.get(reference)
      if (obj) {
        switch (obj.kind) {
          case 'HeapArray':
            if (obj.elements.length === 0) {
              return { array: 'empty' }
            } else {
              repValue.array = obj.elements.map((element: HeapArrayElementVar) => {
                const value = element.value
                switch (value.kind) {
                  case 'ReferenceVal': {
                    const object = heap.get(value.reference) as HeapString | undefined
                    return object
                      ? {
                        string: object.string,
                        type: object.string ? undefined : object.type
                      }
                      : {
                        error: 'object not found'
                      }
                  }
                    break
                  case 'NullVal':
                    return { isNull: true }
                    break
                  case 'PrimitiveVal':
                    return { primitive: value.vizValue, title: value.title }
                    break
                }
                return { error: 'unknown kind' }
              })
            }
            return repValue
          case 'HeapString':
            repValue.string = obj.string
            return repValue
          case 'HeapObject':
            repValue.reference = variable.value.reference // always display object references because it is the only thing we are currently able to display for objects
            return repValue
          default:
            return { error: 'Here be dragon ... Unknown heap object type' }
        }
      }
      break
    }
    case 'NullVal':
      return { isNull: true }
  }
  return { error: ' unknown value ' }
}
