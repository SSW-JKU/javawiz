package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.debugger.recording.InputBufferInfo
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.time.Duration
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertTimeoutPreemptively
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks console input: reading through `In` and `Scanner`, input sent before or while the program waits,
 * and the input buffer that the Input View shows.
 */
internal class InputTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun stepOverWithEarlyInput(testFlags: TestFlags) {
        val directoryPath = "$INPUT/StepOverWithInput"
        val className = "StepOverWithInput.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))
        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)

        assertNull((inputResponse1 as InputResponse).data)
        assertEquals(TaskKind.INPUT, inputResponse1.request.task)

        val stepRequest1 = StepOver(1)
        val stepResponse1 = request(stepRequest1)

        assertEquals(3, (stepResponse1 as StepResultResponse).data.traceStates.size)
        assertEquals(8, stepResponse1.data.traceStates[0].line)
        assertEquals(9, stepResponse1.data.traceStates[1].line)
        assertEquals(4, stepResponse1.data.traceStates[2].line)

        val stepRequest2 = StepOver(1)
        val stepResponse2 = request(stepRequest2)

        assertEquals(1, (stepResponse2 as StepResultResponse).data.traceStates.size)
        assertEquals(5, stepResponse2.data.traceStates[0].line)

        val stepRequest3 = StepOver(1)
        val stepResponse3 = request(stepRequest3)

        assertEquals(0, (stepResponse3 as StepResultResponse).data.traceStates.size)
        assertFalse(stepResponse3.data.isVMRunning)
    }


    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun stepOverWithBlockingInput(testFlags: TestFlags) {
        val directoryPath = "$INPUT/StepOverWithInput"
        val className = "StepOverWithInput.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val stepRequest1 = StepOver(1)
        val stepResponse1 = request(stepRequest1)

        // Stepping into the method in front of readInt()
        // readInt() then is blocking
        assertEquals(1, (stepResponse1 as StepResultResponse).data.traceStates.size)
        assertEquals(8, stepResponse1.data.traceStates[0].line)

        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)

        assertNotNull((inputResponse1 as InputResponse).data)
        assertEquals(2, inputResponse1.data!!.traceStates.size)
        assertEquals(9, inputResponse1.data.traceStates[0].line)
        assertEquals(4, inputResponse1.data.traceStates[1].line)
        assertEquals(TaskKind.INPUT, inputResponse1.request.task)

        val stepRequest2 = StepOver(1)
        val stepResponse2 = request(stepRequest2)

        assertEquals(1, (stepResponse2 as StepResultResponse).data.traceStates.size)
        assertEquals(5, stepResponse2.data.traceStates[0].line)

        val stepRequest3 = StepOver(1)
        val stepResponse3 = request(stepRequest3)

        assertEquals(0, (stepResponse3 as StepResultResponse).data.traceStates.size)
        assertFalse(stepResponse3.data.isVMRunning)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun inputIsPreservedAcrossHiddenRecordConstructorState(testFlags: TestFlags) {
        val directoryPath = "$INPUT/RecordConstructorInput"
        val className = "ProblemDemo.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val runResponse = request(RunToEnd())
        assertTrue((runResponse as StepResultResponse).data.isWaitingForInput)

        val input = "Anna"
        val inputResponse = request(Input(input))
        val traceStates = (inputResponse as InputResponse).data?.traceStates

        assertNotNull(traceStates)
        assertTrue(traceStates!!.any { it.input == "$input\n" }) {
            "No emitted trace state contained the submitted input"
        }
    }

    // JW-675: JavaWiz must wrap System.in before user fields capture it, or real input waits go unnoticed. A read that
    // bypasses the wrapper is never reported, so the time limit ends the test instead of waiting forever.
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun staticScannerFieldInput(testFlags: TestFlags) {
        assertInputWaitThroughField("$INPUT/StaticScannerField", "StaticScannerField.java", "StaticScannerField")
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun compactSourceFieldInput(testFlags: TestFlags) {
        assertInputWaitThroughField("$INPUT/CompactSourceField", "CompactSourceField.java", "CompactSourceField")
    }

    private fun assertInputWaitThroughField(directoryPath: String, className: String, mainClass: String) {
        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val runResult = assertTimeoutPreemptively(Duration.ofSeconds(5), "the input wait was not reported within 5 s") {
            (request(RunToEnd()) as StepResultResponse).data
        }

        assertTrue(runResult.isWaitingForInput) { "the read through the field was not reported as an input wait" }

        val inputResult = (request(Input("7")) as InputResponse).data
        assertNotNull(inputResult)
        val traceStates = runResult.traceStates + inputResult!!.traceStates
        assertTrue(traceStates.joinToString("") { it.output }.contains("read 7"))
        // The field that installs the input tracker belongs to JavaWiz and must not appear in the Memory View.
        traceStates.flatMap { it.loadedClasses }.filter { it.`class` == mainClass }.forEach { loadedClass ->
            assertTrue(loadedClass.staticFields.none { it.name.startsWith("\$javaWiz") }) {
                "JavaWiz's own field is visible in $mainClass: ${loadedClass.staticFields.map { it.name }}"
            }
        }
    }

    @Test
    fun slowCallAfterInputDoesNotEndStepEarly() {
        requestCompile(listOf(createFilePathAndContent("$INPUT/SlowAfterInput", "SlowAfterInput.java")))
        assertTrue((request(RunToEnd()) as StepResultResponse).data.isWaitingForInput)

        val result = (request(Input("x")) as InputResponse).data
        assertNotNull(result)
        assertFalse(result!!.isVMRunning) { "the program did not run to its end after the input" }
        assertTrue(result.traceStates.joinToString("") { it.output }.contains("read x"))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun runToEndWithEarlyInput(testFlags: TestFlags) {
        val directoryPath = "$INPUT/RunToEndWithInput"
        val className = "RunToEndWithInput.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)

        assertNull((inputResponse1 as InputResponse).data)

        val inputRequest2 = Input("2")
        val inputResponse2 = request(inputRequest2)

        assertNull((inputResponse2 as InputResponse).data)

        val inputRequest3 = Input("3")
        val inputResponse3 = request(inputRequest3)

        assertNull((inputResponse3 as InputResponse).data)

        val stepRequest1 = RunToEnd()
        val stepResponse1 = request(stepRequest1)

        assertLineNumbersEqual(
            (stepResponse1 as StepResultResponse).data.traceStates, mutableListOf(
                4,
                5,
                6,
                7,
                8,
                9,
                10,
                16,
                17,
                18,
                19,
                11,
                12,
                13
            )
        )

        val stepRequest2 = RunToEnd()
        val stepResponse2 = request(stepRequest2)

        assertEquals(0, (stepResponse2 as StepResultResponse).data.traceStates.size)
        assertFalse(stepResponse2.data.isVMRunning)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun runToEndWithBlockingInput(testFlags: TestFlags) {
        val directoryPath = "$INPUT/RunToEndWithInput"
        val className = "RunToEndWithInput.java"

        requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        val stepRequest1 = RunToEnd()
        val stepResponse1 = request(stepRequest1)

        assertEquals(3, (stepResponse1 as StepResultResponse).data.traceStates.size)
        assertLineNumbersEqual(
            stepResponse1.data.traceStates, mutableListOf(
                4,
                5,
                6
            )
        )

        val inputRequest1 = Input("1")
        val inputResponse1 = request(inputRequest1)

        assertNotNull((inputResponse1 as InputResponse).data)
        assertEquals(3, inputResponse1.data!!.traceStates.size)
        assertLineNumbersEqual(
            inputResponse1.data.traceStates, mutableListOf(
                7,
                8,
                9
            )
        )
        assertEquals(TaskKind.INPUT, inputResponse1.request.task)

        val inputRequest2 = Input("2")
        val inputResponse2 = request(inputRequest2)

        assertNotNull((inputResponse2 as InputResponse).data)
        assertEquals(3, inputResponse2.data!!.traceStates.size)
        assertLineNumbersEqual(
            inputResponse2.data.traceStates, mutableListOf(
                10,
                16,
                17
            )
        )
        assertEquals(TaskKind.INPUT, inputResponse2.request.task)

        val inputRequest3 = Input("3")
        val inputResponse3 = request(inputRequest3)

        assertNotNull((inputResponse3 as InputResponse).data)
        assertEquals(5, inputResponse3.data!!.traceStates.size)
        assertLineNumbersEqual(
            inputResponse3.data.traceStates, mutableListOf(
                18,
                19,
                11,
                12,
                13
            )
        )
        assertEquals(TaskKind.INPUT, inputResponse3.request.task)

        val stepRequest2 = RunToEnd()
        val stepResponse2 = request(stepRequest2)

        assertEquals(0, (stepResponse2 as StepResultResponse).data.traceStates.size)
        assertFalse(stepResponse2.data.isVMRunning)
    }

    // Disabled; JW-887 decides whether to enable or remove it.
    /*
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testInVizInTest(testFlags: TestFlags) {
        val name = "InTest"
        val dir = "$INVIZ/$name"
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(dir, listOf("$name.java"), testFlags = testFlags)

        val inputBufferInfoFileName = buildString {
            append("inputbufferinfos")
            append(
                if (System.lineSeparator() == "\n")
                    "LF"
                else
                    "CR"
            )
            append(".txt")
        }

        val inputBufferInfo = jacksonObjectMapper()
            .readValue<List<InputBufferInfo>>(
                getResourceAsReader("$dir/", inputBufferInfoFileName)!!
            )

        assertIterableEquals(inputBufferInfo, trace.map { it.inputBufferInfo })
    }
     */

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testWrongInClass(testFlags: TestFlags) {
        val name = "WrongInClass"
        val dir = "$INVIZ/$name"
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(dir, listOf("$name.java"), testFlags = testFlags)
        assert(trace.last().loadedClasses.any { it.`class` == name })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testInInsideInout(testFlags: TestFlags) {
        val name = "InInsideInout"
        val dir = "$INVIZ/$name"
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(dir, listOf("$name.java", "inout/In.java"), vscExtensionActive = true, testFlags = testFlags)
        println(jacksonObjectMapper().writeValueAsString(trace.map { it.inputBufferInfo }))

        assert(trace.any { it.inputBufferInfo.future.isNotEmpty() || it.inputBufferInfo.past.isNotEmpty() })
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testInInDefaultPackage(testFlags: TestFlags) {
        val name = "InOutsideInout"
        val dir = "$INVIZ/$name"
        val trace = callRunToEndAndCompareTestcaseMetadataFiles(
            dir,
            listOf("$name.java", "In.java"),
            vscExtensionActive = true,
            internalClassPatterns = listOf("In"),
            testFlags = testFlags
        )
        println(jacksonObjectMapper().writeValueAsString(trace.map { it.inputBufferInfo }))

        assert(trace.any { it.inputBufferInfo.future.isNotEmpty() || it.inputBufferInfo.past.isNotEmpty() })
    }
}
