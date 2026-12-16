package at.jku.ssw.wsdebug.communication

import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks the recorded values of conditions, which the Flowchart View shows.
 */
internal class ConditionRecordingTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConditions(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/Conditions", listOf("Conditions.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConditionBeforeException(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/ConditionBeforeException", listOf("ConditionBeforeException.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConditionBeforeException2(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/ConditionBeforeException2", listOf("ConditionBeforeException2.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConditions2(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$BASIC_LANGUAGE_STRUCTURES/Conditions2", listOf("Conditions2.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testConditionsNotInitialized(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/ConditionsNotInitialized",
            listOf("ConditionsNotInitialized.java", "Out.java"),
            true,
            testFlags = testFlags
        )
    }
}
