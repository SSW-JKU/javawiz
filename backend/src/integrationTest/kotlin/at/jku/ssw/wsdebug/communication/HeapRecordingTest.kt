package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.debugger.recording.HeapItem
import at.jku.ssw.wsdebug.debugger.recording.HeapObject
import at.jku.ssw.wsdebug.debugger.recording.HeapString
import at.jku.ssw.wsdebug.debugger.recording.PrimitiveVal
import at.jku.ssw.wsdebug.debugger.recording.ReferenceVal
import at.jku.ssw.wsdebug.debugger.recording.TraceState
import at.jku.ssw.wsdebug.debugger.vm.VirtualMachine.Companion.INTERNAL_CLASS_PATTERNS
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks which classes, objects, and fields the backend records, including objects that stay visible right
 * after a method or constructor returns and the classes of Java's data structures.
 */
internal class HeapRecordingTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNoTraceIn(testFlags: TestFlags) {
        val directoryPath = "$MULTI_FILE_HANDLING/NoTraceIn"
        val classNames = listOf("NoTraceIn.java", "inout/In.java", "SomethIn.java")
        val classContents = classNames.map { name ->
            createFilePathAndContent(directoryPath, name)
        }


        val compileResponse = requestCompile(classContents, vscExtensionActive = true)

        assert(compileResponse is CompileSuccessResponse)

        val stepRequest1 = StepOver(1)
        request(stepRequest1)

        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)
        val states = (inputResponse1 as InputResponse).data?.traceStates
        assertNotEquals(null, states)
        states!!.forEach { state ->
            assert(state.stack.size < 3) { "entered wrong method" }
        }

        val endRequest = RunToEnd()
        val endResponse = request(endRequest)

        (endResponse as StepResultResponse).data.traceStates.forEach { state ->
            state.loadedClasses.forEach { cls ->
                assert(listOf("SomethIn", "NoTraceIn").contains(cls.`class`)) {
                    "unexpected loaded class ${cls.`class`}"
                }
            }
        }

    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testInternalClassPatterns(testFlags: TestFlags) {
        val response = fullTrace(
            listOf(createFilePathAndContent("$MULTI_FILE_HANDLING/InternalClassPatterns", "InternalClassPatterns.java")), false, false,
            INTERNAL_CLASS_PATTERNS + listOf("Internal"),
            testFlags = testFlags
        )
        response.forEach { st ->
            st.heap.filterIsInstance<HeapObject>().flatMap { it.fields }.forEach { assertNotEquals(it.name, "i") }
        }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testLoadedClassClassificationControlsFieldCollection(testFlags: TestFlags) {
        val source = """
            class Ordinary { static int ordinaryStatic = 1; int value = 1; }
            class Stopped { static int stoppedStatic = 2; int hidden = 2; }
            class DataStructure { static int dataStructureStatic = 3; Ordinary child = new Ordinary(); }

            public class Classification {
                public static void main(String[] args) {
                    Ordinary ordinary = new Ordinary();
                    Stopped stopped = new Stopped();
                    DataStructure dataStructure = new DataStructure();
                    System.out.println(ordinary.value + stopped.hidden + dataStructure.child.value);
                }
            }
        """.trimIndent()
        val trace = fullTrace(
            classContents = listOf(FilepathAndContent("Classification.java", source)),
            vscExtensionActive = true,
            checkAst = false,
            internalClassPatterns = emptyList(),
            testFlags = testFlags,
            heapTraversalStopPatterns = listOf("Stopped", "DataStructure"),
            dataStructurePatterns = listOf("DataStructure")
        )
        val state = trace.first { current ->
            current.heap.filterIsInstance<HeapObject>().map { it.type }.containsAll(
                listOf("Ordinary", "Stopped", "DataStructure")
            )
        }

        val ordinaryClass = state.loadedClasses.single { it.`class` == "Ordinary" }
        assertFalse(ordinaryClass.isHeapTraversalStop)
        assertFalse(ordinaryClass.isJavaDataStructure)
        assertTrue(ordinaryClass.hasCollectedFields)
        assertEquals(listOf("ordinaryStatic"), ordinaryClass.staticFields.map { it.name })

        val stoppedClass = state.loadedClasses.single { it.`class` == "Stopped" }
        assertTrue(stoppedClass.isHeapTraversalStop)
        assertFalse(stoppedClass.isJavaDataStructure)
        assertFalse(stoppedClass.hasCollectedFields)
        assertTrue(stoppedClass.staticFields.isEmpty())

        val dataStructureClass = state.loadedClasses.single { it.`class` == "DataStructure" }
        assertTrue(dataStructureClass.isHeapTraversalStop)
        assertTrue(dataStructureClass.isJavaDataStructure)
        assertTrue(dataStructureClass.hasCollectedFields)
        assertEquals(listOf("dataStructureStatic"), dataStructureClass.staticFields.map { it.name })

        val objects = state.heap.filterIsInstance<HeapObject>().associateBy { it.type }
        assertEquals(listOf("value"), objects.getValue("Ordinary").fields.map { it.name })
        assertTrue(objects.getValue("Stopped").fields.isEmpty())
        assertEquals(listOf("child"), objects.getValue("DataStructure").fields.map { it.name })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStaticFieldsBelongToTheirDeclaringClass(testFlags: TestFlags) {
        val source = """
            interface Limits { int MAX = 3; }
            class A { static int staticFieldOfA; }
            class B extends A implements Limits { static int staticFieldOfB = 1; }
            class C extends A { static int staticFieldOfA = 2; }

            public class Statics {
                public static void main(String[] args) {
                    A a = new A();
                    B b = new B();
                    C c = new C();
                    System.out.println(a.hashCode() + b.hashCode() + c.hashCode());
                }
            }
        """
        val trace = fullTraceWithDefaultPatterns("Statics", source, testFlags)
        val state = trace.last { current -> current.loadedClasses.any { it.`class` == "C" } }

        // Each static field belongs to the class that declares it; a subclass or an implementing class
        // does not list it again.
        val staticFieldNames = listOf("A", "Limits", "B", "C").associateWith { className ->
            state.loadedClasses.single { it.`class` == className }.staticFields.map { it.name }
        }
        assertEquals(
            mapOf(
                "A" to listOf("staticFieldOfA"),
                "Limits" to listOf("MAX"),
                "B" to listOf("staticFieldOfB"),
                "C" to listOf("staticFieldOfA")
            ),
            staticFieldNames
        )
        // C's own field hides A's field of the same name.
        assertEquals(PrimitiveVal("2"), state.loadedClasses.single { it.`class` == "C" }.staticFields.single().value)
    }

    /**
     * Returns the first state with a faked heap item that matches [predicate]. Right after a method or constructor
     * returns, the returned object has no variable yet, so the backend keeps it visible as a faked object.
     */
    private fun firstStateWithFaked(trace: List<TraceState>, predicate: (HeapItem) -> Boolean): TraceState =
        trace.first { state -> state.heap.any { it.faked && predicate(it) } }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testObjectsKeptAfterImplicitConstructorShowCurrentValues(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "H1", """
            public class H1 {
                String name;
                int hp = 100;
                int strength = 1;

                public static void main(String[] args) {
                    H1 hero = new H1();
                }
            }
        """, testFlags
        )
        val hero = firstStateWithFaked(trace) { it.type == "H1" }.heap.filterIsInstance<HeapObject>().single { it.type == "H1" }

        assertTrue(hero.faked)
        assertEquals(PrimitiveVal("100"), hero.fieldValue("hp"))
        assertEquals(PrimitiveVal("1"), hero.fieldValue("strength"))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testObjectsKeptAfterSingleLineMethodShowCurrentValues(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "Factory", """
            public class Factory {
                static class Box { int v; }
                static Box make() { Box b = new Box(); b.v = 7; return b; }

                public static void main(String[] args) {
                    Box box = make();
                }
            }
        """, testFlags
        )
        // Box is faked twice: after its constructor returns into make(), and after make() returns into main().
        val afterMake = trace.single { state -> state.stack.size == 1 && state.heap.any { it.faked && it.type == "Factory\$Box" } }
        val box = afterMake.heap.filterIsInstance<HeapObject>().single { it.type == "Factory\$Box" }

        assertTrue(box.faked)
        assertEquals(PrimitiveVal("7"), box.fieldValue("v"))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testObjectsCreatedByLastFieldInitializerAreKept(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "Holder", """
            public class Holder {
                int n = 1;
                java.util.List<String> items = new java.util.ArrayList<>();

                public static void main(String[] args) {
                    Holder holder = new Holder();
                }
            }
        """, testFlags
        )
        val state = firstStateWithFaked(trace) { it.type == "Holder" }
        val holder = state.heap.filterIsInstance<HeapObject>().single { it.type == "Holder" }
        val items = state.heap.filterIsInstance<HeapObject>().single { it.type == "java.util.ArrayList" }

        assertTrue(holder.faked)
        assertTrue(items.faked)
        assertEquals(ReferenceVal(items.id), holder.fieldValue("items"))
        assertTrue(state.loadedClasses.any { it.`class` == "java.util.ArrayList" })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testObjectsReferencedByKeptObjectsAreKept(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "People", """
            public class People {
                static class Hobby { String name; int hours; }
                static class Person { int age; Hobby hobby; }

                static Person make() {
                    Person p = new Person();
                    p.hobby = new Hobby();
                    p.hobby.name = "Chess";
                    p.age = 42; p.hobby.hours = 3; return p;
                }

                public static void main(String[] args) {
                    Person person = make();
                }
            }
        """, testFlags
        )
        // Person is also faked while its constructor returns into make(); the step after make() has only main().
        val state = trace.single { state -> state.stack.size == 1 && state.heap.any { it.faked && it.type == "People\$Person" } }
        val objects = state.heap.filterIsInstance<HeapObject>()
        val person = objects.single { it.type == "People\$Person" }
        val hobby = objects.single { it.type == "People\$Hobby" }
        val name = state.heap.filterIsInstance<HeapString>().single { it.string == "Chess" }

        assertTrue(person.faked)
        assertTrue(hobby.faked)
        assertTrue(name.faked)
        assertEquals(PrimitiveVal("42"), person.fieldValue("age"))
        assertEquals(ReferenceVal(hobby.id), person.fieldValue("hobby"))
        assertEquals(PrimitiveVal("3"), hobby.fieldValue("hours"))
        assertEquals(ReferenceVal(name.id), hobby.fieldValue("name"))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStringsKeptAfterReturnKeepTheirBackingArray(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "Names", """
            public class Names {
                static String name() {
                    String result = "A1";
                    return result;
                }

                public static void main(String[] args) {
                    String s = name();
                }
            }
        """, testFlags
        )
        val state = firstStateWithFaked(trace) { it is HeapString && it.string == "A1" }
        val string = state.heap.filterIsInstance<HeapString>().single { it.string == "A1" }
        val backingArrayId = (string.charArr.value as ReferenceVal).reference

        assertTrue(string.faked)
        assertFalse(state.heap.single { it.id == backingArrayId }.faked)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testDefaultDataStructureClassesCollectAtomicAndListFields(testFlags: TestFlags) {
        val source = """
            import java.util.ArrayList;
            import java.util.concurrent.atomic.*;

            public class Defaults {
                public static void main(String[] args) {
                    AtomicInteger i = new AtomicInteger(5);
                    AtomicLong l = new AtomicLong(6);
                    AtomicBoolean b = new AtomicBoolean(true);
                    AtomicReference<String> r = new AtomicReference<>("x");
                    ArrayList<Integer> list = new ArrayList<>();
                    list.add(1);
                    System.out.println(i.get() + l.get() + list.size() + r.get() + b.get());
                }
            }
        """.trimIndent()
        // All patterns null: the backend defaults apply, exactly as the browser and IntelliJ request them.
        val trace = fullTrace(
            classContents = listOf(FilepathAndContent("Defaults.java", source)),
            checkAst = false,
            internalClassPatterns = null,
            testFlags = testFlags,
            heapTraversalStopPatterns = null,
            dataStructurePatterns = null
        )
        val atomicTypes = listOf("AtomicInteger", "AtomicLong", "AtomicBoolean", "AtomicReference")
            .map { "java.util.concurrent.atomic.$it" }
        val state = trace.first { current ->
            current.heap.filterIsInstance<HeapObject>().map { it.type }.containsAll(atomicTypes + "java.util.ArrayList")
        }
        val objects = state.heap.filterIsInstance<HeapObject>().associateBy { it.type }

        atomicTypes.forEach { type ->
            assertTrue(objects.getValue(type).fields.any { it.name == "value" }) { "$type has no collected value field" }
        }
        val atomicIntegerValue = objects.getValue("java.util.concurrent.atomic.AtomicInteger").fields.single { it.name == "value" }.value
        assertEquals(PrimitiveVal("5"), atomicIntegerValue)
        assertTrue(objects.getValue("java.util.ArrayList").fields.map { it.name }.containsAll(listOf("elementData", "size", "modCount")))
    }

    /** JW-799: data-structure classes without an object in the heap must not be recorded, because they bloat every trace state. */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testDataStructureClassesWithoutObjectsAreNotRecorded(testFlags: TestFlags) {
        val source = """
            public class Main {
                static class Node {
                    int val;
                    String name;
                    Node next;
                    Node(int val, String name) { this.val = val; this.name = name; }
                }
                static int counter = 0;
                public static void main(String[] args) {
                    Node head = null;
                    for (int i = 0; i < 3; i++) {
                        Node n = new Node(i, "node" + i);
                        n.next = head;
                        head = n;
                        counter++;
                    }
                    int sum = 0;
                    for (Node c = head; c != null; c = c.next) { sum += c.val; }
                    System.out.println(sum);
                }
            }
        """.trimIndent()
        // All patterns null: the backend defaults apply, exactly as the browser and IntelliJ request them.
        val trace = fullTrace(
            classContents = listOf(FilepathAndContent("Main.java", source)),
            checkAst = false,
            internalClassPatterns = null,
            testFlags = testFlags,
            heapTraversalStopPatterns = null,
            dataStructurePatterns = null
        )

        trace.forEachIndexed { index, state ->
            val dataStructureClasses = state.loadedClasses.filter { it.isJavaDataStructure }.map { it.`class` }
            assertTrue(dataStructureClasses.isEmpty()) {
                "state $index (line ${state.line}) records ${dataStructureClasses.size} unused data-structure classes: $dataStructureClasses"
            }
            val mainClass = state.loadedClasses.single { it.`class` == "Main" }
            assertEquals(listOf("counter"), mainClass.staticFields.map { it.name }) { "state $index (line ${state.line})" }
        }
    }

    /** JW-799: a data-structure class whose objects are in the heap keeps its entry, statics, and object fields. */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testUsedDataStructureClassesKeepTheirEntryStaticsAndFields(testFlags: TestFlags) {
        val source = """
            import java.util.*;

            public class Main {
                // Reached only through this static field, never through a local variable.
                static List<String> names = new ArrayList<>();
                public static void main(String[] args) {
                    Map<String, Integer> map = new HashMap<>();
                    names.add("a");
                    map.put("a", 1);
                    System.out.println(names.size() + map.size());
                }
            }
        """.trimIndent()
        // All patterns null: the backend defaults apply, exactly as the browser and IntelliJ request them.
        val trace = fullTrace(
            classContents = listOf(FilepathAndContent("Main.java", source)),
            checkAst = false,
            internalClassPatterns = null,
            testFlags = testFlags,
            heapTraversalStopPatterns = null,
            dataStructurePatterns = null
        )
        val state = trace.first { current ->
            current.heap.filterIsInstance<HeapObject>().map { it.type }.containsAll(listOf("java.util.ArrayList", "java.util.HashMap"))
        }

        listOf("java.util.ArrayList", "java.util.HashMap").forEach { className ->
            val loadedClass = state.loadedClasses.singleOrNull { it.`class` == className }
            assertNotNull(loadedClass) { "$className has no loaded-class entry although one of its objects is in the heap" }
            assertTrue(loadedClass!!.isJavaDataStructure) { className }
            assertTrue(loadedClass.hasCollectedFields) { className }
            assertTrue(loadedClass.staticFields.isNotEmpty()) { "$className has no recorded static fields" }
        }
        val arrayList = state.heap.filterIsInstance<HeapObject>().single { it.type == "java.util.ArrayList" }
        assertTrue(arrayList.fields.map { it.name }.containsAll(listOf("elementData", "size")))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testInternalClassPatternsInnerClasses(testFlags: TestFlags) {
        val response = fullTrace(
            listOf(
                createFilePathAndContent("$MULTI_FILE_HANDLING/InternalClassPatternsInnerClasses", "A.java"),
                createFilePathAndContent("$MULTI_FILE_HANDLING/InternalClassPatternsInnerClasses", "B.java")
            ),
            vscExtensionActive = true, checkAst = true,
            INTERNAL_CLASS_PATTERNS + listOf("B"),
            testFlags = testFlags
        )
        response.forEach { assert(!it.stack.last().`class`.contains(("$"))) }
    }
}
