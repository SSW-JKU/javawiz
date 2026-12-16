package at.jku.ssw.wsdebug.debugger.vm.jdi

import at.jku.ssw.wsdebug.debugger.recording.*
import com.sun.jdi.*

/**
 * The heap items of one trace state, keyed by [ObjectReference.uniqueID], in the order they were recorded.
 *
 * [references] keeps the JDI reference each item was read from. JDI cannot find an object by its ID, so these
 * references are the only way to read the same objects again in a later step. A reference stays usable while the
 * program runs on; it only fails with [ObjectCollectedException] once its object has been garbage-collected.
 */
class TracedHeap : LinkedHashMap<Long, HeapItem>() {
    val references: MutableMap<Long, ObjectReference> = HashMap()
}

fun createVar(staticField: Field, heap: TracedHeap, classesWithCollectedFields: Collection<ReferenceType>): Var {
    return Var(staticField.name(), staticField.typeName(), staticField.declaringType().getValue(staticField).traceValue(heap, classesWithCollectedFields))
}

fun createVar(field: Field, value: Value?, heap: TracedHeap, classesWithCollectedFields: Collection<ReferenceType>): Var {
    return Var(field.name(), field.typeName(), value.traceValue(heap, classesWithCollectedFields))
}

fun createVar(
    frame: com.sun.jdi.StackFrame,
    variable: LocalVariable,
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): Var {
    return Var(variable.name(), variable.typeName(), frame.getValue(variable).traceValue(heap, classesWithCollectedFields))
}

fun createThisVar(
    typeName: String,
    thisObject: ObjectReference?,
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): Var {
    return Var("this", typeName, thisObject.traceValue(heap, classesWithCollectedFields))
}

/** Placed in [heap] before recursing into a heap object's fields to break reference cycles. */
private val CYCLE_GUARD = HeapObject(-1, "", true, listOf())

private fun Value?.traceValue(heap: TracedHeap, classesWithCollectedFields: Collection<ReferenceType>): Val {
    return when (this) {
        null -> NullVal()
        is PrimitiveValue -> PrimitiveVal(toString())
        is ObjectReference -> {
            // If we have a reference to a heap object that we have not yet recorded, we record it.
            if (!heap.containsKey(uniqueID())) {
                heap.references[uniqueID()] = this
                heap[uniqueID()] = CYCLE_GUARD
                heap[uniqueID()] = when (this) {
                    is StringReference -> toHeapString(heap, classesWithCollectedFields)
                    is ArrayReference  -> toHeapArray(heap, classesWithCollectedFields)
                    else               -> toHeapObject(heap, classesWithCollectedFields)
                }
            }
            ReferenceVal(uniqueID())
        }
        // Value is sealed to PrimitiveValue | ObjectReference in the JDI spec; this branch is unreachable.
        else -> throw IllegalArgumentException("$this is neither a primitive value nor an object reference")
    }
}

/**
 * Records [reference] and everything reachable from it in [heap], unless it is recorded already, with the values
 * the object has now.
 *
 * Unlike objects reached from variables, a kept object may have been garbage-collected since it was last seen,
 * because nothing in the program refers to it any more. Such an object no longer exists and is left out: reading
 * it throws [ObjectCollectedException], and the unfinished entries of this call are removed again.
 */
fun traceKeptObject(reference: ObjectReference, heap: TracedHeap, classesWithCollectedFields: Collection<ReferenceType>) {
    try {
        reference.traceValue(heap, classesWithCollectedFields)
    } catch (_: ObjectCollectedException) {
        heap.values.removeIf { it === CYCLE_GUARD }
        heap.references.keys.retainAll(heap.keys)
    }
}

private fun StringReference.toHeapString(
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): HeapString {
    val instanceFields = referenceType().allFields().filter { !it.isStatic && !it.isSynthetic }
    // index 0 is the internal `char[]` (or `byte[]` on JDK 9+) backing field of java.lang.String
    val charArrayField = getValues(instanceFields).entries.first()
    return HeapString(
        uniqueID(),
        referenceType().name(),
        false,
        value(),
        createVar(charArrayField.key, charArrayField.value, heap, classesWithCollectedFields)
    )
}

private fun ArrayReference.toHeapArray(
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): HeapArray {
    return HeapArray(
        uniqueID(),
        referenceType().name(),
        false,
        values.mapIndexed { index, value ->
            HeapArrayElementVar(
                uniqueID(),
                (referenceType() as ArrayType).componentType().name(),
                value.traceValue(heap, classesWithCollectedFields),
                index
            )
        }
    )
}

private fun ObjectReference.toHeapObject(
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): HeapObject {
    val fields = collectObjectFields(heap, classesWithCollectedFields)
    return HeapObject(uniqueID(), referenceType().name(), false, fields)
}

private fun ObjectReference.collectObjectFields(
    heap: TracedHeap,
    classesWithCollectedFields: Collection<ReferenceType>
): List<Var> {
    val classType = referenceType() as ClassType
    return when {
        classType.extendsClass("java.lang.Throwable") -> {
            val msgField = referenceType().fieldByName("detailMessage")
            val msgValue = msgField?.let { getValue(it) }
            if (msgValue != null) listOf(createVar(msgField, msgValue, heap, classesWithCollectedFields))
            else listOf()
        }
        classesWithCollectedFields.contains(referenceType()) -> {
            // println("Tracing values for $clazzName with reference ID ${uniqueID()}")
            getValues(referenceType().allFields().filter { !it.isStatic && !it.isSynthetic })
                .map { (field, value) -> createVar(field, value, heap, classesWithCollectedFields) }
        }
        else -> {
            // println("Not tracing values for $clazzName with reference ID ${uniqueID()} since it is not in the set of relevant classes")

            emptyList()
        }
    }
}

fun ClassType.extendsClass(name: String): Boolean {
    return name() == name || (superclass()?.extendsClass(name) ?: false)
}
