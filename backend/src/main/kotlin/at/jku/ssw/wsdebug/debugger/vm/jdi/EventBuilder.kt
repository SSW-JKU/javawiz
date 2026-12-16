package at.jku.ssw.wsdebug.debugger.vm.jdi

import at.jku.ssw.wsdebug.compilation.JAVAWIZ_STANDARD_INPUT_FIELD
import at.jku.ssw.wsdebug.debugger.recording.*
import at.jku.ssw.wsdebug.debugger.recording.stream.*
import at.jku.ssw.wsdebug.outerClassMatchesOuterClassPattern
import com.sun.jdi.AbsentInformationException
import com.sun.jdi.Method
import com.sun.jdi.ObjectReference
import com.sun.jdi.ReferenceType
import com.sun.jdi.event.LocatableEvent

fun buildTraceState(
    event: LocatableEvent,
    fileUri: String,
    lineNumber: Int,
    conditionValues: Map<Int, Set<ConditionValue>>,
    arrayAccessValues: Map<Int, Set<ArrayAccessValue>>,
    streamVisualizationData: MarbleDiagramDataCollection,
    output: String,
    error: String,
    input: String,
    loadedClassClassifications: Map<ReferenceType, LoadedClassClassification>,
    inputBufferInfo: InputBufferInfo,
    excludeFromSteppingPatterns: List<String>,
    latestSingleStepStartTime: Long,
    stepProcessingTime: Long,
    timeSinceLastStep: Long,
    heap: TracedHeap,
    keptObjects: Collection<ObjectReference>
): TraceState {
    val classesWithCollectedFields = loadedClassClassifications
        .filterValues { it.hasCollectedFields }
        .keys

    val frameCount = event.thread().frameCount()
    val stackFrameToConditionValues: Map<com.sun.jdi.StackFrame, Set<ConditionValue>> = conditionValues
        .mapKeys { (stackDepth, _) -> event.thread().frame(stackDepth) }

    val stackFrameToArrayAccessValues: Map<com.sun.jdi.StackFrame, Set<ArrayAccessValue>> = arrayAccessValues
        .mapKeys { (stackDepth, _) -> event.thread().frame(stackDepth) }

    // JDI lists the innermost frame first. The trace lists `main` first, so a frame's index is its stack depth
    // and the current frame is the last one.
    val stackFrames = event.thread().frames()
        .map { frame ->
            buildStackItem(
                frame,
                heap,
                stackFrameToConditionValues[frame] ?: setOf(),
                stackFrameToArrayAccessValues[frame] ?: setOf(),
                excludeFromSteppingPatterns,
                classesWithCollectedFields
            )
        }
        .reversed()
    /** Creates the class entry; static fields are traced into [heap] only if [withStatics] is set. */
    fun loadedClass(clazz: ReferenceType, classification: LoadedClassClassification, withStatics: Boolean) = LoadedClass(
        clazz.name(),
        if (withStatics) {
            clazz
                // Only the fields this class declares: a static field inherited from a superclass or an interface
                // belongs to that class and is listed in that class's entry; allFields() would list it again here.
                // A JDK superclass gets an entry only while one of its own objects is in the heap (see below).
                .fields()
                // The standard input field belongs to JavaWiz's instrumentation, not to the user's program.
                .filter { field -> field.isStatic && !field.isSynthetic && field.name() != JAVAWIZ_STANDARD_INPUT_FIELD }
                .map { field -> createVar(field, heap, classesWithCollectedFields) }
        } else {
            emptyList()
        },
        classification.isHeapTraversalStop,
        classification.isJavaDataStructure,
        classification.hasCollectedFields
    )

    // Classes of the user's program always come first, with their static fields. Their statics are traced
    // before the next pass looks at the heap, so a data structure held only by a static field still counts.
    val programClasses = loadedClassClassifications.filterValues { it.hasCollectedFields && !it.isJavaDataStructure }
    val loadedClasses = programClasses
        .map { (clazz, classification) -> loadedClass(clazz, classification, withStatics = true) }
        .toMutableList()

    // Right after a method returns, its result has no variable yet: it is only on the JVM's operand stack, which
    // JDI cannot read. The caller passes the objects of the previous step as keptObjects so they stay visible for
    // this step. They are read again instead of copied, because the returning method may have changed them after
    // the previous step was recorded, for example in the last field initializer of a constructor.
    // Kept objects are marked as faked, which tells the frontend to show them although nothing refers to them.
    // String backing arrays are not marked: the Memory View shows them only in its detailed mode.
    val reachableIds = heap.keys.toSet()
    keptObjects.forEach { traceKeptObject(it, heap, classesWithCollectedFields) }
    val keptItems = heap.values.filter { it.id !in reachableIds }
    val keptBackingArrayIds = keptItems.filterIsInstance<HeapString>()
        .mapTo(HashSet()) { (it.charArr.value as ReferenceVal).reference }
    keptItems
        .filter { it.id !in keptBackingArrayIds }
        .forEach { heap[it.id] = it.copyAsFaked() }

    // All other classes (JDK classes, data structures) are only sent while one of their objects is in the heap.
    // Most data-structure classes are loaded at JVM start-up; sending all of them with their static fields in
    // every step would make each trace state several times larger without the program using any of them.
    // The heap types are taken once, so objects reached only through the statics traced here add no further classes.
    val typesInHeap = heap.values.mapTo(HashSet()) { it.type }
    loadedClasses += loadedClassClassifications
        .filter { (clazz, _) -> clazz !in programClasses && clazz.name() in typesInHeap }
        .map { (clazz, classification) -> loadedClass(clazz, classification, withStatics = classification.hasCollectedFields) }

    val traceState = TraceState(
        fileUri,
        lineNumber,
        stackFrames,
        heap.values.toMutableList(),
        loadedClasses,
        output.normalizeLineEndings(),
        error.normalizeLineEndings(),
        input.normalizeLineEndings(),
        inputBufferInfo.normalizeLineEndings(),
        stepProcessingTime,
        timeSinceLastStep,
        streamVisualizationData.snapshot()
    )

    return traceState
}

private fun String.normalizeLineEndings(): String =
    replace("\r\n", "\n").replace("\r", "\n")

private fun InputBufferInfo.normalizeLineEndings(): InputBufferInfo =
    copy(
        past = past.normalizeLineEndings(),
        future = future.normalizeLineEndings(),
        latestValue = latestValue.normalizeLineEndings(),
        latestMethod = latestMethod.normalizeLineEndings()
    )

private fun buildStackItem(
    frame: com.sun.jdi.StackFrame,
    heap: TracedHeap,
    conditionValues: Collection<ConditionValue>,
    arrayAccessValues: Collection<ArrayAccessValue>,
    excludeFromSteppingPatterns: List<String>,
    classesWithCollectedFields: Collection<ReferenceType>
): StackFrame {
    val loc = frame.location()
    val methodRef = loc.method()
    val declaringTypeName = loc.declaringType().name()
    val isInternal = declaringTypeName.outerClassMatchesOuterClassPattern(excludeFromSteppingPatterns)

    val line = loc.lineNumber()
    val clazz = declaringTypeName
    val method = methodRef.name()
    val signature = methodRef.signature()
    val displaySignature = buildDisplaySignature(methodRef)
    val genericSignature = methodRef.genericSignature()
    val localVariables = mutableListOf<Var>()
    if (!isInternal) {
        try {
            localVariables += frame.visibleVariables().map { createVar(frame, it, heap, classesWithCollectedFields) }
        } catch (ex: Exception) {
            // Could happen if no local variable information is available / if the method is native.
            // For example, this is the case (or has at least been the case in one test case) if the
            // .toString() method is called implicitly instead of explicitly.
            println("- Could not read local variables of $frame due to $ex")
            // In this case, assume we have no local variables
        }
    }
    val thisVar = frame.thisObject()?.let { createThisVar(declaringTypeName, it, heap, classesWithCollectedFields) }

    return StackFrame(
        line,
        clazz,
        method,
        signature,
        displaySignature,
        genericSignature,
        localVariables,
        conditionValues,
        arrayAccessValues,
        thisVar?.value as ReferenceVal?,
        isInternal
    )
}

private fun buildDisplaySignature(method: Method): String {
    try {
        val s = "${removePackageOrOuterClass(method.returnTypeName())} ${method.name()} (${
            method.arguments().joinToString(", ") { "${removePackageOrOuterClass(it.typeName())} ${it.name()}" }
        })"
        return s
    } catch (e: AbsentInformationException) {
        return method.signature()
    }
}

private fun removePackageOrOuterClass(typeName: String): String {
    val idx = maxOf(typeName.lastIndexOf('$'), typeName.lastIndexOf('.'))
    return typeName.substring(idx + 1)
}
