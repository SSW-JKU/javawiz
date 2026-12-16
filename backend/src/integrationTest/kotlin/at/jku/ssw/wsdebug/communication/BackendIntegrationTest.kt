package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.compilation.ast.AstItem
import at.jku.ssw.wsdebug.compilation.ast.CONSTRUCTOR_NAME
import at.jku.ssw.wsdebug.compilation.ast.lang.*
import at.jku.ssw.wsdebug.debugger.recording.HeapObject
import at.jku.ssw.wsdebug.debugger.recording.TraceState
import at.jku.ssw.wsdebug.debugger.vm.VirtualMachine.Companion.INTERNAL_CLASS_PATTERNS
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import java.io.InputStreamReader
import java.net.InetSocketAddress
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach

/**
 * Base class of the backend integration tests. It starts a backend server before each test and stops it
 * afterwards, and offers the helpers that compile a test program, run it, and check its trace. JUnit runs the
 * `@BeforeEach` and `@AfterEach` methods of this class for every test of a subclass.
 */
internal abstract class BackendIntegrationTest {
    private lateinit var server: DebugWebSocketServer

    @BeforeEach
    fun setUp() {
        server = DebugWebSocketServer(InetSocketAddress(PORT))
        server.start()
    }

    @AfterEach
    fun tearDown() {
        server.stop()
    }

    protected fun request(req: Request): Response {
        return server.generateResponse(jacksonObjectMapper().writeValueAsString(req))
    }

    protected fun requestCompile( // method for setting common default parameters
        classContents: List<FilepathAndContent>, vscExtensionActive: Boolean = false, internalClassPatterns: List<String>? = null,
        openEditorLocalUri: String? = null,
        heapTraversalStopPatterns: List<String>? = internalClassPatterns,
        dataStructurePatterns: List<String>? = emptyList()
    ): Response {
        return request(
            // dataStructurePatterns defaults to emptyList() so tests preserve pre-split behavior.
            Compile(classContents, vscExtensionActive, internalClassPatterns, heapTraversalStopPatterns, dataStructurePatterns, openEditorLocalUri)
        )
    }

    protected fun fullTrace(
        classContents: List<FilepathAndContent>, vscExtensionActive: Boolean = false, checkAst: Boolean = true, internalClassPatterns: List<String>? = null,
        openEditorLocalUri: String? = null,
        testFlags: TestFlags,
        heapTraversalStopPatterns: List<String>? = internalClassPatterns,
        dataStructurePatterns: List<String>? = emptyList()
    ):
            List<TraceState> {
        val response = requestCompile(
            classContents,
            vscExtensionActive,
            internalClassPatterns,
            openEditorLocalUri,
            heapTraversalStopPatterns,
            dataStructurePatterns
        )



        if (response is ErrorResponse) {
            error(response.error)
        }
        if (response is CompileFailResponse) {
            error(response.error)
        }
        if (checkAst) {
            val files = (response as CompileSuccessResponse).data.asts.map { it.file }
            assertCorrectMethodCallOffsets(files)
            assertCorrectMethodCallLengths(files)
            checkEndOfStatementList(files)
        }
        val firstStates = (response as CompileSuccessResponse).data.firstStepResult.traceStates

        val result = request(
            RunToEnd()
        )
        assert(result is StepResultResponse) {
            (result as? ErrorResponse)?.error ?: result.toString()
        }

        return firstStates + (result as StepResultResponse).data.traceStates
    }

    protected fun fullTrace(path: String, testFlags: TestFlags): List<TraceState> {
        val file = FilepathAndContent(
            path.split("Code/")[1], javaClass.getResourceAsStream(
                path
            )?.reader(Charsets.UTF_8)?.readText() ?: error("file $path not found")
        )

        return fullTrace(
            listOf(file),
            vscExtensionActive = true,
            testFlags = testFlags
        )
    }

    protected fun assertLineNumbersEqual(trace: List<TraceState>, lineNumbers: MutableList<Int>) {
        val actual = trace.map { it.line }.toMutableList()

        if (actual.size < lineNumbers.size) {
            // to many lines recorded
            actual += buildList { repeat(lineNumbers.size - actual.size) { add(-1) } }
        } else if (lineNumbers.size < actual.size) {
            // not enough lines recorded
            lineNumbers += buildList { repeat(actual.size - lineNumbers.size) { add(-1) } }
        }
        assertIterableEquals(lineNumbers, actual) {
            "line numbers differ:\n" +
                    lineNumbers
                        .zip(actual) { e, a ->
                            String.format(
                                "%3s %3s %s",
                                if (e != -1) e.toString() else "N/A",
                                if (a != -1) a.toString() else "N/A",
                                if (e != a) "!" else ""
                            )
                        }
                        .joinToString("\n")

        }
    }

    protected fun assertOutputEquals(trace: List<TraceState>, output: String) {
        val traceOutput = trace.joinToString("") { it.output }
        assertEquals(output, traceOutput) { "incorrect output" }
    }

    protected fun assertNumberOfEvaluatedConditionsInTopStackFrameEquals(trace: List<TraceState>, expected: List<Int>) {
        val actual = trace.map { traceState ->
            traceState.stack.last().conditionValues.filter { it.evaluated }.size
        }

        assertEquals(expected.size, actual.size) { "number of evaluated conditions in the top stack frame not equal" }

        expected.forEachIndexed { index, value -> assertEquals(value, actual[index]) { "evaluated condition not equal" } }
    }

    protected fun compiles(filePath: String, className: String, vscExtensionActive: Boolean = false, testFlags: TestFlags): Boolean {
        return compiles(listOf(Pair(filePath, className)), vscExtensionActive, testFlags)
    }

    protected fun compiles(filePathsAndClassNames: List<Pair<String, String>>, vscExtensionActive: Boolean = false, testFlags: TestFlags): Boolean {
        val files = filePathsAndClassNames.map { (filePath, className) ->
            FilepathAndContent(
                className,
                javaClass.getResourceAsStream(filePath)
                    ?.reader()
                    ?.readText()
                    ?: error("could not find file $filePath in resources")
            )
        }
        val result = requestCompile(files, vscExtensionActive)
        println(result)
        return result.status == TaskResult.SUCCESS
    }

    protected fun assertErrorEquals(trace: List<TraceState>, error: String) {
        val traceError = trace.joinToString("") { it.error }
        assertEquals(error, traceError) {
            listOf("incorrect error:", traceError, "expected error:", error).joinToString("\n")
        }
    }

    protected fun createFilePathAndContent(directoryPath: String, name: String): FilepathAndContent {
        return FilepathAndContent(
            name,
            getResourceAsReader("$directoryPath/Code/", name)?.readText() ?: error("file $name not found in $directoryPath")
        )
    }

    protected fun callRunToEndAndCompareTestcaseMetadataFiles(
        directoryPath: String,
        classNames: List<String>,
        vscExtensionActive: Boolean = false,
        checkAst: Boolean = true,
        internalClassPatterns: List<String>? = null,
        openEditorLocalUri: String? = null,
        testFlags: TestFlags
    ): List<TraceState> { // path within
        // resources folder, contains all assets for a test case
        val classContents = classNames.map { name ->
            createFilePathAndContent(directoryPath, name)
        }

        val trace =
            fullTrace(classContents, vscExtensionActive = vscExtensionActive, checkAst = checkAst, internalClassPatterns = internalClassPatterns, openEditorLocalUri, testFlags)

        // Check if lines have been executed in correct order if lines.txt is present in directoryPath
        getResourceAsReader(directoryPath, "lines.txt")
            ?.readLines()
            ?.map { Integer.parseInt(it) }
            ?.toMutableList()
            ?.let { lines -> assertLineNumbersEqual(trace, lines) }

        // Check if output is correct if output.txt is present in directoryPath
        getResourceAsReader(directoryPath, "output.txt")
            ?.readText()
            ?.let { output -> assertOutputEquals(trace, output) }

        // Check if error output is correct if error.txt is present in directoryPath
        getResourceAsReader(directoryPath, "error.txt")
            ?.readText()
            ?.let { error -> assertErrorEquals(trace, error) }

        // Check if number of evaluated conditions is correct if numberOfEvaluatedConditionsInTopStackFrame.txt is present in directoryPath
        getResourceAsReader(directoryPath, "numberOfEvaluatedConditionsInTopStackFrame.txt")
            ?.readLines()
            ?.map { Integer.parseInt(it) }
            ?.let { nEvaluated -> assertNumberOfEvaluatedConditionsInTopStackFrameEquals(trace, nEvaluated) }

        return trace
    }

    protected fun getResourceAsReader(directoryPath: String, resource: String): InputStreamReader? {
        return javaClass.getResourceAsStream("$directoryPath/$resource")?.reader(Charsets.UTF_8)
    }

    protected fun assertCorrectMethodCallOffsets(asts: List<AstFile>) {
        val items = asts.flatMap { it.descendents() }

        items.filterIsInstance<Conditional>().forEach { conditional ->
            conditional.methodCallExpressions.forEach { // filter our constructors
                assert(conditional.condition.substring(it.deltaBegin).startsWith(it.name)) {
                    "${conditional.condition} does not have method call expression \"${it.name}\" at offset ${it.deltaBegin}"
                }
            }
        }

        items.filterIsInstance<Statement>().forEach { statement ->
            statement.methodCallExpressions.filter { it.candidates.isNotEmpty() }.filter { it.name != "<init>" }.forEach {
                assert(
                    statement.code.substring(it.deltaBegin).startsWith(it.name)
                ) { "${statement.code} does not have method call expression \"${it.name}\" at offset ${it.deltaBegin}" }
            }
        }
    }

    protected fun assertCorrectMethodCallLengths(asts: List<AstFile>) {
        val items = asts.flatMap { it.descendents() }
        val methodCallExpressions = buildSet {
            items.filterIsInstance<Conditional>().forEach { item -> addAll(item.methodCallExpressions) }
            items.filterIsInstance<Statement>().forEach { item -> addAll(item.methodCallExpressions) }
        }

        methodCallExpressions.forEach { expression ->
            if (expression.name == CONSTRUCTOR_NAME) {
                assertTrue(expression.length > 4) // length should be at least the length of the constructor call "this"
            } else {
                assertEquals(expression.length, expression.name.length)
            }
        }

    }

    protected fun AstItem.descendents(): List<AstItem> = listOf(this) + when (this) {
        is AstFile -> classes.flatMap { it.descendents() }
        is Block -> statements.flatMap { it.descendents() }
        is CatchClause -> body.descendents()
        is Class -> methods.flatMap { it.descendents() }
        is IfStatement -> trueCase.descendents() + (falseCase?.descendents() ?: listOf()) + methodCallExpressions
        is Method -> body.descendents()
        is Statement -> methodCallExpressions
        is Switch -> entries.flatMap { it.descendents() } + listOfNotNull(defaultEntry).flatMap { it.descendents() }
        is SwitchEntry -> block.descendents()
        is TryCatchFinally -> (listOf(tryBlock) + catchClauses).flatMap { it.descendents() }
        is Conditional -> trueCase.descendents()
        else -> error("unknown ast item type")

    }

    protected fun checkEndOfStatementList(asts: List<AstFile>) {
        asts.flatMap { it.descendents() }.asSequence().filterIsInstance<Method>().map { decl ->
            decl.body.statements.lastOrNull()
        }.filterNotNull()
            .filterIsInstance<Statement>()
            .filter { it.type == StatementType.OTHER }.toList()
            .forEach {
                assert(it.endOfStatementList) { "${it.code} should be last statement within method" }
            }

        asts.flatMap { it.descendents() }.filterIsInstance<Method>()
            .filter { it.body.statements.none { stmt -> stmt is Conditional || stmt is Switch } }
            .flatMap { decl ->
                // A constructor whose only statement was the `super();` that javac adds has an empty body.
                decl.body.statements.dropLast(1)
            }
            .filterIsInstance<Statement>()
            .filter { it.type == StatementType.OTHER }
            .forEach {
                assert(!it.endOfStatementList) { "${it.code} should not be last statement within method" }
            }
    }


    /** Runs [source] as `[className].java` with the production default patterns. */
    protected fun fullTraceWithDefaultPatterns(className: String, source: String, testFlags: TestFlags): List<TraceState> =
        fullTrace(
            listOf(FilepathAndContent("$className.java", source.trimIndent())),
            vscExtensionActive = true,
            checkAst = false,
            internalClassPatterns = INTERNAL_CLASS_PATTERNS,
            testFlags = testFlags,
            dataStructurePatterns = null
        )

    protected fun HeapObject.fieldValue(name: String) = fields.single { it.name == name }.value

    companion object {
        const val PORT = 0 // use an ephemeral port, as we never connect to the server
        const val TEST_CASES = "/TestCases"
        const val BASIC_LANGUAGE_STRUCTURES = "$TEST_CASES/BasicLanguageStructures"
        const val MULTI_FILE_HANDLING = "$TEST_CASES/MultiFileHandling"
        const val ARRAY_ACCESS_TRACING = "$TEST_CASES/ArrayAccessTracing"
        const val MISC = "$TEST_CASES/Misc"
        const val AST = "$TEST_CASES/Ast"
        const val INPUT = "$TEST_CASES/Input"
        const val INVIZ = "$TEST_CASES/InViz"
        const val STREAM_VISUALIZATION = "$TEST_CASES/StreamVisualization"
    }
}
