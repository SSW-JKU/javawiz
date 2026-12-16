import type { HeapItem, ProcessedTraceState, StackFrame } from '../../dto/TraceState'
import type { AbstractSyntaxTree } from '../../dto/AbstractSyntaxTree'
import type { DebuggerProtocol } from '../../dto/DebuggerProtocol'
import { buildHeapAliasIndex, type HeapAliasIndex } from './HeapAliasIndex.ts'
import { getConstructedObjectId, type HistoryFormatter } from './historyFormatting.ts'
import { shortTypeName, sourceClassName } from '../../helpers/Common.ts'

export interface AssignmentDslFilter {
  kind: 'assignment'
  target: string
  targetValue: string
  isActive: true
}

export interface CallDslFilter {
  kind: 'call'
  methodName: string
  isActive: true
}

/** Searches executed source lines for `text`, literally and case-sensitively. */
export interface SourceDslFilter {
  kind: 'source'
  text: string
  isActive: true
}

export interface InactiveDslFilter {
  kind: 'inactive'
  isActive: false
}

export type DslFilter = AssignmentDslFilter | CallDslFilter | SourceDslFilter | InactiveDslFilter

/**
 * Returns the text of a source line, or `undefined` when the file or line is
 * unknown.
 */
export type SourceLineLookup = (localUri: string, line: number) => string | undefined

export interface SourceLocation {
  localUri: string
  line: number
}

/**
 * Returns where a static field is declared, by the JVM name of its class and the field name, or `undefined`
 * when the syntax tree does not know the field.
 */
export type StaticFieldDeclarationLookup = (className: string, fieldName: string) => SourceLocation | undefined

export interface HistoryLookup {
  clear: () => void
  getArrayElementTargets: (
    heapObjectId: number,
    elementIndex: number,
    state: ProcessedTraceState
  ) => string[]
  getDisplayName: (heapObjectId: number, state: ProcessedTraceState) => string
  getObjectFieldTargets: (
    heapItem: HeapItem,
    fieldName: string,
    state: ProcessedTraceState
  ) => string[]
}

export type HistoryEntryIcon =
  | 'array-element'
  | 'call'
  | 'constructor'
  | 'local'
  | 'object-field'
  | 'source-line'
  | 'static-field'
  | 'static-initializer'

export interface FilteredHistoryEntry {
  key: string
  icon: HistoryEntryIcon
  text: string
  match: HistoryEntryMatch
  isCall: boolean
  extraIndent: number
  /** The source location the entry belongs to, when it is not the location of its trace state. */
  location?: SourceLocation
}

export type HistoryEntryMatch =
  | {
    kind: 'assignment'
    names: string | readonly string[]
    value: string
  }
  | {
    kind: 'call'
    methodName: string | undefined
  }
  | {
    kind: 'source'
    sourceText: string
  }

export interface FilteredHistoryState {
  state: ProcessedTraceState
  traceIndex: number
  entries: FilteredHistoryEntry[]
}

export interface HistoryDatasetOptions {
  trace: readonly ProcessedTraceState[]
  showFieldAssignments: boolean
  showArrayInitialization: boolean
  /** Lists the default field values of an object that a constructor call creates, indented like array init steps. */
  showObjectInitialization: boolean
  isShownMethod: (className: string, methodSignature: string) => boolean
  /** The declaration of a static field (see {@link createStaticFieldDeclarationLookup}). */
  getStaticFieldDeclaration: StaticFieldDeclarationLookup
  formatter: HistoryFormatter
  lookup: HistoryLookup
}

export interface ShownMethodFilter {
  key: string
  shown: boolean
  label: string
}

// Removes optional legacy DSL prefixes so all assignment targets use the same canonical lookup form.
const LEGACY_TARGET_PREFIX_PATTERN = /^(?:var|field|static)\s+/i

// Normalizes array-index spacing while retaining numeric and wildcard indices for target lookup.
const ARRAY_INDEX_SPACING_PATTERN = /\s*\[\s*(\d+|\*)\s*\]/g

// Normalizes typed-receiver spacing so equivalent class-qualified targets compare identically.
const TYPED_RECEIVER_SPACING_PATTERN = /\s*<\s*([a-zA-Z_$][a-zA-Z0-9_.$]*)\s*>\s*/g

// Normalizes field-access spacing so equivalent dotted target paths compare identically.
const FIELD_ACCESS_SPACING_PATTERN = /\s*\.\s*/g

// Recognizes method-call filters while rejecting additional text that would make the lookup ambiguous.
const CALL_FILTER_PATTERN = /^call\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*$/i

// Separates assignment targets from requested values so both sides can be matched independently.
const ASSIGNMENT_FILTER_PATTERN = /^\s*([^=]+?)\s*=\s*(.+?)\s*$/

// Escapes target text before converting supported DSL wildcards into safe regular-expression matching.
const REGEX_SPECIAL_CHARACTERS_PATTERN = /[.*+?^${}()|[\]\\]/g

// Locates escaped array wildcards so they can match concrete runtime indices without changing other target text.
const ESCAPED_ARRAY_WILDCARD_PATTERN = /\\\[\\\*\\\]/g

/**
 * Canonicalizes a DSL assignment target for comparison with generated
 * history-entry targets.
 *
 * @param target - User-entered target expression.
 * @returns The target without legacy prefixes or insignificant whitespace.
 */
export function normalizeFilterTarget (target: string): string {
  return target
    .replace(LEGACY_TARGET_PREFIX_PATTERN, '')
    .replace(ARRAY_INDEX_SPACING_PATTERN, '[$1]')
    .replace(TYPED_RECEIVER_SPACING_PATTERN, '<$1>')
    .replace(FIELD_ACCESS_SPACING_PATTERN, '.')
    .trim()
}

// Splits source files at Java's line terminators (CRLF, LF, or a lone CR), which also define debugger line numbers.
const LINE_TERMINATOR_PATTERN = /\r\n|\r|\n/

/**
 * Parses an Event History View query into one of the supported DSL filter variants.
 *
 * Text in double quotes always searches the source code, so source text that
 * looks like another filter can still be found. Unquoted `call` and assignment
 * queries keep their structured meaning; any other text searches the source.
 *
 * ```ts
 * parseDslFilter('a + b')     // { kind: 'source', text: 'a + b' }
 * parseDslFilter('"y = 7"')   // { kind: 'source', text: 'y = 7' }
 * parseDslFilter('y = 7')     // { kind: 'assignment', target: 'y', targetValue: '7' }
 * ```
 *
 * @param rawQuery - Unprocessed query entered in the Event History View.
 * @returns A parsed filter, or `null` for an empty query.
 */
export function parseDslFilter (rawQuery: string): DslFilter | null {
  const query = rawQuery.trim()
  if (!query) return null

  if (query.length >= 2 && query.startsWith('"') && query.endsWith('"')) {
    // Spaces inside the quotes are part of the searched text and are not trimmed.
    const text = query.slice(1, -1)
    return text ? { kind: 'source', text, isActive: true } : { kind: 'inactive', isActive: false }
  }

  // `call name` matches method names only. Extra text, such as `call sort(a)`, makes it a source search instead.
  const callMatch = query.match(CALL_FILTER_PATTERN)
  if (callMatch) {
    return {
      kind: 'call',
      methodName: callMatch[1],
      isActive: true
    }
  }

  // `target = value` finds writes. The target is normalized so that `a [ 0 ]` and `a[0]` find the same entries.
  const assignmentMatch = query.match(ASSIGNMENT_FILTER_PATTERN)
  if (assignmentMatch) {
    return {
      kind: 'assignment',
      target: normalizeFilterTarget(assignmentMatch[1]),
      targetValue: assignmentMatch[2].trim(),
      isActive: true
    }
  }

  // Everything else searches the source, so a user can find a line without knowing the filter syntax.
  return {
    kind: 'source',
    text: query,
    isActive: true
  }
}

/**
 * Creates a lookup for source lines by file and one-based line number, as
 * reported for each trace state.
 *
 * @param sources - Source files compiled for the current trace.
 * @returns Lookup that returns `undefined` for unknown files and lines outside the file.
 */
export function createSourceLineLookup (sources: readonly DebuggerProtocol.ClassContent[]): SourceLineLookup {
  const linesByUri = new Map(sources.map(source => [source.localUri, source.content.split(LINE_TERMINATOR_PATTERN)]))
  // A state without a source position has a line below 1; it has no source text to search.
  return (localUri, line) => line >= 1 ? linesByUri.get(localUri)?.[line - 1] : undefined
}

/**
 * Creates a lookup for the declarations of static fields.
 *
 * @param asts - Syntax trees of the compiled sources.
 * @returns Lookup by the JVM class name, such as `HelloWorld$Node`, and the field name.
 */
export function createStaticFieldDeclarationLookup (asts: readonly AbstractSyntaxTree[]): StaticFieldDeclarationLookup {
  const classes = new Map(asts.flatMap(ast => ast.file.classes.map(sourceClass =>
    [sourceClass.name, { localUri: ast.localFileUri, lines: sourceClass.staticFieldLines }] as const)))
  return (className, fieldName) => {
    const sourceClass = classes.get(className)
    const line = sourceClass?.lines[fieldName]
    return sourceClass && line !== undefined ? { localUri: sourceClass.localUri, line } : undefined
  }
}

/**
 * Adds one source row for every shown trace state whose source line contains
 * `text`. The row comes first in the state's group; a matching state without
 * other rows gets a new group at its position in the trace.
 *
 * A separate row gives each executed occurrence exactly one visible, clickable
 * match, also when the state produced no assignment or call row, or several.
 *
 * @param trace - Complete processed trace.
 * @param states - Groups built by {@link buildFilteredHistoryStates} for the same trace.
 * @param text - Literal, case-sensitive text to search for.
 * @param getSourceLine - Lookup for the source of the compiled trace.
 * @param isShownMethod - Shown-method filter; states in hidden methods get no source row.
 * @returns Groups in trace order, with source rows added. Groups without a match are returned unchanged.
 */
export function addSourceLineMatches (
  trace: readonly ProcessedTraceState[],
  states: readonly FilteredHistoryState[],
  text: string,
  getSourceLine: SourceLineLookup,
  isShownMethod: HistoryDatasetOptions['isShownMethod']
): FilteredHistoryState[] {
  const stateByTraceIndex = new Map(states.map(state => [state.traceIndex, state]))
  return trace.flatMap((state, traceIndex) => {
    const existing = stateByTraceIndex.get(traceIndex)
    const sourceLine = getSourceLine(state.localUri, state.line)
    // A hidden method stays hidden during a search too; otherwise its lines would reappear as source rows.
    if (sourceLine === undefined || !sourceLine.includes(text) ||
      !isTopStackFrameShown(state.stackAfterExecution, isShownMethod)) {
      return existing ? [existing] : []
    }

    const sourceEntry = createEntry(
      `state:${state.stateIndex}:source`,
      'source-line',
      sourceLine.trim(),
      { kind: 'source', sourceText: sourceLine }
    )
    return [{ state, traceIndex, entries: [sourceEntry, ...(existing?.entries ?? [])] }]
  })
}

/**
 * Tests an assignment history entry against a parsed assignment filter.
 *
 * @param filter - Active Event History View filter.
 * @param names - Canonical target names associated with the history entry.
 * @param value - Display value assigned by the history entry.
 * @returns `true` when a target name and the requested value both match.
 */
export function matchesAssignmentDslFilter (
  filter: DslFilter | null,
  names: string | readonly string[],
  value: string
): boolean {
  if (!filter || filter.kind !== 'assignment') return false

  const nameArray = Array.isArray(names) ? names : [names]
  // The value `*` accepts any value, so `x = *` finds every write to `x`.
  return createAssignmentNameMatcher(filter.target)(nameArray) &&
    (filter.targetValue === '*' || value === filter.targetValue)
}

/**
 * Creates a reusable assignment-target matcher so wildcard regular expressions
 * are compiled once per active filter rather than once per history entry.
 *
 * @param target - Canonical assignment target from the parsed DSL filter.
 * @returns Matcher for one or more canonical history-entry names.
 */
function createAssignmentNameMatcher (
  target: string
): (names: readonly string[]) => boolean {
  // Without the wildcard `[*]`, the target is compared as plain text, which is faster than a regular expression.
  if (!target.includes('[*]')) {
    return names => names.includes(target)
  }

  const escapedTarget = target.replace(REGEX_SPECIAL_CHARACTERS_PATTERN, '\\$&')
  // Builds an exact target matcher that allows array wildcards to select concrete runtime indices.
  const targetRegex = new RegExp(`^${escapedTarget.replace(ESCAPED_ARRAY_WILDCARD_PATTERN, '\\[\\d+\\]')}$`)
  return names => names.some(name => targetRegex.test(name))
}

/**
 * Tests a method name against a parsed call filter.
 *
 * @param filter - Active Event History View filter.
 * @param methodName - Runtime method name associated with the history entry.
 * @returns `true` when the filter requests the supplied method name.
 */
export function matchesCallDslFilter (
  filter: DslFilter | null,
  methodName: string | undefined
): boolean {
  return filter?.kind === 'call' && methodName === filter.methodName
}

/**
 * Produces the accepted exact-type spellings for a runtime class. A nested class is accepted both with
 * its JVM name and as the source code writes it, so `HelloWorld$Node` and `HelloWorld.Node` both match.
 *
 * @param typeName - Fully qualified or simple runtime class name.
 * @returns The fully qualified name, its simple name, and their source-code spellings, without duplicates.
 */
function getClassNames (typeName: string): string[] {
  const simpleName = typeName.split('.').at(-1) ?? typeName
  return [...new Set([typeName, simpleName, sourceClassName(typeName), sourceClassName(simpleName)])]
}

/**
 * Selects the display name of a runtime class: without its package, and nested classes as in the
 * source code, for example `HelloWorld.Node` for `HelloWorld$Node`.
 *
 * @param typeName - Fully qualified or simple runtime class name.
 * @returns The simple class name.
 */
export function getDisplayClassName (typeName: string): string {
  return shortTypeName(typeName)
}

/**
 * Builds the DSL targets that identify a class field by fully qualified or
 * simple class name.
 *
 * @param className - Runtime class that owns the field.
 * @param fieldName - Name of the field.
 * @returns Canonical class-field targets accepted by the filter.
 */
export function getStaticFieldTargets (className: string, fieldName: string): string[] {
  return getClassNames(className).map(name => `${name}.${fieldName}`)
}

/**
 * Builds the deduplicated shown-method filter controls represented by the current
 * source ASTs.
 *
 * Existing shown states are retained so recompilation does not reset the
 * user's method visibility choices. Overloaded methods receive separate filters
 * because the complete method signature is part of the runtime identity.
 *
 * @param asts - Source ASTs used to discover class and method names.
 * @param existingShownMethodFilters - Current controls whose shown state should be retained.
 * @returns Alphabetically sorted class-qualified shown-method filters.
 */
export function buildShownMethodFilters (
  asts: readonly AbstractSyntaxTree[],
  existingShownMethodFilters: readonly ShownMethodFilter[]
): ShownMethodFilter[] {
  const shownMethodByKey = new Map(existingShownMethodFilters.map(shownMethodFilter => [shownMethodFilter.key, shownMethodFilter.shown]))
  const shownMethodFiltersByKey = new Map<string, ShownMethodFilter>()

  for (const ast of asts) {
    for (const sourceClass of ast.file.classes) {
      for (const method of sourceClass.methods) {
        // Constructors get no filter: `isShownMethod` treats methods without a filter as shown, so they are always listed.
        if (method.name === '<init>') continue

        const key = shownMethodFilterKey(sourceClass.name, method.signature)
        shownMethodFiltersByKey.set(key, {
          key,
          // A method that is new after a recompilation starts as shown, so nothing disappears unexpectedly.
          shown: shownMethodByKey.get(key) ?? true,
          label: shownMethodFilterKey(sourceClassName(sourceClass.name), method.signature)
        })
      }
    }
  }

  return [...shownMethodFiltersByKey.values()]
    .sort((first, second) => first.label.localeCompare(second.label))
}

/**
 * Builds the stable identity used by method-filter controls and runtime lookup.
 *
 * @param className - Class that declares the method.
 * @param methodSignature - Complete source or runtime display signature.
 * @returns Class-qualified method signature.
 */
export function shownMethodFilterKey (className: string, methodSignature: string): string {
  return `${className}.${methodSignature}`
}

/**
 * The indentation level of an Event History View entry: the depth of the frame it belongs to, with `main` at 0.
 *
 * @param state - Processed trace state the entry belongs to.
 * @param entry - The entry to indent.
 * @returns How many levels the entry is indented.
 */
export function historyEntryIndentLevel (state: ProcessedTraceState, entry: FilteredHistoryEntry): number {
  const before = state.stackBeforeExecution.length
  const after = state.stackAfterExecution.length
  // A call opens the frame after the step and is indented like the line that makes it, in its caller's frame. Any
  // other entry is what the step's line did, in the frame that ran it: the frame after the step, or the frame before
  // it when the step also returns. The last field initializer of an implicit constructor, for example, has no
  // closing `}` step, so the step that sets the field returns too (JW-938).
  const depth = entry.isCall ? after - 2 : Math.max(before, after) - 1
  return Math.max(0, depth + entry.extraIndent)
}

/**
 * Builds the visible Event History View entries from the current trace and visibility
 * controls.
 *
 * @param options - Trace data, visibility controls, formatting callbacks, and alias lookup.
 * @returns Pre-filtered state groups ready for rendering and DSL matching.
 */
export function buildFilteredHistoryStates (options: HistoryDatasetOptions): FilteredHistoryState[] {
  return options.trace.flatMap((state, traceIndex) => {
    const entries = buildEntriesForState(options, state, traceIndex)
    return entries.length > 0 ? [{ state, traceIndex, entries }] : []
  })
}

/**
 * Builds all visible entry categories for one processed trace state.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state to convert.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @returns Ordered render entries for the state.
 */
function buildEntriesForState (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number
): FilteredHistoryEntry[] {
  const methodCall = isMethodCall(options.trace, traceIndex)
  const topFrameShown = isTopStackFrameShown(state.stackAfterExecution, options.isShownMethod)
  // Hiding a method hides everything that happens while it runs, also the fields and statics it writes,
  // so a user can hide a helper method and see only its effect in the caller.
  if (!topFrameShown) return []

  return [
    ...(traceIndex === 0 ? buildInitialStaticFieldEntries(options, state) : []),
    ...buildCallEntries(options, state, traceIndex, methodCall),
    ...buildLocalEntries(options, state, traceIndex, methodCall),
    ...buildStaticFieldEntries(options, state, traceIndex),
    ...buildHeapEntries(options, state, traceIndex)
  ]
}

/**
 * Builds the optional call entry for a processed trace state.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state to convert.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @param methodCall - Whether the state pushed a stack frame.
 * @returns Zero or one call entry.
 */
function buildCallEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number,
  methodCall: boolean
): FilteredHistoryEntry[] {
  if (!methodCall) return []

  const methodName = state.stackAfterExecution.at(-1)?.method
  return [createEntry(
    `state:${state.stateIndex}:call`,
    getCallIcon(methodName),
    options.formatter.formatCall(traceIndex),
    { kind: 'call', methodName },
    // A call entry is drawn at the caller's depth, not one level deeper in the new frame (see `getIndentStyle`).
    true
  )]
}

/**
 * Builds changed local-variable entries for a non-call state.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state to convert.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @param methodCall - Whether the state pushed a stack frame.
 * @returns Visible local-variable entries.
 */
function buildLocalEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number,
  methodCall: boolean
): FilteredHistoryEntry[] {
  // In a call step, the only changed locals are the new method's parameters, and the call entry already shows them
  // as its arguments, for example `Constructor: new Node(value=3)`.
  if (methodCall) return []

  // The current (innermost) frame's entries come first. A frame's index in the stack is its depth (main is 0).
  const framesFromTop = state.stackAfterExecution.map((stackFrame, depth) => ({ stackFrame, depth })).reverse()
  return framesFromTop.flatMap(({ stackFrame, depth }) => {
    // The top frame is shown (see `buildEntriesForState`), but a caller below it may be hidden.
    if (!options.isShownMethod(stackFrame.class, stackFrame.displaySignature)) return []

    return stackFrame.localVariables.flatMap((localVariable, localIndex) => {
      if (!localVariable.changed) return []

      const value = options.formatter.formatValue(
        localVariable.value,
        state.heapAfterExecution,
        localVariable.type,
        traceIndex
      )
      return [createEntry(
        `state:${state.stateIndex}:local:${depth}:${localIndex}:${localVariable.name}`,
        'local',
        `${localVariable.name} = ${value}`,
        { kind: 'assignment', names: localVariable.name, value }
      )]
    })
  })
}

/**
 * Builds one entry for the initial value of every static field that exists when the program starts. Their
 * declarations set them before `main` runs, so the steps never show these writes; the entries name the
 * declaration's line instead of the first executed line, which did not write them.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - The first processed trace state.
 * @returns Initial static-field entries, before the entries of the first step.
 */
function buildInitialStaticFieldEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState
): FilteredHistoryEntry[] {
  if (!options.showFieldAssignments) return []

  // The statics of JDK classes are left out, as in `buildStaticFieldEntries`.
  return state.loadedClassesBeforeExecution
    .filter(loadedClass => !loadedClass.isHeapTraversalStop)
    .flatMap((loadedClass, loadedClassIndex) =>
      loadedClass.staticFields.map((staticField, staticFieldIndex) => {
        const value = options.formatter.formatValue(staticField.value, state.heapBeforeExecution, staticField.type, 0)
        return {
          ...createEntry(
            `initial:static:${loadedClassIndex}:${staticFieldIndex}:${staticField.name}`,
            'static-field',
            `${getDisplayClassName(loadedClass.class)}.${staticField.name} = ${value}`,
            { kind: 'assignment', names: getStaticFieldTargets(loadedClass.class, staticField.name), value }
          ),
          location: options.getStaticFieldDeclaration(loadedClass.class, staticField.name)
        }
      })
    )
}

/**
 * Builds changed static-field entries for a processed trace state.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state to convert.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @returns Visible static-field entries.
 */
function buildStaticFieldEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number
): FilteredHistoryEntry[] {
  if (!options.showFieldAssignments) return []

  // The statics of JDK classes (heap traversal stops, such as `java.util.Properties`) can change inside the JDK
  // while the program calls it. The program does not write them itself, so listing them would only add noise.
  return state.loadedClassesAfterExecution
    .filter(loadedClass => !loadedClass.isHeapTraversalStop)
    .flatMap((loadedClass, loadedClassIndex) =>
      loadedClass.staticFields.flatMap((staticField, staticFieldIndex) => {
        if (!staticField.changed) return []

        const value = options.formatter.formatValue(
          staticField.value,
          state.heapAfterExecution,
          staticField.type,
          traceIndex
        )
        return [createEntry(
          `state:${state.stateIndex}:static:${loadedClassIndex}:${staticFieldIndex}:${staticField.name}`,
          'static-field',
          `${getDisplayClassName(loadedClass.class)}.${staticField.name} = ${value}`,
          {
            kind: 'assignment',
            names: getStaticFieldTargets(loadedClass.class, staticField.name),
            value
          }
        )]
      })
    )
}

/**
 * Builds changed object-field and array-element entries for a processed trace
 * state. The internal array that holds a String's characters is skipped: the
 * program never writes it, and the String's own entry already shows its value.
 * Heap items that the backend kept although nothing refers to them (`faked`,
 * right after a method returned) are included: their fields and elements count
 * as changed only when the returning method changed them, as the one-line
 * constructor `Node(int v) { this.value = v; }` does.
 * The fields of an object that a constructor call in this state creates hold
 * the default values that Java sets before the constructor runs. They are
 * listed only with `showObjectInitialization`, one level deeper as init steps,
 * as array init steps are; otherwise the constructor's call entry already
 * shows the new object.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state to convert.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @returns Visible heap entries.
 */
function buildHeapEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number
): FilteredHistoryEntry[] {
  const stringBackingArrayIds = new Set<number>()
  for (const heapItem of state.heapAfterExecution.values()) {
    if (heapItem.kind === 'HeapString' && heapItem.charArr.value.kind === 'ReferenceVal') {
      stringBackingArrayIds.add(heapItem.charArr.value.reference)
    }
  }

  const createdObjectId = getConstructedObjectId(state)
  return [...state.heapAfterExecution.values()].flatMap(heapItem => {
    if (heapItem.kind === 'HeapObject') {
      if (!options.showFieldAssignments) return []
      // An existing object: its changed fields are writes of the program.
      if (heapItem.id !== createdObjectId) return buildObjectFieldEntries(options, state, traceIndex, heapItem)
      // A new object: its fields hold Java's default values, which only "Show Object Init Steps" lists.
      return options.showObjectInitialization ? buildObjectFieldEntries(options, state, traceIndex, heapItem, 1) : []
    }
    // Array elements do not depend on "Show Field Assignments", which is about object fields;
    // the default values of a new array have their own checkbox (see `buildArrayElementEntries`).
    if (heapItem.kind === 'HeapArray') {
      if (stringBackingArrayIds.has(heapItem.id)) return []
      return buildArrayElementEntries(options, state, traceIndex, heapItem)
    }
    return []
  })
}

/**
 * Builds changed field entries for one heap object.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state containing the object.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @param heapObject - Heap object whose fields should be converted.
 * @param extraIndent - Extra indent level, 1 for the default values of a new object.
 * @returns Visible object-field entries.
 */
function buildObjectFieldEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number,
  heapObject: Extract<HeapItem, { kind: 'HeapObject' }>,
  extraIndent = 0
): FilteredHistoryEntry[] {
  return heapObject.fields.flatMap((field, fieldIndex) => {
    // Change detection in `Trace.ts` compares the exact values, so a field marked as changed is a real write, also
    // when its shortened display text stays the same, as for two doubles that start with `0.300000`.
    if (!field.changed) return []

    const value = options.formatter.formatValue(field.value, state.heapAfterExecution, field.type, traceIndex)
    return [createEntry(
      `state:${state.stateIndex}:object:${heapObject.id}:${fieldIndex}:${field.name}`,
      'object-field',
      `${options.lookup.getDisplayName(heapObject.id, state)}.${field.name} = ${value}`,
      {
        kind: 'assignment',
        names: options.lookup.getObjectFieldTargets(heapObject, field.name, state),
        value
      },
      false,
      extraIndent
    )]
  })
}

/**
 * Builds changed element entries for one heap array.
 *
 * @param options - Shared dataset construction dependencies.
 * @param state - Processed trace state containing the array.
 * @param traceIndex - Zero-based index of the state in the processed trace.
 * @param heapArray - Heap array whose elements should be converted.
 * @returns Visible array-element entries.
 */
function buildArrayElementEntries (
  options: HistoryDatasetOptions,
  state: ProcessedTraceState,
  traceIndex: number,
  heapArray: Extract<HeapItem, { kind: 'HeapArray' }>
): FilteredHistoryEntry[] {
  const displayName = options.lookup.getDisplayName(heapArray.id, state)
  // Every element of a new array counts as changed, because it got its first value (a default or an initializer
  // such as `{1, 2, 3}`). These entries describe the creation, not separate writes, so they are listed only with
  // "Show Array Init Steps", indented one level below the step that creates the array.
  const arrayInitialization = isArrayInitialization(state, heapArray.id)
  if (!options.showArrayInitialization && arrayInitialization) return []

  return heapArray.elements.flatMap((element, elementIndex) => {
    if (!element.changed) return []

    const value = options.formatter.formatValue(element.value, state.heapAfterExecution, element.type, traceIndex)
    return [createEntry(
      `state:${state.stateIndex}:array:${heapArray.id}:${elementIndex}:${element.index}`,
      'array-element',
      `${displayName}[${element.index}] = ${value}`,
      {
        kind: 'assignment',
        names: options.lookup.getArrayElementTargets(heapArray.id, element.index, state),
        value
      },
      false,
      arrayInitialization ? 1 : 0
    )]
  })
}

/**
 * Selects the icon category for a method call.
 *
 * @param methodName - Runtime name of the called method.
 * @returns Icon category for a constructor, static initializer, or regular call.
 */
function getCallIcon (methodName: string | undefined): HistoryEntryIcon {
  if (methodName === '<init>') return 'constructor'
  if (methodName === '<clinit>') return 'static-initializer'
  return 'call'
}

/**
 * Builds the set of prepared entries that match the active DSL filter.
 *
 * @param states - Pre-filtered Event History View state groups.
 * @param filter - Active parsed DSL filter.
 * @returns Entry references that the template should highlight.
 */
export function findHighlightedHistoryEntries (
  states: readonly FilteredHistoryState[],
  filter: DslFilter | null
): ReadonlySet<FilteredHistoryEntry> {
  const highlightedEntries = new Set<FilteredHistoryEntry>()
  // An empty query, or empty quotes (`""`), highlights nothing.
  if (!filter || filter.kind === 'inactive') return highlightedEntries

  const matchesEntry = createHistoryEntryMatcher(filter)
  states.forEach(state => {
    state.entries.forEach(entry => {
      if (matchesEntry(entry)) highlightedEntries.add(entry)
    })
  })

  return highlightedEntries
}

/**
 * Creates the entry predicate used to rebuild the highlight set for one parsed
 * filter.
 *
 * @param filter - Active assignment, call, or source filter.
 * @returns Predicate that accepts matching prepared history entries.
 */
function createHistoryEntryMatcher (
  filter: AssignmentDslFilter | CallDslFilter | SourceDslFilter
): (entry: FilteredHistoryEntry) => boolean {
  // Source rows exist only for matching states (see addSourceLineMatches), so every one is a match.
  if (filter.kind === 'source') {
    return entry => entry.match.kind === 'source'
  }
  if (filter.kind === 'call') {
    return entry => entry.match.kind === 'call' && entry.match.methodName === filter.methodName
  }

  const namesMatch = createAssignmentNameMatcher(filter.target)
  return entry => {
    if (entry.match.kind !== 'assignment') return false
    const names = Array.isArray(entry.match.names) ? entry.match.names : [entry.match.names]
    return namesMatch(names) &&
      (filter.targetValue === '*' || entry.match.value === filter.targetValue)
  }
}

/**
 * Creates one render-ready Event History View entry with shared navigation and
 * indentation metadata.
 *
 * @param key - Stable identifier for highlighting and Vue rendering, e.g. `state:3:local:0:1:i`.
 *   Not a shared trace identifier: the list positions in the key keep two fields with the same
 *   name (a subclass hiding a field of its superclass) apart, which an object field identifier cannot.
 * @param icon - Visual category rendered for the entry.
 * @param text - Preformatted entry text.
 * @param match - Lookup metadata used when rebuilding the highlight set.
 * @param isCall - Whether call-specific indentation applies.
 * @param extraIndent - Additional indentation levels.
 * @returns A render-ready history entry.
 */
function createEntry (
  key: string,
  icon: HistoryEntryIcon,
  text: string,
  match: HistoryEntryMatch,
  isCall = false,
  extraIndent = 0
): FilteredHistoryEntry {
  return { key, icon, text, match, isCall, extraIndent }
}

/**
 * Detects whether executing a trace state pushed a stack frame.
 *
 * @param trace - Complete processed trace.
 * @param traceIndex - Zero-based processed-trace index to inspect.
 * @returns `true` when the post-execution stack is deeper than the pre-execution stack.
 */
function isMethodCall (trace: readonly ProcessedTraceState[], traceIndex: number): boolean {
  const executedLine = trace[traceIndex]
  return executedLine.stackAfterExecution.length > executedLine.stackBeforeExecution.length
}

/**
 * Checks whether the top stack frame is shown by the shown-method filters.
 *
 * @param stack - Post-execution call stack to inspect.
 * @param isShownMethod - Shown-method filter lookup callback using class and signature.
 * @returns `true` for an empty stack or a shown top frame.
 */
function isTopStackFrameShown (
  stack: readonly StackFrame[],
  isShownMethod: HistoryDatasetOptions['isShownMethod']
): boolean {
  // Without a frame (before `main` starts or after it ends) there is no method that could be hidden.
  if (stack.length === 0) return true
  const frame = stack.at(-1)!
  return isShownMethod(frame.class, frame.displaySignature)
}

/**
 * Checks whether an array first appears in the processed trace at an entry.
 *
 * @param state - Processed trace state to inspect.
 * @param heapObjectId - Heap object ID of the array.
 * @returns `true` when the pre-execution heap lacks the array.
 */
function isArrayInitialization (
  state: ProcessedTraceState,
  heapObjectId: number
): boolean {
  // An array that did not exist before this step was created in it.
  return !state.heapBeforeExecution.has(heapObjectId)
}

/**
 * Creates the cached heap-alias lookup used by Event History View target matching
 * and display-name selection.
 *
 * @returns Lookup operations sharing one clearable alias-index cache.
 */
export function createHistoryLookup (): HistoryLookup {
  const heapAliasIndexes = new Map<number, HeapAliasIndex>()
  const heapAliasIndexesBeforeExecution = new Map<number, HeapAliasIndex>()

  /**
   * Retrieves the alias index of a state's stack and heap after or before
   * execution, building and caching it on first access.
   *
   * @param state - Processed trace state that defines the stack and heap graph.
   * @param beforeExecution - Whether to index the state before execution instead of after it.
   * @returns The alias index of the requested side of the state.
   */
  function getAliasIndex (state: ProcessedTraceState, beforeExecution: boolean): HeapAliasIndex {
    const cache = beforeExecution ? heapAliasIndexesBeforeExecution : heapAliasIndexes
    let aliasIndex = cache.get(state.stateIndex)
    if (!aliasIndex) {
      aliasIndex = beforeExecution
        ? buildHeapAliasIndex(state.stackBeforeExecution, state.heapBeforeExecution, {
          loadedClasses: state.loadedClassesBeforeExecution
        })
        : buildHeapAliasIndex(state.stackAfterExecution, state.heapAfterExecution, {
          loadedClasses: state.loadedClassesAfterExecution
        })
      cache.set(state.stateIndex, aliasIndex)
    }
    return aliasIndex
  }

  /**
   * Finds the aliases for a heap item after execution. When nothing refers to
   * the item after execution, as for an object right after its constructor
   * returned but before it is stored in a variable, the aliases before
   * execution are used, for example `this` inside the constructor.
   *
   * @param heapObjectId - ID of the heap item whose aliases are requested.
   * @param state - Processed trace state that defines the stack and heap graph.
   * @returns Known source-level paths to the heap item, or an empty array, and
   *   whether they come from the state before execution.
   */
  function findHeapAliases (
    heapObjectId: number,
    state: ProcessedTraceState
  ): { aliases: readonly string[], beforeExecution: boolean } {
    const aliases = getAliasIndex(state, false).get(heapObjectId)
    if (aliases && aliases.length > 0) return { aliases, beforeExecution: false }
    return { aliases: getAliasIndex(state, true).get(heapObjectId) ?? [], beforeExecution: true }
  }

  /**
   * Retrieves aliases for a heap item, see `findHeapAliases`.
   *
   * @param heapObjectId - ID of the heap item whose aliases are requested.
   * @param state - Processed trace state that defines the stack and heap graph.
   * @returns Known source-level paths to the heap item, or an empty array.
   */
  function getHeapAliases (heapObjectId: number, state: ProcessedTraceState): readonly string[] {
    return findHeapAliases(heapObjectId, state).aliases
  }

  /**
   * Builds DSL targets for a changed array element from every known alias of
   * the containing array.
   *
   * @param heapObjectId - Heap object ID of the containing array.
   * @param elementIndex - Zero-based index of the changed element.
   * @param state - Processed trace state in which aliases are resolved.
   * @returns Canonical array-element targets accepted by the filter.
   */
  function getArrayElementTargets (
    heapObjectId: number,
    elementIndex: number,
    state: ProcessedTraceState
  ): string[] {
    return getHeapAliases(heapObjectId, state)
      .map(name => `${name}[${elementIndex}]`)
  }

  /**
   * Builds every supported DSL target for a changed object field.
   *
   * @param heapItem - Heap item containing the changed field.
   * @param fieldName - Name of the changed field.
   * @param state - Processed trace state in which aliases are resolved.
   * @returns Deduplicated canonical field targets accepted by the filter.
   */
  function getObjectFieldTargets (
    heapItem: HeapItem,
    fieldName: string,
    state: ProcessedTraceState
  ): string[] {
    // A user can name a field in three ways: through a variable (`n.value`), through its class for any object of
    // that class (`Node.value`), or as `this<Node>.value` for writes through `this` inside the class, such as in a
    // constructor. Each entry lists all names that apply, so any of them finds it.
    const { aliases, beforeExecution } = findHeapAliases(heapItem.id, state)
    const receiverTargets = aliases.map(name => `${name}.${fieldName}`)
    const classTargets = getClassNames(heapItem.type)
      .map(name => `${name}.${fieldName}`)
    // `this` belongs to the same stack as the aliases.
    const stack = beforeExecution ? state.stackBeforeExecution : state.stackAfterExecution
    const thisReference = stack.at(-1)?.this
    const typedThisTargets = thisReference?.kind === 'ReferenceVal' && thisReference.reference === heapItem.id
      ? getClassNames(heapItem.type).map(name => `this<${name}>.${fieldName}`)
      : []

    return [...new Set([...receiverTargets, ...classTargets, ...typedThisTargets])]
  }

  /**
   * Selects the shortest known source-level alias for a heap item.
   *
   * @param heapObjectId - ID of the heap item to name.
   * @param state - Processed trace state in which aliases are resolved.
   * @returns The shortest alias, or `Unknown` when no alias is available.
   */
  function getDisplayName (heapObjectId: number, state: ProcessedTraceState): string {
    const names = getHeapAliases(heapObjectId, state)
    // An object that no variable refers to, before or after the step, has no name the program uses.
    if (names.length === 0) return 'Unknown'
    // The shortest path is the easiest to read, for example `node` rather than `list.head.next`.
    return names.reduce((shortest, name) => name.length < shortest.length ? name : shortest)
  }

  return {
    clear: () => {
      heapAliasIndexes.clear()
      heapAliasIndexesBeforeExecution.clear()
    },
    getArrayElementTargets,
    getDisplayName,
    getObjectFieldTargets
  }
}
