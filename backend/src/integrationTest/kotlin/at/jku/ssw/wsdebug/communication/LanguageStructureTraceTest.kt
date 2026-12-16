package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.compilation.ast.lang.*
import at.jku.ssw.wsdebug.debugger.MAX_STACK_DEPTH_EXCEEDED_MESSAGE
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Runs the test programs for Java language structures (loops, conditionals, switch, exceptions, recursion,
 * pattern matching, ...) and checks the order of the executed lines and the program output.
 */
internal class LanguageStructureTraceTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testWhile(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/While", listOf("While.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testFor(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/For", listOf("For.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testDoWhile(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/DoWhile", listOf("DoWhile.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testBlockEscapingDoWhile(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/BlockEscapingDoWhile", listOf("BlockEscapingDoWhile.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testEscapeLoop(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/EscapeLoop", listOf("EscapeLoop.java"), checkAst = false, testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testForContinue(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ForContinue", listOf("ForContinue.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testForReplacement(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ForReplacement", listOf("ForReplacement.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testReturnFromFor(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ReturnFromFor", listOf("ReturnFromFor.java"), testFlags = testFlags)
    }


    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSpecialChars(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/SpecialChars", listOf("SpecialChars.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testIfElse(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/IfElse", listOf("IfElse.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testRecursion(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/Recursion", listOf("Recursion.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSingleLineNestedIf(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/SingleLineNestedIf", listOf("SingleLineNestedIf.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testForLines1(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ForLines1", listOf("ForLines1.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testForLines2(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ForLines2", listOf("ForLines2.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSwitchExpression(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/SwitchExpression", listOf("SwitchExpression.java"), checkAst = false, testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSwitchStmt(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/SwitchStmt", listOf("SwitchStmt.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testArraysContainingNull(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/ArraysContainingNull", listOf("ArraysContainingNull.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testExceptions(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/Exceptions", listOf("Exceptions.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testIllegalArrayAccess(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/IllegalArrayAccess", listOf("IllegalArrayAccess.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testDefaultConstructor(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/DefaultConstructor", listOf("pack/DefaultConstructor.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testStaticInner(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("${BASIC_LANGUAGE_STRUCTURES}/StaticInner", listOf("StaticInner.java"), testFlags = testFlags)
    }

    // The problem with this code is that the final array creation takes more than one second, thus the backend assumes we are waiting for input.
    // The stepping is immediately ended, before ever creating the OutOfMemory exception.
    // The test might be enabled again if we ever implemented a better "waiting for input" detection mechanism instead of a timout-based one (JW-887).
    /*
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun outOfMemory(testFlags: TestFlags) {
        val directoryPath = "$MISC/Errors/OutOfMemory"
        val className = "OutOfMemory.java"

        val compileResult = requestCompile(listOf(createFilePathAndContent(directoryPath, className)))
        assertEquals(TaskResult.SUCCESS, compileResult.status)

        val stepRequest = RunToLine(111, className)
        val stepResponse = request(stepRequest)
        assert(stepResponse is StepResultResponse)
        assert((stepResponse as StepResultResponse).data.traceStates.size > 1)
        assert(stepResponse.data.traceStates.last().error.contains("java.lang.OutOfMemoryError")) {
            "Last trace state was not the expected OutOfMemoryError (as identified by error text) but program output is\n" + stepResponse.data.traceStates.map {
                it.input + it.output + it.error
            }.joinToString("\n")
        }
    } */

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun stackOverflow(testFlags: TestFlags) {
        val directoryPath = "$MISC/Errors/StackOverflow"
        val className = "StackOverflow.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val response = request(StepOver(1))
        assert(response is ErrorResponse)
        assertEquals("Error while processing request: $MAX_STACK_DEPTH_EXCEEDED_MESSAGE", (response as ErrorResponse).error)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun umlaut(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$MISC/Umlaut", listOf("Umlaut.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testPatternMatching(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/PatternMatching.java", "PatternMatching.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSyntaxEdgeCases(testFlags: TestFlags) {
        val path = "$AST/SyntaxEdgeCases"
        val response = requestCompile(listOf(createFilePathAndContent(path, "SyntaxEdgeCases.java")))
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        response as CompileSuccessResponse
        assertEquals(1, response.data.asts.size)
        val ast = response.data.asts[0]
        val astDescendents = ast.file.descendents()

        val userDefinedMethods = astDescendents.filterIsInstance<Method>().filter { it.begin <= it.end } // some implicit constructors with end = 0 are added during analysis
        val methodBeginLines = setOf(59, 29, 36, 42, 48, 53)
        assertIterableEquals(methodBeginLines, userDefinedMethods.map { it.begin }.toSet())
        val methodEndLines = setOf(143, 33, 39, 45, 50, 55)
        assertIterableEquals(methodEndLines, userDefinedMethods.map { it.end }.toSet())
        val conditions = listOf("x < y?", "x == y?", "int i = 0; i < numbers.length; i++", "j < numbers.length", "k < numbers.length")
        assertIterableEquals(conditions, astDescendents.filterIsInstance<Conditional>().map { it.condition })
        astDescendents.filterIsInstance<Method>().map { it.begin }
    }

    /** [JW-922] The syntax tree names the declaration line of each static field, so the Event History View can list its initial value there. */
    @Test
    fun testStaticFieldLines() {
        val source = """
            public class HelloWorld {
                static int counter = 5;
                int instanceField = 1;
                static String name;
                interface Limits {
                    int MAX = 3;
                }
                enum Color {
                    RED, GREEN;
                    static int count = 2;
                }
                public static void main(String[] args) {
                }
            }
        """.trimIndent()
        val response = requestCompile(listOf(FilepathAndContent("HelloWorld.java", source)))
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        val classes = (response as CompileSuccessResponse).data.asts.single().file.classes.associateBy { it.name }
        assertEquals(mapOf("counter" to 2, "name" to 4), classes.getValue("HelloWorld").staticFieldLines)
        assertEquals(mapOf("MAX" to 6), classes.getValue("HelloWorld\$Limits").staticFieldLines)
        assertEquals(mapOf("RED" to 9, "GREEN" to 9, "count" to 10), classes.getValue("HelloWorld\$Color").staticFieldLines)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSteppingLogic(testFlags: TestFlags) {
        val response1 = requestCompile(
            listOf(
                createFilePathAndContent("$BASIC_LANGUAGE_STRUCTURES/SteppingLogic", "Sum1.java"),
            )
        )
        assertTrue(response1 is CompileSuccessResponse)
        var response: Response
        val sizes1 = mutableListOf<Int>()
        while (true) {
            response = request(StepOver(1))
            if (response !is StepResultResponse || !response.data.isVMRunning) break
            sizes1.add(response.data.traceStates.size)
        }

        val response2 = requestCompile(
            listOf(
                createFilePathAndContent("$BASIC_LANGUAGE_STRUCTURES/SteppingLogic", "Sum2.java"),
            )
        )
        assertTrue(response2 is CompileSuccessResponse)
        val sizes2 = mutableListOf<Int>()
        while (true) {
            response = request(StepOver(1))
            if (response !is StepResultResponse || !response.data.isVMRunning) break
            sizes2.add(response.data.traceStates.size)
        }

        assertIterableEquals(sizes1, sizes2)
    }
}
