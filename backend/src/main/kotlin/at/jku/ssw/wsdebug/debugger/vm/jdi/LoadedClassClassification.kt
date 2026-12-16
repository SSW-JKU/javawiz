package at.jku.ssw.wsdebug.debugger.vm.jdi

import at.jku.ssw.wsdebug.outerClassMatchesOuterClassPattern

/** Describes how one loaded class participates in heap collection and specialized views. */
data class LoadedClassClassification(
    /**
     * Whether the class matches a heap-traversal-stop pattern (by default the JDK packages such as `java.*`).
     * Objects of such a class are still recorded, but normally without their fields, so the heap traversal
     * does not descend into JDK internals. A data structure overrides this, see [hasCollectedFields].
     */
    val isHeapTraversalStop: Boolean,
    /**
     * Whether the class matches a data-structure pattern, for example `java.util.ArrayList`.
     * The fields of its objects are collected although it is usually also a traversal stop, so the
     * Memory View's data-structure details and the data-structure views can show its contents.
     * Its static fields are recorded only in steps where one of its objects is in the heap.
     */
    val isJavaDataStructure: Boolean,
    /**
     * Whether the fields of this class's objects are recorded: true for every class that is not a
     * traversal stop (normally the user's own classes) and for every data structure.
     * Example: a user class `Node` and `java.util.ArrayList` are `true`, `java.lang.Integer` is `false`.
     */
    val hasCollectedFields: Boolean
)

/**
 * Classifies a loaded class from the two independent pattern groups.
 *
 * Data structures deliberately override traversal stops so their fields remain available to specialized views.
 */
fun classifyLoadedClass(
    className: String,
    heapTraversalStopPatterns: List<String>,
    dataStructurePatterns: List<String>
): LoadedClassClassification {
    val isHeapTraversalStop = className.outerClassMatchesOuterClassPattern(heapTraversalStopPatterns)
    val isJavaDataStructure = className.outerClassMatchesOuterClassPattern(dataStructurePatterns)
    return LoadedClassClassification(
        isHeapTraversalStop,
        isJavaDataStructure,
        !isHeapTraversalStop || isJavaDataStructure
    )
}
