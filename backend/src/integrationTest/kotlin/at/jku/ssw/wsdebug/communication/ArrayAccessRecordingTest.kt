package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.compilation.instrumentation.ArrayAccessTarget
import at.jku.ssw.wsdebug.compilation.instrumentation.VariableTarget
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks the recorded array accesses, which the Array View shows.
 */
internal class ArrayAccessRecordingTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testArrayAccessIsAssignmentTarget(testFlags: TestFlags) {
        val trace = fullTrace("$ARRAY_ACCESS_TRACING/ArrayAccessIsAssignmentTarget/Code/ArrayAccessIsAssignmentTarget.java", testFlags = testFlags)

        val accesses = trace.flatMap { state -> state.stack.last().arrayAccessValues }

        val isIdxAssignment = listOf(true, false, false, true, true, false, true)

        isIdxAssignment.forEachIndexed { idx, value ->
            assertTrue(
                accesses.any { it.evaluated && it.indexValues[0] == idx && it.arrayAccess.isWrittenTo == value }
            )
        }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testArrayAccessRecording(testFlags: TestFlags) {
        val trace = fullTrace("$ARRAY_ACCESS_TRACING/ArrayAccessRecording/Code/ArrayAccessRecording.java", testFlags = testFlags)

        val evaluatedIndexExpressions = listOf(
            "0",
            "0",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
            "size - i",
        )

        assertIterableEquals(
            evaluatedIndexExpressions,
            trace.flatMap { it.stack.last().arrayAccessValues }
                .filter { it.evaluated }
                .map { it.arrayAccess.indexExpressions[0].expression })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testArrayAccessIsVariable(testFlags: TestFlags) {
        val trace = fullTrace("$ARRAY_ACCESS_TRACING/ArrayAccessIsVariable/Code/ArrayAccessIsVariable.java", testFlags = testFlags)

        val target = listOf(true, false, false, true, false)

        assertIterableEquals(target, trace.flatMap { it.stack.last().arrayAccessValues }.filter { it.evaluated }.map { it.arrayAccess.indexExpressions[0].isVariable })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultiDimensionalArrayAccess(testFlags: TestFlags) {
        val directoryPath = "$ARRAY_ACCESS_TRACING/MultiDimensionalArrayAccess"
        val trace = fullTrace("$directoryPath/Code/MultiDimensionalArrayAccess.java", testFlags = testFlags)

        val evaluatedTopStackArrayAccesses = trace.flatMap { it.stack.last().arrayAccessValues }.filter { it.evaluated }


        getResourceAsReader("$directoryPath/", "lines.txt")
            ?.readLines()
            ?.map { Integer.parseInt(it) }
            ?.toMutableList()
            ?.let { lines -> assertLineNumbersEqual(trace, lines) }

        getResourceAsReader("$directoryPath/", "output.txt")
            ?.readText()
            ?.let { output -> assertOutputEquals(trace, output) }

        val evaluatedDim0IndexExpressions = listOf(
            "1",
            "2",
            "count",
            "count+1",
            "count++",
            "count",
            "++count",
            "1",
            "2",
            // foo()[0] not recorded
            "2", // really?
            "1",
            "a[2] = 0",
            "2"
        )

        assertIterableEquals(
            evaluatedDim0IndexExpressions.map { expression -> expression.filterNot { it.isWhitespace() } },
            evaluatedTopStackArrayAccesses.map { access -> access.arrayAccess.indexExpressions[0].expression.filterNot { it.isWhitespace() } })

        val evaluatedDim1IndexExpressions = listOf(
            "1",
            "2",
            "bar()"
        )

        assertIterableEquals(
            evaluatedDim1IndexExpressions,
            evaluatedTopStackArrayAccesses.filter { it.arrayAccess.indexExpressions.size > 1 }.map { it.arrayAccess.indexExpressions[1].expression })

        val evaluatedAssignmentTargetIds = listOf(
            null,
            0,
            null,
            2,
            null,
            4,
            5,
            null,
            11,
            null,
            null,
            null,
            null
        )

        assertIterableEquals(
            evaluatedAssignmentTargetIds,
            evaluatedTopStackArrayAccesses
                .map { it.arrayAccess.assignmentTarget }
                .map { if (it is ArrayAccessTarget) it.id else null }
        )

        val evaluatedIsAssignmentTarget = listOf(
            true,
            false,
            true,
            false,
            true,
            true,
            false,
            true,
            false,
            false,
            true,
            false,
            true
        )

        assertIterableEquals(
            evaluatedIsAssignmentTarget,
            evaluatedTopStackArrayAccesses.map { it.arrayAccess.isWrittenTo })

        val evaluatedDim0IndexValues = listOf(
            1,
            2,
            0,
            1,
            0,
            1,
            2,
            1,
            2,
            2,
            1,
            0,
            2
        )

        assertIterableEquals(
            evaluatedDim0IndexValues,
            evaluatedTopStackArrayAccesses.map { it.indexValues[0] })

        val evaluatedDim1IndexValues = listOf(
            1,
            2,
            1
        )

        assertIterableEquals(
            evaluatedDim1IndexValues,
            evaluatedTopStackArrayAccesses.filter { it.indexValues.size > 1 }.map { it.indexValues[1] })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testArrayAccessSourceTargetVariables(testFlags: TestFlags) {
        val directoryPath = "$ARRAY_ACCESS_TRACING/ArrayAccessSourceTargetVariables"
        val trace = fullTrace("$directoryPath/Code/ArrayAccessSourceTargetVariables.java", testFlags = testFlags)

        val evaluatedTopStackArrayAccesses = trace.flatMap { it.stack.last().arrayAccessValues }.filter { it.evaluated }


        getResourceAsReader("$directoryPath/", "lines.txt")
            ?.readLines()
            ?.map { Integer.parseInt(it) }
            ?.toMutableList()
            ?.let { lines -> assertLineNumbersEqual(trace, lines) }

        val targets = listOf(
            null,
            ArrayAccessTarget(0),
            VariableTarget("i"),
            VariableTarget("j"),
            VariableTarget("i"),
            VariableTarget("j"),
            null,
            null,
            ArrayAccessTarget(7),
        )

        val sources = listOf(
            listOf(),
            listOf(),
            listOf(),
            listOf(),
            listOf(),
            listOf(),
            listOf("i", "j"),
            listOf("i", "j"),
            listOf(),
        )

        assertEquals(sources.size, evaluatedTopStackArrayAccesses.size, "Wrong number of source variables")
        assertEquals(targets.size, evaluatedTopStackArrayAccesses.size, "Wrong number of target variables")

        sources.forEachIndexed { index, vars ->
            assertIterableEquals(
                vars, evaluatedTopStackArrayAccesses[index].arrayAccess.assignmentSourceVariableNames, "Wrong source " +
                        "variable names at step $index"
            )
        }
        assertIterableEquals(targets, evaluatedTopStackArrayAccesses.map { it.arrayAccess.assignmentTarget })
    }
}
