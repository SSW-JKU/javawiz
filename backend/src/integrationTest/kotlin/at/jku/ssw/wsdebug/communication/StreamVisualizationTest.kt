package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.debugger.recording.PrimitiveVal
import at.jku.ssw.wsdebug.debugger.recording.TraceState
import at.jku.ssw.wsdebug.debugger.recording.stream.MarbleDiagramData
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Named
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.Arguments
import org.junit.jupiter.params.provider.MethodSource
import org.junit.jupiter.params.provider.ValueSource

/**
 * Checks the data that the Stream View draws: stream pipelines, their operations and elements, and streams
 * created inside callbacks.
 */
internal class StreamVisualizationTest : BackendIntegrationTest() {
    private fun TraceState.latestTopLevelStreamData(): MarbleDiagramData =
        streamVisualizationData.streams.lastOrNull { it.parentStreamId == null }
            ?: error("trace state does not contain a top-level stream")

    internal data class StoredStreamReduction(
        val call: String,
        val printedResult: String,
        val visualizationResult: String
    )

    internal data class StoredStreamFixture(
        val streamType: String,
        val factoryExpression: String,
        val sourceValues: List<String>,
        val reductions: List<StoredStreamReduction>
    )

    /** Describes one reduce expression whose terminal result must reach the Stream View. */
    internal data class ReduceCompletionCase(
        val name: String,
        val source: String,
        val printedResult: String,
        val visualizationResult: String,
        val operationLanes: List<String>,
        val expectedReduceMarbles: Int = 1
    )

    /**
     * Describes one directory below [STREAM_OPERATIONS]. A case that is not fully supported yet names the issue that
     * will fix it: [diagramPendingIn] still checks the program output but skips the diagram, and [runPendingIn]
     * skips the whole case because JavaWiz cannot run the program yet.
     */
    internal data class StreamOperationCase(
        val name: String,
        val fileName: String = "Main.java",
        val diagramPendingIn: String? = null,
        val runPendingIn: String? = null
    )

    /**
     * Describes a pipeline over a list of persons whose callback creates its own stream for every call.
     * [childCount] is `null` when the JDK decides how often the callback runs (sorted comparators); the test then
     * only requires two children per comparator call.
     */
    internal data class CallbackStreamCase(
        val name: String,
        val pipeline: String,
        val output: String,
        val outerLanes: List<String>,
        val childLanes: List<String>,
        val childCount: Int?
    )

    internal enum class ReceiverKind {
        LOCAL_VARIABLE,
        PARAMETER
    }

    @ParameterizedTest
    @MethodSource("storedStreamReduceCases")
    fun testStoredStreamReduce(
        fixture: StoredStreamFixture,
        reduction: StoredStreamReduction,
        receiver: ReceiverKind
    ) {
        val source = if (receiver == ReceiverKind.PARAMETER) {
            """
                public class Main {
                    public static void main(String[] args) { main(${fixture.factoryExpression}); }
                    static void main(${fixture.streamType} stream) {
                        var result = ((stream))
                            .${reduction.call};
                        System.out.println(result);
                    }
                }
            """.trimIndent().replace("\n", "\r\n")
        } else {
            """
                void main() {
                    var stream = ${fixture.factoryExpression};
                    var result = stream.${reduction.call};
                    System.out.println(result);
                }
            """.trimIndent()
        }
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())
        assertOutputEquals(trace, "${reduction.printedResult}\n")
        assertErrorEquals(trace, "")
        val visualization = trace.last { it.streamVisualizationData.streams.any { stream -> stream.parentStreamId == null && stream.marbles.isNotEmpty() } }
            .latestTopLevelStreamData()
        val sourceOperation = "of"
        assertEquals(listOf(sourceOperation, "reduce"), visualization.operationLanes.values.map { it.operation })
        assertEquals(fixture.sourceValues, visualization.marbles.filter { it.operation == sourceOperation }.map { it.label })
        assertEquals(reduction.visualizationResult, visualization.marbles.last { it.operation == "reduce" }.label)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStoredStreamReduceSuccessivePipelines(testFlags: TestFlags) {
        val source = """
            void main() {
                var first = java.util.stream.IntStream.of(4, 8, 4);
                int maximum = first.reduce(0, Math::max);
                System.out.println(maximum);
                var second = java.util.stream.IntStream.of(10, 20, 30).map(value -> value + 1);
                int sum = second.reduce(0, Integer::sum);
                System.out.println(sum);
            }
        """.trimIndent()
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = testFlags)
        assertOutputEquals(trace, "8\n63\n")
        assertErrorEquals(trace, "")
        val visualizations = trace.last().streamVisualizationData.streams.filter { it.marbles.isNotEmpty() }
            .filter { it.parentStreamId == null }
        assertEquals(2, visualizations.size)
        assertEquals(listOf("of", "reduce"), visualizations[0].operationLanes.values.map { it.operation })
        assertEquals(listOf("of", "map", "reduce"), visualizations[1].operationLanes.values.map { it.operation })
        assertEquals(listOf(listOf("4", "8", "4"), listOf("10", "20", "30")),
            visualizations.map { visualization -> visualization.marbles.filter { it.operation == "of" }.map { it.label } })
        assertEquals(listOf("11", "21", "31"), visualizations[1].marbles.filter { it.operation == "map" }.map { it.label })
        assertEquals(listOf("8", "63"), visualizations.map { it.marbles.last { marble -> marble.operation == "reduce" }.label })
    }

    @Test
    fun testStoredIntermediateStreamPipelineVisualization() {
        val source = """
            import java.util.OptionalInt;
            import java.util.stream.IntStream;
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    Stream<String> names = Stream.of("Max", "Susi", "Maya");
                    Stream<String> mnames = names.filter(x -> x.charAt(0) == 'M');
                    IntStream nameLengths = mnames.mapToInt(x -> x.length());
                    OptionalInt maximum = nameLengths.max();
                    System.out.println(maximum);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "OptionalInt[4]\n")
        val visualization = trace.last().latestTopLevelStreamData()
        assertEquals(
            listOf("of", "filter", "mapToInt", "max"),
            visualization.operationLanes.values.map { it.operation }
        )
        assertEquals(listOf("Max", "Susi", "Maya"), visualization.marbles.filter { it.operation == "of" }.map { it.label })
        assertEquals(listOf("3", "4"), visualization.marbles.filter { it.operation == "mapToInt" }.map { it.label })
        assertEquals("4", visualization.marbles.last { it.operation == "max" }.label)
    }

    @Test
    fun testReturnedStreamSourcePipelineVisualization() {
        val source = """
            import java.util.stream.Stream;

            public class Main {
                Stream<String> source() {
                    return Stream.of("Max", "Susi", "Maya");
                }

                void main() {
                    long count = source().filter(x -> x.charAt(0) == 'M').count();
                    System.out.println(count);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "2\n")
        val visualization = trace.last().latestTopLevelStreamData()
        assertEquals(listOf("of", "filter", "count"), visualization.operationLanes.values.map { it.operation })
        assertEquals(listOf("Max", "Susi", "Maya"), visualization.marbles.filter { it.operation == "of" }.map { it.label })
        assertEquals(listOf("Max", "Susi", "Maya"), visualization.marbles.filter { it.operation == "filter" }.map { it.label })
        assertTrue(visualization.marbles.any { it.operation == "count" })
    }

    @Test
    fun testDirectStreamSourceParameterPipelineVisualization() {
        val source = """
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    consume(Stream.of("Max", "Susi", "Maya"));
                }

                static void consume(Stream<String> stream) {
                    long count = stream.filter(x -> x.charAt(0) == 'M').count();
                    System.out.println(count);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "2\n")
        val visualization = trace.last { it.streamVisualizationData.streams.any { stream -> stream.parentStreamId == null && stream.marbles.isNotEmpty() } }
            .latestTopLevelStreamData()
        assertEquals(listOf("of", "filter", "count"), visualization.operationLanes.values.map { it.operation })
        assertEquals(listOf("Max", "Susi", "Maya"), visualization.marbles.filter { it.operation == "of" }.map { it.label })
        assertTrue(visualization.marbles.any { it.operation == "count" })
    }

    @Test
    fun testEmptyTopLevelStreamCompletesWithoutStartEvent() {
        val source = """
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    long count = Stream.<String>empty().count();
                    System.out.println(count);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "0\n")
        val stream = trace.last().streamVisualizationData.streams.single { it.parentStreamId == null }
        assertEquals(listOf("count"), stream.operationLanes.values.map { it.operation })
        assertTrue(stream.marbles.any { it.operation == "count" && it.label == "0" })
    }

    @Test
    fun testPrimitiveFlatMapCreatesChildExecutions() {
        val source = """
            import java.util.stream.IntStream;

            public class Main {
                public static void main(String[] args) {
                    int result = IntStream.of(1, 2)
                            .flatMap(value -> IntStream.of(value, value + 10))
                            .sum();
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "26\n")
        val streams = trace.last().streamVisualizationData.streams
        val parent = streams.single { it.parentStreamId == null }
        val children = streams.filter { it.parentStreamId == parent.id }
        assertEquals(2, children.size)
        assertEquals(listOf("of", "flatMap", "sum"), parent.operationLanes.values.map { it.operation })
        children.forEach { child ->
            assertEquals(listOf("of"), child.operationLanes.values.map { it.operation })
        }
    }

    @Test
    fun testEmptyFlatMapChildrenRemainVisible() {
        val source = """
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    long result = Stream.of(1, 2).flatMap(value -> Stream.<String>empty()).count();
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "0\n")
        val streams = trace.last().streamVisualizationData.streams
        val parent = streams.single { it.parentStreamId == null }
        val children = streams.filter { it.parentStreamId == parent.id }
        assertEquals(2, children.size)
        children.forEach { child ->
            assertTrue(child.marbles.isEmpty())
            assertTrue(child.operationLanes.isEmpty())
        }
    }

    /** A stream created inside a sorted comparator is a child of the sorted stream, not part of it. */
    @Test
    fun testStreamCreatedInsideSortedComparatorGetsChildExecution() {
        val source = """
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    String result = Stream.of("a", "bbb", "cc")
                            .sorted((left, right) -> Stream.of(left, right).count() == 2 ? 0 : 1)
                            .findFirst()
                            .orElse("empty");
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "a\n")
        val streams = trace.last().streamVisualizationData.streams
        val parent = streams.single { it.parentStreamId == null }
        assertEquals(listOf("of", "sorted", "findFirst"), parent.operationLanes.values.map { it.operation })
        // Sorting three elements calls the comparator at least twice, and every call creates its own stream.
        val children = streams.filter { it !== parent }
        assertTrue(children.size >= 2) { "one child per comparator call, got ${children.size}" }
        children.forEach { child ->
            assertEquals(parent.id, child.parentStreamId)
            assertTrue(child.operationLanes.values.any { it.operation == "count" })
        }
    }

    /**
     * An inner stream over an empty list never produces an element, but its terminal operation still gets its own
     * child execution instead of ending the calling stream.
     */
    @Test
    fun testEmptyStreamInCallbackGetsChildExecution() {
        val source = """
            import java.util.List;

            public class Main {
                record Person(String name, List<Integer> grades) {}

                public static void main(String[] args) {
                    List<Person> persons = List.of(new Person("Anna", List.of(3, 1)), new Person("Dora", List.of()));
                    var result = persons.stream().filter(p -> p.grades().stream().anyMatch(g -> g == 1)).map(Person::name).toList();
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "[Anna]\n")
        assertErrorEquals(trace, "")
        val streams = trace.last().streamVisualizationData.streams
        val outer = streams.single { it.parentStreamId == null }
        assertEquals(listOf("stream", "filter", "map", "toList"), outer.operationLanes.values.map { it.operation })
        val children = streams.filter { it.parentStreamId == outer.id }
        assertEquals(
            listOf(listOf("stream", "anyMatch"), listOf("anyMatch")),
            children.map { child -> child.operationLanes.values.map { it.operation } }
        )
        assertEquals("false", children.last().marbles.single().label)
    }

    /** Streams returned by a Collectors.flatMapping mapper are children of the calling stream, also when they are empty. */
    @Test
    fun testEmptyFlatMappingStreamsRemainVisible() {
        val source = """
            import java.util.stream.Collectors;
            import java.util.stream.Stream;

            public class Main {
                public static void main(String[] args) {
                    var result = Stream.of(1, 2, 3, 4)
                            .collect(Collectors.flatMapping(n -> n % 2 == 0 ? Stream.<Integer>empty() : Stream.of(n, -n), Collectors.toList()));
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "[1, -1, 3, -3]\n")
        assertErrorEquals(trace, "")
        val streams = trace.last().streamVisualizationData.streams
        val outer = streams.single { it.parentStreamId == null }
        assertEquals(listOf("of", "collect"), outer.operationLanes.values.map { it.operation })
        val children = streams.filter { it.parentStreamId == outer.id }
        assertEquals(
            listOf(listOf("of"), emptyList(), listOf("of"), emptyList()),
            children.map { child -> child.operationLanes.values.map { it.operation } }
        )
        assertEquals(listOf(2, 0, 2, 0), children.map { it.marbles.size })
    }

    /** A flatMapping mapper may return null, which Java treats as an empty stream; the program must still run. */
    @Test
    fun testFlatMappingInGroupingByWithNullResult() {
        val source = """
            import java.util.List;
            import java.util.TreeMap;
            import static java.util.stream.Collectors.flatMapping;
            import static java.util.stream.Collectors.groupingBy;
            import static java.util.stream.Collectors.toList;

            public class Main {
                record Person(String name, List<Integer> grades) {}

                public static void main(String[] args) {
                    List<Person> persons = List.of(new Person("Anna", List.of(3, 1)), new Person("Dora", List.of()));
                    var result = persons.stream()
                            .collect(groupingBy(Person::name, TreeMap::new, flatMapping(p -> p.grades().isEmpty() ? null : p.grades().stream(), toList())));
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "{Anna=[3, 1], Dora=[]}\n")
        assertErrorEquals(trace, "")
        val streams = trace.last().streamVisualizationData.streams
        val outer = streams.single { it.parentStreamId == null }
        assertEquals(listOf("stream", "collect"), outer.operationLanes.values.map { it.operation })
    }

    /**
     * Streams that a callback creates and finishes with a terminal operation become children of the calling stream.
     * The calling stream stays one diagram with only its own lanes and ends with its own terminal result.
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("callbackStreamCases")
    fun testStreamsCreatedInCallbacksBecomeChildExecutions(case: CallbackStreamCase) {
        val source = """
            import java.util.List;

            public class Main {
                record Person(String name, List<Integer> grades) {}

                public static void main(String[] args) {
                    List<Person> persons = List.of(new Person("Anna", List.of(3, 1)), new Person("Ben", List.of(1, 1)), new Person("Cleo", List.of(2, 2, 2)));
                    var result = persons.stream()${case.pipeline}.toList();
                    System.out.println(result);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "${case.output}\n")
        assertErrorEquals(trace, "")
        val streams = trace.last().streamVisualizationData.streams
        val outer = streams.single { it.parentStreamId == null }
        assertEquals(case.outerLanes, outer.operationLanes.values.map { it.operation })
        // A list marble shows the list as items; joined, they read like the printed list.
        val resultItems = outer.marbles.last { it.operation == "toList" }.items.orEmpty()
        assertEquals(case.output, resultItems.joinToString(prefix = "[", postfix = "]") { it.value.toString() })
        assertTrue(outer.marbles.any { it.operation == case.outerLanes[case.outerLanes.size - 2] })

        val children = streams.filter { it !== outer }
        assertTrue(children.all { it.parentStreamId == outer.id }) { "every inner stream must be a child of the outer stream" }
        if (case.childCount == null) {
            assertTrue(children.size >= 2 && children.size % 2 == 0) { "two children per comparator call, got ${children.size}" }
        } else {
            assertEquals(case.childCount, children.size)
        }
        children.forEach { child -> assertEquals(case.childLanes, child.operationLanes.values.map { it.operation }) }
    }

    /** Verifies that terminal reduce results survive when no accumulator callback runs. */
    @ParameterizedTest(name = "{0}")
    @MethodSource("reduceCompletionCases")
    fun testReduceCompletionWithoutAccumulatorInvocation(context: String, testCase: ReduceCompletionCase) {
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", testCase.source)), checkAst = false, testFlags = TestFlags())
        assertOutputEquals(trace, testCase.printedResult)
        assertErrorEquals(trace, "")

        val visualization = trace.last().latestTopLevelStreamData()
        assertEquals(testCase.operationLanes, visualization.operationLanes.values.map { it.operation }, context)
        val reduceMarbles = visualization.marbles.filter { it.operation == "reduce" }
        assertEquals(testCase.expectedReduceMarbles, reduceMarbles.size, context)
        assertEquals(testCase.visualizationResult, reduceMarbles.last().label, context)
        if (context == "all inputs filtered out" || context.startsWith("empty ")) {
            assertTrue(visualization.links.none { link -> link.target == reduceMarbles.single().marbleKey }, context)
        }
    }

    /** Constructor instrumentation is retained, while static-initializer events before main are ignored. */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConstructorStreamsAreCapturedOnlyAfterMain(testFlags: TestFlags) {
        val source = """
            public class Main {
                static final Holder BEFORE_MAIN = new Holder();

                public static void main(String[] args) {
                    new Holder();
                }

                static class Holder {
                    Holder() {
                        java.util.stream.IntStream.of(1, 2).forEach(value -> { });
                    }
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = testFlags)
        val streams = trace.last().streamVisualizationData.streams.filter { it.parentStreamId == null && it.marbles.isNotEmpty() }

        assertEquals(1, streams.size)
        assertEquals(listOf("of", "forEach"), streams.single().operationLanes.values.map { it.operation })
        assertEquals(listOf("1", "2"), streams.single().marbles.filter { it.operation == "of" }.map { it.label })
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("streamValueExpressionCases")
    fun testValueReturningStreamInExpressionContexts(context: String, source: String, expectedOutput: String) {
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())
        assertOutputEquals(trace, expectedOutput)
        assertErrorEquals(trace, "")
        val visualization = trace.last { it.streamVisualizationData.streams.any { stream -> stream.parentStreamId == null && stream.marbles.isNotEmpty() } }
            .latestTopLevelStreamData()
        assertEquals(listOf("stream", "mapToInt", "reduce"), visualization.operationLanes.values.map { it.operation }, context)
        assertEquals("8", visualization.marbles.last { it.operation == "reduce" }.label, context)
    }

    /** A rebuilt diagram must reach the client even when main returns on the pipeline's line. */
    @ParameterizedTest
    @MethodSource("sameLineStreamCases")
    fun testSameLineStreamCompletion(compact: Boolean, sameLineBrace: Boolean, navigation: String, terminal: String) {
        val opening = if (compact) "void main() {" else "public class Main { public static void main(String[] args) {"
        val closing = if (compact) "}" else "} }"
        val terminalCall = if (terminal == "reduce") "reduce(0, Math::max)" else "sum()"
        val source = opening + "\n" +
                "var names = java.util.List.of(\"Anne\", \"Benjamin\", \"Cici\");\n" +
                "int result = names.stream().mapToInt(String::length).$terminalCall;" +
                (if (sameLineBrace) " " else "\n") + closing
        val compiled = requestCompile(listOf(FilepathAndContent("Main.java", source)))
        assertTrue(compiled is CompileSuccessResponse) { compiled.toString() }
        val initialStates = (compiled as CompileSuccessResponse).data.firstStepResult.traceStates
        val trace = initialStates.toMutableList()
        var running = true
        var requests = 0
        while (running && requests++ < 100) {
            val command = when (navigation) {
                "run" -> RunToEnd()
                "into" -> StepInto()
                else -> StepOver(1)
            }
            val response = request(command)
            assertTrue(response is StepResultResponse) { response.toString() }
            val result = (response as StepResultResponse).data
            assertFalse(result.isWaitingForInput)
            trace.addAll(result.traceStates)
            running = result.isVMRunning
        }
        assertFalse(running, "debuggee must terminate within the step bound")
        val visualization = trace.last().latestTopLevelStreamData()
        assertEquals(9, visualization.marbles.size)
        assertEquals(setOf("stream", "mapToInt", terminal), visualization.operationLanes.values.map { it.operation }.toSet())
        assertEquals(if (terminal == "reduce") "8" else "16", visualization.marbles.last { it.operation == terminal }.label)
        assertEquals(
            at.jku.ssw.wsdebug.debugger.recording.PrimitiveVal(if (terminal == "reduce") "8" else "16"),
            trace.last().stack.last().localVariables.single { it.name == "result" }.value,
            "the final diagram must accompany the live completed user frame"
        )
        assertEquals(1, trace.count { it.streamVisualizationData.streams.any { stream -> stream.marbles.isNotEmpty() } }, "do not duplicate the final snapshot")
        assertTrue(initialStates.all { it.streamVisualizationData.streams.all { stream -> stream.marbles.isEmpty() } }, "earlier snapshots must remain unchanged")
    }

    /** Other main overloads and recursive entries must not consume the entry invocation's exit capture. */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSameLineStreamAfterOtherMainInvocations(testFlags: TestFlags) {
        val source = """
            public class Main {
                static boolean entered;
                public static void main(String[] args) {
                    if (!entered) {
                        entered = true;
                        main(args);
                        main(1);
                        entered = false;
                    }
                    int result = java.util.stream.IntStream.of(4, 8, entered ? 9 : 10).reduce(0, Math::max); }
                static void main(int ignored) { }
            }
        """.trimIndent()
        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = testFlags)
        assertEquals("10", trace.last().latestTopLevelStreamData().marbles.last { it.operation == "reduce" }.label)
        assertEquals("([Ljava/lang/String;)V", trace.last().stack.last().signature)
        assertEquals(1, trace.last().stack.count { it.method == "main" })
    }

    /**
     * Array elements whose items are objects carry each object's ID, the same value an object marble shows as its label.
     * Each case runs twice: with objects created inline in the stream source (`Stream.of(new Person(...))`) and with
     * objects added to a list before the stream (`people.stream()`). Object IDs change between runs, so this is checked
     * here instead of in a `streamviz.txt` golden file.
     */
    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = ["inline", "list"])
    fun testArrayStreamElementsListTheirElements(objectSource: String) {
        val inline = objectSource == "inline"
        val setup = if (inline) "" else """
            List<Person> first = new ArrayList<>();
            first.add(new Person("Anna", 30));
            List<Person> second = new ArrayList<>();
            second.add(new Person("Ben", 40));
        """.trimIndent()
        val firstSource = if (inline) "Stream.of(new Person(\"Anna\", 30))" else "first.stream()"
        val secondSource = if (inline) "Stream.of(new Person(\"Ben\", 40))" else "second.stream()"
        val source = """
            import java.util.ArrayList;
            import java.util.List;
            import java.util.stream.Stream;

            public class Main {
                record Person(String name, int age) {}

                public static void main(String[] args) {
                    $setup
                    int people = $firstSource.map(p -> new Person[]{p}).toList().size();
                    int mixed = $secondSource.map(p -> new Object[]{p, "x"}).toList().size();
                    System.out.println(people + mixed);
                }
            }
        """.trimIndent()

        val trace = fullTrace(listOf(FilepathAndContent("Main.java", source)), checkAst = false, testFlags = TestFlags())

        assertOutputEquals(trace, "2\n")
        val sourceOperation = if (inline) "of" else "stream"
        val (people, mixed) = trace.last().streamVisualizationData.streams.filter { it.parentStreamId == null }
        fun arrayAndSource(stream: MarbleDiagramData) =
            stream.marbles.single { it.operation == "map" } to stream.marbles.single { it.operation == sourceOperation }

        val (personArray, anna) = arrayAndSource(people)
        assertEquals("Main\$Person[]", personArray.type)
        assertEquals(listOf("Person" to anna.label), personArray.items?.map { it.type to it.value })

        val (objectArray, ben) = arrayAndSource(mixed)
        assertEquals("java.lang.Object[]", objectArray.type)
        assertEquals(listOf("Person" to ben.label, "java.lang.String" to "x"), objectArray.items?.map { it.type to it.value })
    }

    /**
     * Compares the complete Stream View payload of one operation case with its `streamviz.txt` golden file,
     * covering both the recorded event order (playback) and the final lanes, marble columns, and links.
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("streamOperationCases")
    fun testStreamOperationVisualization(case: StreamOperationCase) {
        // An assumption marks the case as skipped (not passed or failed), so pending work stays visible in test reports.
        assumeTrue(case.runPendingIn == null) { "JavaWiz cannot run this program until ${case.runPendingIn} is fixed" }
        val directory = "$STREAM_OPERATIONS/${case.name}"
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(directory, listOf(case.fileName), checkAst = false, testFlags = TestFlags())
        assertErrorEquals(trace, "")

        assumeTrue(case.diagramPendingIn == null) { "The diagram is checked once ${case.diagramPendingIn} is fixed" }
        val actual = StreamVisualizationSnapshot.render(trace.last().streamVisualizationData)
        val expected = getResourceAsReader(directory, "streamviz.txt")?.readText()
            ?: fail("Missing $directory/streamviz.txt. Actual snapshot:\n$actual")
        assertEquals(expected, actual, case.name)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultipleStreamVisualizationStatements(testFlags: TestFlags) {
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(
            "$STREAM_VISUALIZATION/MultipleStreamTest",
            listOf("MultipleStreamTest.java"),
            checkAst = false,
            testFlags = testFlags
        )

        val streamVisualizations = trace.last().streamVisualizationData.streams
            .filter { it.parentStreamId == null }

        assertEquals(6, streamVisualizations.size)
        assertTrue(streamVisualizations.isNotEmpty()) { "trace should contain stream visualization info" }
        streamVisualizations.forEach { visualization ->
            assertTrue(visualization.marbles.isNotEmpty()) { "stream visualization should contain marbles" }
            assertTrue(visualization.operationLanes.isNotEmpty()) { "stream visualization should contain operation lines" }
        }

        val operationNames = streamVisualizations.map { visualization ->
            visualization.operationLanes.values.map { it.operation }
        }.distinct()

        assertEquals(
            listOf(
                listOf("generate", "distinct", "limit", "forEach"),
                listOf("generate", "limit", "distinct", "forEach"),
                listOf("stream", "filter", "map", "forEach"),
                listOf("stream", "flatMap", "distinct", "count"),
                listOf("stream", "filter", "toList"),
                listOf("stream", "collect")
            ),
            operationNames
        )

        val flatMapStream = streamVisualizations.single { stream ->
            stream.operationLanes.values.any { it.operation == "flatMap" }
        }
        val childStreams = trace.last().streamVisualizationData.streams.filter { it.parentStreamId != null }
        assertEquals(4, childStreams.size)
        assertEquals(setOf(flatMapStream.id), childStreams.map { it.parentStreamId }.toSet())
        childStreams.forEach { child ->
            assertEquals(listOf("chars", "mapToObj"), child.operationLanes.values.map { it.operation })
            assertTrue(child.marbles.none { marble -> marble.operation in setOf("flatMap", "distinct", "count") })
        }
        assertTrue(flatMapStream.operationLanes.values.none { it.operation == "mapToObj" })
    }

    @Test
    fun testFullStreamExamplesRuntimeVisualizations() {
        val trace = fullTrace(
            listOf(
                FilepathAndContent("Main.java", "public class Main { public static void main(String[] args) { StreamExamples.main(args); } }") ,
                createFilePathAndContent("$STREAM_VISUALIZATION/StreamExamples", "StreamExamples.java")
            ),
            vscExtensionActive = true,
            checkAst = false,
            testFlags = TestFlags()
        )

        val streams = trace.last().streamVisualizationData.streams
        val topLevelStreams = streams.filter { it.parentStreamId == null }
        val childStreams = streams.filter { it.parentStreamId != null }

        assertEquals(9, topLevelStreams.size)
        assertEquals(5, childStreams.size)
        assertEquals(14, streams.size)
        assertTrue(topLevelStreams.all { it.marbles.isNotEmpty() && it.operationLanes.isNotEmpty() })

        val flatMapParents = topLevelStreams.filter { stream ->
            stream.operationLanes.values.any { it.operation == "flatMap" }
        }
        assertEquals(2, flatMapParents.size)
        assertEquals(listOf(2, 3), flatMapParents.map { parent ->
            val children = childStreams.filter { it.parentStreamId == parent.id }
            children.forEach { child ->
                assertEquals(listOf("chars", "mapToObj"), child.operationLanes.values.map { it.operation })
                assertTrue(child.marbles.isNotEmpty())
            }
            children.size
        })

        assertEquals(3, topLevelStreams.count { it.operationLanes.values.any { lane -> lane.operation == "count" } })
        assertEquals(6, topLevelStreams.count { it.operationLanes.values.any { lane -> lane.operation == "findFirst" } })
        assertTrue(topLevelStreams.any { stream -> stream.marbles.any { it.operation == "count" && it.label == "8" } })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStreamPipelinesInStaticInstanceAndSeparateFileHelpers(testFlags: TestFlags) {
        val main = FilepathAndContent(
            "Main.java",
            """
                import java.util.List;

                public class Main {
                    void main() {
                        var names = List.of("Anne", "Benjamin", "Cici");
                        System.out.println(staticMaximum(names));
                        System.out.println(instanceMaximum(names));
                        System.out.println(Helper.maximum(names));
                    }

                    static int staticMaximum(List<String> names) {
                        return names.stream().mapToInt(String::length).reduce(0, Math::max);
                    }

                    int instanceMaximum(List<String> names) {
                        return names.stream().mapToInt(String::length).reduce(0, Math::max);
                    }
                }
            """.trimIndent()
        )
        val helper = FilepathAndContent(
            "Helper.java",
            """
                import java.util.List;

                public class Helper {
                    static int maximum(List<String> names) {
                        return names.stream().mapToInt(String::length).reduce(0, Math::max);
                    }
                }
            """.trimIndent()
        )

        val trace = fullTrace(listOf(main, helper), checkAst = false, testFlags = testFlags)
        assertOutputEquals(trace, "8\n8\n8\n")
        val streams = trace.last().streamVisualizationData.streams.filter { it.parentStreamId == null }
        assertEquals(3, streams.size)
        streams.forEach { stream ->
            assertEquals(listOf("stream", "mapToInt", "reduce"), stream.operationLanes.values.map { it.operation })
            assertEquals("8", stream.marbles.last { it.operation == "reduce" }.label)
        }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testOperationAfterCollect(testFlags: TestFlags) {
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(
            "$STREAM_VISUALIZATION/OperationAfterCollectTest",
            listOf("OperationAfterCollectTest.java"),
            checkAst = false,
            testFlags = testFlags
        )

        assertOutputEquals(trace, "The names of all persons are AnneBenCiciDon, that's all\n")
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testOperationAfterMin(testFlags: TestFlags) {
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(
            "$STREAM_VISUALIZATION/OperationAfterMin",
            listOf("OperationAfterMin.java"),
            checkAst = false,
            testFlags = testFlags
        )

        assertOutputEquals(trace, "Optional[Ben] is the shortest first name\n")
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStreamFieldDeclarationIsNotInstrumented(testFlags: TestFlags) {
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(
            "$STREAM_VISUALIZATION/StreamFieldDeclaration",
            listOf("StreamFieldDeclaration.java"),
            checkAst = false,
            testFlags = testFlags
        )

        assertOutputEquals(trace, "Optional[Ben]\n")
        assertTrue(trace.none { it.streamVisualizationData.streams.any { stream -> stream.operationLanes.isNotEmpty() } }) {
            "field declaration stream operations should not emit stream visualization info"
        }
    }

    companion object {
        /** Exercises the same pipeline across source layouts and debugger navigation modes. */
        @JvmStatic
        fun sameLineStreamCases(): List<Arguments> = listOf(true, false).flatMap { compact ->
            listOf(true, false).flatMap { sameLineBrace ->
                listOf("run", "into", "over").flatMap { navigation ->
                    listOf("reduce", "sum").map { terminal ->
                        Arguments.of(compact, sameLineBrace, navigation, terminal)
                    }
                }
            }
        }

        @JvmStatic
        fun storedStreamReduceCases(): List<Arguments> = storedStreamFixtures.flatMap { fixture ->
            fixture.reductions.flatMap { reduction ->
                ReceiverKind.entries.map { receiver ->
                    Arguments.of(fixture, reduction, receiver)
                }
            }
        }

        const val STREAM_OPERATIONS = "$STREAM_VISUALIZATION/Operations"

        /**
         * Lists the per-operation Stream View cases: the JW-662 issue example, every intermediate operation, every terminal
         * operation, and every collector. `Named` gives each case a readable test name instead of its data-class text.
         */
        @JvmStatic
        fun streamOperationCases(): List<Arguments> = (
            listOf(StreamOperationCase("IssueFilterMapForEach", fileName = "HelloWorld.java")) +
                listOf(
                    "Filter", "Map", "MapToInt", "MapToLong", "MapToDouble", "MapToObj", "Boxed", "FlatMap",
                    "Distinct", "Sorted", "Limit", "Skip", "Peek", "TakeWhile", "DropWhile", "MapToArray", "MapToCollection"
                ).map { StreamOperationCase("Intermediate$it") } +
                listOf(
                    "ForEach", "EmptyForEach", "Count", "Max", "Min", "Reduce", "ToArray", "ToList",
                    "FindFirst", "FindAny", "AnyMatch", "AllMatch", "NoneMatch", "Sum", "Average"
                ).map { StreamOperationCase("Terminal$it") } +
                listOf(
                    "ToList", "ToUnmodifiableList", "ToSet", "ToUnmodifiableSet", "ToCollection", "ToMap", "ToUnmodifiableMap",
                    "ToConcurrentMap", "GroupingBy", "GroupingByConcurrent", "PartitioningBy", "Joining", "JoiningWithoutDelimiter",
                    "Counting", "SummingInt", "SummingLong", "SummingDouble", "AveragingInt", "AveragingLong", "AveragingDouble",
                    "SummarizingInt", "SummarizingLong", "SummarizingDouble", "Reducing", "MinBy", "MaxBy", "CollectingAndThen",
                    "CollectingAndThenToList", "Teeing", "Mapping", "Filtering", "SupplierAccumulatorCombiner",
                    "IntStreamSupplierAccumulatorCombiner",
                    "LongStreamSupplierAccumulatorCombiner", "DoubleStreamSupplierAccumulatorCombiner", "FlatMapping"
                ).map { StreamOperationCase("TerminalCollect$it") }
            ).map { Arguments.of(Named.of(it.name, it)) }

        /** Lists pipelines whose sorted comparator, filter predicate, or map function creates and consumes a stream. */
        @JvmStatic
        fun callbackStreamCases(): List<Arguments> = listOf(
            CallbackStreamCase(
                name = "sorted comparator",
                pipeline = ".sorted((a, b) -> a.grades().stream().mapToInt(g -> g).sum() - b.grades().stream().mapToInt(g -> g).sum()).map(Person::name)",
                output = "[Ben, Anna, Cleo]",
                outerLanes = listOf("stream", "sorted", "map", "toList"),
                childLanes = listOf("stream", "mapToInt", "sum"),
                childCount = null
            ),
            CallbackStreamCase(
                name = "filter predicate",
                pipeline = ".filter(p -> p.grades().stream().anyMatch(g -> g == 1)).map(Person::name)",
                output = "[Anna, Ben]",
                outerLanes = listOf("stream", "filter", "map", "toList"),
                childLanes = listOf("stream", "anyMatch"),
                childCount = 3
            ),
            CallbackStreamCase(
                name = "map function",
                pipeline = ".map(p -> p.grades().stream().mapToInt(g -> g).sum())",
                output = "[4, 2, 6]",
                outerLanes = listOf("stream", "map", "toList"),
                childLanes = listOf("stream", "mapToInt", "sum"),
                childCount = 3
            )
        ).map { Arguments.of(Named.of(it.name, it)) }

        /** Supplies empty, filtered, singleton, and ordinary reduce cases for backend integration tests. */
        @JvmStatic
        fun streamValueExpressionCases(): List<Arguments> = listOf(
            Arguments.of(
                "for initializer",
                """
                    void main() {
                        var names = java.util.List.of("Anne", "Benjamin", "Cici");
                        for (int n = names.stream().mapToInt(String::length).reduce(0, Math::max); n < 9; n++) {
                            System.out.println(n);
                        }
                    }
                """.trimIndent(),
                "8\n"
            ),
            Arguments.of(
                "conditional expression",
                """
                    void main() {
                        var names = java.util.List.of("Anne", "Benjamin", "Cici");
                        int result = true ? names.stream().mapToInt(String::length).reduce(0, Math::max) : -1;
                        System.out.println(result);
                    }
                """.trimIndent(),
                "8\n"
            ),
            Arguments.of(
                "multiple declarators",
                """
                    void main() {
                        var names = java.util.List.of("Anne", "Benjamin", "Cici");
                        int result = names.stream().mapToInt(String::length).reduce(0, Math::max), other = 1;
                        System.out.println(result + other);
                    }
                """.trimIndent(),
                "9\n"
            ),
            Arguments.of(
                "nested ordinary method argument",
                """
                    void main() {
                        var names = java.util.List.of("Anne", "Benjamin", "Cici");
                        System.out.println(Integer.toString(names.stream().mapToInt(String::length).reduce(0, Math::max)));
                    }
                """.trimIndent(),
                "8\n"
            )
        )

        private val storedStreamFixtures = listOf(
            StoredStreamFixture(
                streamType = "java.util.stream.Stream<Integer>",
                factoryExpression = "java.util.stream.Stream.of(4, 8, 4)",
                sourceValues = listOf("4", "8", "4"),
                reductions = listOf(
                    StoredStreamReduction("reduce(Math::max)", "Optional[8]", "8"),
                    StoredStreamReduction("reduce(0, Math::max)", "8", "8"),
                    StoredStreamReduction("reduce(0, Math::max, Math::max)", "8", "8")
                )
            ),
            StoredStreamFixture(
                streamType = "java.util.stream.IntStream",
                factoryExpression = "java.util.stream.IntStream.of(4, 8, 4)",
                sourceValues = listOf("4", "8", "4"),
                reductions = listOf(
                    StoredStreamReduction("reduce(Math::max)", "OptionalInt[8]", "8"),
                    StoredStreamReduction("reduce(0, Math::max)", "8", "8")
                )
            ),
            StoredStreamFixture(
                streamType = "java.util.stream.LongStream",
                factoryExpression = "java.util.stream.LongStream.of(4, 8, 4)",
                sourceValues = listOf("4", "8", "4"),
                reductions = listOf(
                    StoredStreamReduction("reduce(Math::max)", "OptionalLong[8]", "8"),
                    StoredStreamReduction("reduce(0, Math::max)", "8", "8")
                )
            ),
            StoredStreamFixture(
                streamType = "java.util.stream.DoubleStream",
                factoryExpression = "java.util.stream.DoubleStream.of(4, 8, 4)",
                sourceValues = listOf("4.0", "8.0", "4.0"),
                reductions = listOf(
                    StoredStreamReduction("reduce(Math::max)", "OptionalDouble[8.0]", "8.0"),
                    StoredStreamReduction("reduce(0, Math::max)", "8.0", "8.0")
                )
            )
        )

        /** Supplies empty, filtered, singleton, and ordinary reduce cases for backend integration tests. */
        @JvmStatic
        fun reduceCompletionCases(): List<Arguments> = listOf(
            ReduceCompletionCase(
                name = "singleton object optional",
                source = """
                    void main() {
                        var result = java.util.stream.Stream.of(8).reduce(Integer::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "Optional[8]\n",
                visualizationResult = "8",
                operationLanes = listOf("of", "reduce")
            ),
            ReduceCompletionCase(
                name = "singleton primitive optional",
                source = """
                    void main() {
                        var result = java.util.stream.Stream.of("Benjamin").mapToInt(String::length).reduce(Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "OptionalInt[8]\n",
                visualizationResult = "8",
                operationLanes = listOf("of", "mapToInt", "reduce")
            ),
            ReduceCompletionCase(
                name = "empty object optional",
                source = """
                    void main() {
                        var result = java.util.stream.Stream.<Integer>empty().reduce(Integer::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "Optional.empty\n",
                visualizationResult = "Optional.empty",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty int optional",
                source = """
                    void main() {
                        var result = java.util.stream.IntStream.empty().reduce(Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "OptionalInt.empty\n",
                visualizationResult = "OptionalInt.empty",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty long optional",
                source = """
                    void main() {
                        var result = java.util.stream.LongStream.empty().reduce(Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "OptionalLong.empty\n",
                visualizationResult = "OptionalLong.empty",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty double optional",
                source = """
                    void main() {
                        var result = java.util.stream.DoubleStream.empty().reduce(Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "OptionalDouble.empty\n",
                visualizationResult = "OptionalDouble.empty",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty nonzero int identity",
                source = """
                    void main() {
                        var result = java.util.stream.IntStream.empty().reduce(7, Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "7\n",
                visualizationResult = "7",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty long identity",
                source = """
                    void main() {
                        var result = java.util.stream.LongStream.empty().reduce(7L, Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "7\n",
                visualizationResult = "7",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty double identity",
                source = """
                    void main() {
                        var result = java.util.stream.DoubleStream.empty().reduce(7.5, Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "7.5\n",
                visualizationResult = "7.5",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "empty three argument object reduction",
                source = """
                    void main() {
                        var result = java.util.stream.Stream.<Integer>empty().reduce(5, Integer::max, Integer::sum);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "5\n",
                visualizationResult = "5",
                operationLanes = listOf("reduce")
            ),
            ReduceCompletionCase(
                name = "all inputs filtered out",
                source = """
                    void main() {
                        var result = java.util.stream.IntStream.of(1, 2).filter(value -> false).reduce(9, Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "9\n",
                visualizationResult = "9",
                operationLanes = listOf("of", "filter", "reduce")
            ),
            ReduceCompletionCase(
                name = "normal multi element reduction",
                source = """
                    void main() {
                        var result = java.util.stream.IntStream.of(4, 8, 4).reduce(0, Math::max);
                        System.out.println(result);
                    }
                """.trimIndent(),
                printedResult = "8\n",
                visualizationResult = "8",
                operationLanes = listOf("of", "reduce"),
                expectedReduceMarbles = 3
            )
        ).map { Arguments.of(it.name, it) }
    }
}
