package at.jku.ssw.wsdebug.communication

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource
import org.junit.jupiter.params.provider.ValueSource

/**
 * Checks the step requests (Step over, Step into, Step out, Run to line, Run to end), their timing, and the
 * order of the stack frames in the trace.
 */
internal class SteppingTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testRunToLinePackageName(testFlags: TestFlags) {
        val vscExtensionActive = true
        val directoryPath = "$MISC/RunToLinePackageName"
        val classNames = listOf("package1/RunToLinePackageName.java", "package2/RunToLinePackageName.java")
        val classContents = classNames.map { name ->
            FilepathAndContent(
                name,
                getResourceAsReader("$directoryPath/Code/", name)?.readText() ?: error("file $name not found in $directoryPath")
            )
        }

        val response = requestCompile(classContents, vscExtensionActive)

        if (response !is CompileSuccessResponse) {
            error(if (response is CompileFailResponse) response.error else "could not compile for unknown reason")
        }
        val firstStates = response.data.firstStepResult.traceStates

        val line = 11
        val result = request(
            RunToLine(line, "package1.RunToLinePackageName")
        )
        if (result !is StepResultResponse) {
            error("could not trace")
        }

        val states = firstStates + result.data.traceStates

        val expectedLines = mutableListOf(
            9, 11, 12, 10, 11
        )

        assertLineNumbersEqual(states, expectedLines)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStepRequests(testFlags: TestFlags) {
        val directoryPath = "$MISC/StepRequests"
        val className = "StepRequests.java"

        val response = requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        if (response is CompileFailResponse) {
            error(response.error)
        }
        // val firstStates = (response as CompileSuccessResponse).data.firstStepResult.traceStates

        val requests = listOf(
            StepInto(),
            StepInto(),
            StepOver(1),
            StepOver(1),
            StepInto(),
            StepInto(),
            StepInto(),
            StepOver(2),
            StepOver(2),
            StepOver(2),
            StepInto(),
            StepInto(),
            StepInto(),
            StepOut(3),
            StepInto(),
            StepOut(2),
            RunToLine(5, "StepRequests"),
            StepOut(2),
            RunToEnd()
        )

        val responses = requests.map { request(it) }

        val actualOutputs = responses.filterIsInstance<StepResultResponse>().map { res ->
            res.data.traceStates.joinToString("") { traceState ->
                traceState.output
            }
        }

        println("actual outputs:")
        actualOutputs.forEachIndexed { idx, item ->
            println(item); println("-------$idx------")
        }

        val sep = "\n"
        val outputs = listOf(
            "Step ",
            "into$sep",
            "Step ",
            "over$sep",
            "Step ",
            "",
            "into$sep",
            "Step ",
            "...",
            "over$sep",
            "Step ",
            "",
            "into$sep",
            "Step ",
            "out${sep}",
            "Step Into${sep}Step ...",
            "out${sep}Run to ......",
            "line${sep}Step ",
            " out${sep}Run to ......end$sep"
        )

        // assertEquals(outputs.size, responses.size) { "wrong number of responses" }

        outputs.forEachIndexed { index, value -> assertEquals(value, actualOutputs[index]) { "evaluated outputs not equal at index $index" } }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun continuePreviousSteps(testFlags: TestFlags) {
        val directoryPath = "$INPUT/TwoReads"
        val className = "TwoReads.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val stepRequest1 = StepOver(1)
        val stepResponse1 = request(stepRequest1)
        assertEquals(1, (stepResponse1 as StepResultResponse).data.traceStates.size)
        assertEquals(4, stepResponse1.data.traceStates[0].line)

        // This input does not continue since previous step was fully handled
        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)
        assertNull((inputResponse1 as InputResponse).data)
        assertEquals(TaskKind.INPUT, inputResponse1.request.task)

        val stepRequest2 = RunToLine(999, className)
        val stepResponse2 = request(stepRequest2)
        assertEquals(1, (stepResponse2 as StepResultResponse).data.traceStates.size)
        assertEquals(5, stepResponse2.data.traceStates[0].line)

        // This input automatically continues since previous step was not fully handled
        val inputRequest2 = Input("2")
        val inputResponse2 = request(inputRequest2)
        assertNotNull((inputResponse2 as InputResponse).data)
        assertEquals(6, inputResponse2.data!!.traceStates[0].line)
        assertEquals(TaskKind.INPUT, inputResponse2.request.task)

        val stepRequest3 = StepInto()
        val stepResponse3 = request(stepRequest3)
        assertEquals(0, (stepResponse3 as StepResultResponse).data.traceStates.size)
        assertFalse(stepResponse3.data.isVMRunning)
    }

    // JW-675: a program that is silent for a second is not necessarily waiting for input. On JDK 27, the first
    // locale-dependent format runs for seconds under the debugger; a sleep is silent on every JDK.
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun runToEndThroughFirstFormat(testFlags: TestFlags) {
        assertRunsToEndWithoutInputWait("$INPUT/FirstFormat", "FirstFormat.java", "5.000000")
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun runToEndThroughLongCall(testFlags: TestFlags) {
        assertRunsToEndWithoutInputWait("$INPUT/LongCall", "LongCall.java", "after sleep")
    }

    private fun assertRunsToEndWithoutInputWait(directoryPath: String, className: String, expectedOutput: String) {
        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val result = (request(RunToEnd()) as StepResultResponse).data

        assertFalse(result.isWaitingForInput) { "a program that does not read input was reported as waiting for input" }
        assertFalse(result.isVMRunning)
        assertTrue(result.traceStates.joinToString("") { it.output }.contains(expectedOutput)) {
            "output does not contain '$expectedOutput'"
        }
    }

    // A step ends only when its target is reached, the program ends, or the program reads input, however long a call
    // runs. Each program sleeps 11 s, longer than the 10 s after which steps used to end early. Not parameterized
    // with the test flags, because each run takes about 12 s.
    @ParameterizedTest
    @ValueSource(strings = ["into", "over", "out", "line", "end"])
    fun slowCallDoesNotEndStepEarly(stepKind: String) {
        val compiled = requestCompile(listOf(createFilePathAndContent("$INPUT/SlowStep", "SlowStep.java")))
        assertEquals(3, (compiled as CompileSuccessResponse).data.firstStepResult.traceStates.last().line)

        val step = when (stepKind) {
            "into" -> StepInto()
            "over" -> StepOver(1)
            "out" -> StepOut(1) // from main, Step Out runs the program to its end
            "line" -> RunToLine(4, "SlowStep")
            else -> RunToEnd()
        }
        val result = (request(step) as StepResultResponse).data

        assertFalse(result.isWaitingForInput)
        if (stepKind == "out" || stepKind == "end") {
            assertFalse(result.isVMRunning) { "the program did not run to its end" }
            assertTrue(result.traceStates.joinToString("") { it.output }.contains("after sleep"))
        } else {
            assertEquals(4, result.traceStates.lastOrNull()?.line) { "the step ended before reaching the next line" }
        }
    }

    @Test
    fun slowStartDoesNotEndFirstStepEarly() {
        val compiled = requestCompile(listOf(createFilePathAndContent("$INPUT/SlowStart", "SlowStart.java")))

        val firstStep = (compiled as CompileSuccessResponse).data.firstStepResult
        assertFalse(firstStep.isWaitingForInput)
        assertEquals(11, firstStep.traceStates.lastOrNull()?.line) { "the first step ended before main started" }
    }

    /** The stack lists `main` first and the current (innermost) frame last, so a frame's index is its stack depth. */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStackListsMainFirst(testFlags: TestFlags) {
        val source = """
            public class Main {
                public static void main(String[] args) {
                    foo();
                }
                static void foo() {
                    bar();
                }
                static void bar() {
                    int x = 1;
                }
            }
        """.trimIndent()
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), testFlags = testFlags)
        val inBar = trace.first { state -> state.stack.any { it.method == "bar" } }
        assertEquals(listOf("main", "foo", "bar"), inBar.stack.map { it.method })
        assertEquals(9, inBar.stack.last().line, "the current frame is the last one")
    }

    /**
     * A constructor written in the source stops on the field initializers and instance initializer blocks of its
     * class, in source order and after `super(...)`, as on any other statement. A class without a constructor in the
     * source shows no steps inside its implicit constructor, so `new` takes one step there.
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testFieldInitializersAreStepsInExplicitConstructors(testFlags: TestFlags) {
        fun lines(source: String) = fullTrace(listOf(FilepathAndContent("HelloWorld.java", source.trimIndent())), testFlags = testFlags)

        // Default value, field initializers, constructor assignments, and an initializer that the constructor overwrites.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Node {
                        int a;
                        int b = 2;
                        int c;
                        int d = 4;
                        Node(int c) {
                            this.c = c;
                            this.d = 40;
                        }
                    }
                    public static void main(String[] args) {
                        Node n = new Node(3);
                    }
                }
                """
            ),
            mutableListOf(13, 7, 4, 6, 8, 9, 10, 13, 14)
        )

        // No constructor in the source: the implicit one stays hidden, initializers included.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Node {
                        int a;
                        int b = 2;
                        int d = 4;
                    }
                    public static void main(String[] args) {
                        Node n = new Node();
                    }
                }
                """
            ),
            mutableListOf(8, 8, 9)
        )

        // One-line constructor: its header, the initializer, then its body.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Node {
                        int b = 2;
                        int value;
                        Node(int value) { this.value = value; }
                    }
                    public static void main(String[] args) {
                        Node n = new Node(5);
                    }
                }
                """
            ),
            mutableListOf(8, 5, 3, 5, 8, 9)
        )

        // An initializer that calls a method, and an instance initializer block.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Node {
                        int b = twice(2);
                        int c;
                        { c = 7; }
                        Node() {
                            c = c + 1;
                        }
                        static int twice(int x) {
                            return 2 * x;
                        }
                    }
                    public static void main(String[] args) {
                        Node n = new Node();
                    }
                }
                """
            ),
            mutableListOf(14, 6, 3, 10, 3, 5, 7, 8, 14, 15)
        )

        // Inheritance: the subclass initializer runs after super(...) returns.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Node {
                        int value;
                        Node(int value) { this.value = value; }
                    }
                    static class Sub extends Node {
                        int extra = 2;
                        Sub(int v) { super(v); }
                    }
                    public static void main(String[] args) {
                        Sub s = new Sub(3);
                    }
                }
                """
            ),
            mutableListOf(11, 8, 4, 7, 8, 11, 12)
        )
    }

    /**
     * A class without a constructor in the source shows its implicit constructor when its superclasses, followed
     * through the classes of the program, lead to a constructor written in the source: a step on the class line (the
     * `super()` call), the superclass constructor, the field initializers, and the return (JW-935, JW-938). The other
     * implicit constructors stay hidden: chains of implicit constructors only, even with field initializers, and those
     * of classes extending `Object` or a JDK class, of enums, and of records.
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testImplicitConstructorsOfProgramSubclassesAreSteps(testFlags: TestFlags) {
        fun lines(source: String) = fullTrace(listOf(FilepathAndContent("HelloWorld.java", source.trimIndent())), testFlags = testFlags)

        // The superclass constructor runs inside the implicit constructor, which returns on its class line.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Base {
                        int v;
                        Base() {
                            v = 1;
                        }
                    }
                    static class Sub extends Base {
                    }
                    public static void main(String[] args) {
                        Sub s = new Sub();
                    }
                }
                """
            ),
            mutableListOf(11, 8, 4, 5, 6, 8, 11, 12)
        )

        // A field initializer of the subclass runs after super() returns.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Base {
                        int v;
                        Base() {
                            v = 1;
                        }
                    }
                    static class Sub extends Base {
                        int w = 2;
                    }
                    public static void main(String[] args) {
                        Sub s = new Sub();
                    }
                }
                """
            ),
            mutableListOf(12, 8, 4, 5, 6, 9, 12, 13)
        )

        // Implicit constructors in between are shown too, so the superclass constructor is drawn inside all of them.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class Base {
                        int v;
                        Base() {
                            v = 1;
                        }
                    }
                    static class Mid extends Base {
                    }
                    static class Sub extends Mid {
                    }
                    public static void main(String[] args) {
                        Sub s = new Sub();
                    }
                }
                """
            ),
            mutableListOf(13, 10, 8, 4, 5, 6, 8, 10, 13, 14)
        )

        // A chain of implicit constructors only stays hidden, also when it runs field initializers.
        assertLineNumbersEqual(
            lines(
                """
                public class HelloWorld {
                    static class A {
                        int a = 1;
                    }
                    static class B extends A {
                    }
                    static class C extends B {
                        int c = 3;
                    }
                    public static void main(String[] args) {
                        C c = new C();
                    }
                }
                """
            ),
            mutableListOf(11, 11, 12)
        )

        // Superclass Object, a JDK superclass, a program superclass without a constructor in the source, an enum, and a
        // record: no step stops in their implicit constructors.
        val hidden = lines(
            """
            public class HelloWorld {
                static class Plain {
                    int p = 3;
                }
                static class Oops extends RuntimeException {
                }
                static class E {
                }
                static class F extends E {
                }
                enum Color { RED }
                record Point(int x) { }
                public static void main(String[] args) {
                    Plain a = new Plain();
                    Oops o = new Oops();
                    F f = new F();
                    Color c = Color.RED;
                    Point p = new Point(1);
                }
            }
            """
        )
        assertEquals(emptyList<String>(), hidden.filter { it.stack.last().method == "<init>" }.map { "${it.stack.last().`class`}@${it.line}" })
    }

    /**
     * The superclasses of a shown implicit constructor may be declared in other files of the program, also when an
     * implicit constructor lies between it and the constructor written in the source (JW-935, JW-938).
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testImplicitConstructorWithSuperclassInAnotherFileIsStep(testFlags: TestFlags) {
        val trace = fullTrace(
            listOf(
                // Sub.java comes before Mid.java and Base.java, so each subclass is compiled before its superclass's file.
                FilepathAndContent("Sub.java", "public class Sub extends Mid {\n}\n"),
                FilepathAndContent("Mid.java", "public class Mid extends Base {\n}\n"),
                FilepathAndContent("Base.java", "public class Base {\n    int v;\n    public Base() {\n        v = 1;\n    }\n}\n"),
                FilepathAndContent(
                    "Main.java",
                    """
                    public class Main {
                        public static void main(String[] args) {
                            Sub s = new Sub();
                        }
                    }
                    """.trimIndent()
                ),
            ),
            testFlags = testFlags
        )
        assertEquals(
            listOf("Main@3", "Sub@1", "Mid@1", "Base@3", "Base@4", "Base@5", "Mid@1", "Sub@1", "Main@3", "Main@4"),
            trace.map { "${it.stack.last().`class`}@${it.line}" }
        )
    }
}
