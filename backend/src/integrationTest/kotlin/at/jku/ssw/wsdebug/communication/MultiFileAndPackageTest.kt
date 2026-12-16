package at.jku.ssw.wsdebug.communication

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks programs made of several files and packages: how classes are resolved, which main class starts,
 * and the file URIs in the trace.
 */
internal class MultiFileAndPackageTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultiFileHandlingNoConditionsInInout(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/NoConditionsInInout",
            listOf("NoConditionsInInout.java", "inout/In.java", "SomethIn.java"),
            true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultiFileHandlingNoConditionsInInoutInPackage(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/NoConditionsInInoutInPackage",
            listOf("NoConditionsInInoutInPackage.java", "mypackage/In.java", "SomethIn.java"),
            true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultiFileHandlingConditionInsidePackage(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/ConditionInsidePackage",
            listOf("ConditionInsidePackage.java", "pack/Local.java"),
            true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testPackageResolutionWithIn(testFlags: TestFlags) {
        val path = "$MULTI_FILE_HANDLING/PackageResolutionWithIn"
        val response = requestCompile(
            listOf(
                FilepathAndContent("Resolution.java", getResourceAsReader("$path/Code/", "Resolution.java")!!.readText()),
                FilepathAndContent("Out.java", getResourceAsReader("$path/Code/", "Out.java")!!.readText())
            ),
            vscExtensionActive = false
        )
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testFindMainPriority(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/FindMainPriority",
            listOf("pack2/Main1.java", "pack1/Main1.java"),
            true,
            openEditorLocalUri = "pack2/Main1.java",
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testFindMainPriority2(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/FindMainPriority2",
            listOf("Main2.java", "Main1.java"),
            true,
            openEditorLocalUri = "Main2.java",
            testFlags = testFlags
        )
        callRunToEndAndCompareTestcaseMetadataFiles(
            "$MULTI_FILE_HANDLING/FindMainPriority2",
            listOf("Main2.java", "Main1.java"),
            true,
            openEditorLocalUri = null,
            testFlags = testFlags
        )

    }

    // Disabled; JW-887 decides whether to enable or remove it.
    /*
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testMultiFileHandlingEnforceMainFirst(testFlags: TestFlags) {
        val first = Pair("$MULTI_FILE_HANDLING/EnforceMainFirst/Code/First.java", "First.java")
        val second = Pair("$MULTI_FILE_HANDLING/EnforceMainFirst/Code/Second.java", "Second.java")
        assertTrue(compiles(listOf(first, second), true, testFlags = testFlags))
        assertFalse(compiles(listOf(second, first), true, testFlags = testFlags))
        assertTrue(compiles(listOf(first), false, testFlags = testFlags))
        assertFalse(compiles(listOf(second), false, testFlags = testFlags))
    }
    */

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testSpacesInUri(testFlags: TestFlags) {
        val base = "$MULTI_FILE_HANDLING/SpacesInUri/Code/With Spaces"
        assert(
            compiles(
                listOf(
                    Pair("$base/Test.java", "$base/Test.java"),
                    Pair("$base/More  Space/Test2.java", "$base/More  Space/Test2.java")
                ),
                vscExtensionActive = true,
                testFlags = testFlags
            )
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testPackageResolutionWithSrc(testFlags: TestFlags) {
        val response = requestCompile(
            listOf(
                createFilePathAndContent("$MULTI_FILE_HANDLING/PackageResolutionWithSrc", "src/pack/A.java"),
                createFilePathAndContent("$MULTI_FILE_HANDLING/PackageResolutionWithSrc", "src/pack/B.java"),
                createFilePathAndContent("$MULTI_FILE_HANDLING/PackageResolutionWithSrc", "src/pack/ErroneousUnused.java"),

                ),
            vscExtensionActive = true
        )
        assert(response is CompileSuccessResponse) {
            (response as CompileFailResponse).error
        }
        val response2 = request(StepOver(0))
        assert(response2 is StepResultResponse)
        response2 as StepResultResponse
        assert(response2.data.traceStates[0].sourceFileUri.contains("src"))
    }


    // Visual Studio Code names files by their path in the workspace. In the Maven and Gradle layout, the source folder is
    // src/main/java, several folders below the workspace, and javac must find the other files of the package there.
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testPackageResolutionWithMavenLayout(testFlags: TestFlags) {
        val main = """
            package p;
            public class Main {
              public static void main(String[] args) {
                Helper.bar();
              }
            }
        """.trimIndent()
        val helper = """
            package p;
            public class Helper {
              static void bar() { }
            }
        """.trimIndent()
        for (sourceFolder in listOf("app/src/main/java", "src/main/java")) {
            val response = requestCompile(
                listOf(FilepathAndContent("$sourceFolder/p/Main.java", main), FilepathAndContent("$sourceFolder/p/Helper.java", helper)),
                vscExtensionActive = true
            )
            assertTrue(response is CompileSuccessResponse) { "$sourceFolder: " + ((response as? CompileFailResponse)?.error ?: response::class.simpleName) }
        }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testUriInInitialState(testFlags: TestFlags) {
        val actualPath = "$MULTI_FILE_HANDLING/UriInInitialState/Code/"
        val actualFile = "UriInInitialState.java"
        val name1 = "src/random/name/UriInInitialState.java"
        val trace1 = fullTrace(
            listOf(
                FilepathAndContent(
                    name1,
                    getResourceAsReader(actualPath, actualFile)?.readText() ?: error("file not found in $actualPath")
                )
            ),
            true,
            false,
            null,
            testFlags = testFlags
        )
        trace1.forEach { state -> assertEquals(name1, state.sourceFileUri) }
        val name2 = "UriInInitialState.java"
        val trace2 = fullTrace(
            listOf(
                FilepathAndContent(
                    name2,
                    getResourceAsReader(actualPath, actualFile)?.readText() ?: error("file not found in $actualPath")
                )
            ),
            false,
            false,
            null,
            testFlags = testFlags
        )
        trace2.forEach { state -> assertEquals(name2, state.sourceFileUri) }
    }
}
