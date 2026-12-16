package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.compilation.COMPILATION_DIR_NAME
import at.jku.ssw.wsdebug.compilation.ast.lang.*
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import java.io.InputStreamReader
import java.time.Duration
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertTimeoutPreemptively
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks which programs compile and which are rejected, with their compile errors, warnings, and the
 * programs refused before the debugged program starts (parallel streams, `System.console()`, ...).
 */
internal class CompilationTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompactSourceFile(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "${BASIC_LANGUAGE_STRUCTURES}/CompactSourceFile",
            listOf("CompactSourceFile.java"),
            vscExtensionActive = true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompactSourceFileWithStaticMain(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "${BASIC_LANGUAGE_STRUCTURES}/CompactSourceFile",
            listOf("CompactStaticMain.java"),
            vscExtensionActive = true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompactSourceFileWithInstanceMainArguments(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "${BASIC_LANGUAGE_STRUCTURES}/CompactSourceFile",
            listOf("CompactInstanceMainArguments.java"),
            vscExtensionActive = true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompactSourceFileWithStaticMainArguments(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles(
            "${BASIC_LANGUAGE_STRUCTURES}/CompactSourceFile",
            listOf("CompactStaticMainArguments.java"),
            vscExtensionActive = true,
            testFlags = testFlags
        )
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompilesMainInEnum(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/MainInEnum.java", "MainInEnum.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompilesMainInPackage(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/MainInPackage.java", "MainInPackage.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompilesMainInRecord(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/MainInRecord.java", "MainInRecord.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompilesSingleLineControlFlow(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/SingleLineControlFlow.java", "SingleLineControlFlow.java", testFlags = testFlags))
    }


    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testCompilesInstanceMainWithArguments(testFlags: TestFlags) {
        assertTrue(compiles("/TestCases/ShouldCompile/InstanceMainWithArguments.java", "InstanceMainWithArguments.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesMainInInner(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainInInner.java", "NoMainInInner.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesMainInInterface(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainInInterface.java", "NoMainInInterface.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesMainWithWrongSignature1(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainWithWrongSignature1.java", "NoMainWithWrongSignature1.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesMainWithWrongSignature2(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainWithWrongSignature2.java", "NoMainWithWrongSignature2.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesMainWithWrongSignature3(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainWithWrongSignature3.java", "NoMainWithWrongSignature3.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNotCompilesPrivateMain(testFlags: TestFlags) {
        assertFalse(compiles("/TestCases/ShouldNotCompile/NoMainPrivate.java", "NoMainPrivate.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testShouldCompileFileFromWebVersion(testFlags: TestFlags) {
        val filePath = "/TestCases/ShouldCompile/"
        val fileName = "FileFromWebVersion.java"
        val file = getResourceAsReader(filePath, fileName)?.readText() ?: error("could not find file $filePath in resources")
        val result = requestCompile(listOf(FilepathAndContent(fileName, file)))
        assertTrue(result !is CompileFailResponse) { (result as CompileFailResponse).error }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testShouldCompileFileFromWebVersionWithPackageDecl(testFlags: TestFlags) {
        val filePath = "/TestCases/ShouldCompile/"
        val fileName = "FileFromWebVersionWithPackageDecl.java"
        val file = getResourceAsReader(filePath, fileName)?.readText() ?: error("could not find file $filePath in resources")
        val result = requestCompile(listOf(FilepathAndContent(fileName, file)))
        assertTrue(result !is CompileFailResponse) { (result as CompileFailResponse).error }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testParseError(testFlags: TestFlags) {
        val response = requestCompile(listOf(createFilePathAndContent("$MISC/ParseError", "ParseError.java")))
        assert(response is CompileFailResponse)
        assert(!(response as CompileFailResponse).error.contains("com.github.javaparser."))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testParseErrorLocation(testFlags: TestFlags) {
        val response = requestCompile(
            listOf(
                createFilePathAndContent("$MISC/ParseErrorLocation", "ParseErrorLocation.java"),
                createFilePathAndContent("$MISC/ParseErrorLocation", "Other.java")
            ),
            vscExtensionActive = true
        )
        assert(response is CompileFailResponse)
        response as CompileFailResponse
        assert(!response.error.contains(COMPILATION_DIR_NAME))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testParseErrorLocation2(testFlags: TestFlags) {
        val response = requestCompile(
            listOf(
                createFilePathAndContent("$MISC/ParseErrorLocation2", "ParseErrorLocation2.java"),
                createFilePathAndContent("$MISC/ParseErrorLocation2", "Other.java")
            )
        )
        assert(response is CompileFailResponse)
        response as CompileFailResponse
        assert(response.error.contains("Other")) { response.error }
        assert(!response.error.contains(COMPILATION_DIR_NAME))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNoSpuriousInWarning(testFlags: TestFlags) {
        val uri = "$TEST_CASES/Warnings/NoSpuriousInWarning"
        val response = requestCompile(
            listOf(
                createFilePathAndContent(uri, "In.java"),
                createFilePathAndContent(uri, "NoSpuriousInWarning.java")
            ),
            vscExtensionActive = true
        )
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        response as CompileSuccessResponse
        assert(response.data.featureWarnings.isEmpty())
        assertEquals(emptyList<String>(), response.data.skippedFiles)
    }

    // Java allows a class name only once per package, also when the files are in different folders.
    // JavaWiz must refuse such programs with the same clear message in any file order.
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testDuplicateClassIsRejected(testFlags: TestFlags) {
        val helper1 = FilepathAndContent("B1/Helper.java", "class Helper { static int f() { return 1; } }")
        val helper4 = FilepathAndContent("B4/Helper.java", "class Helper { static int f() { return 4; } }")
        val readArray = FilepathAndContent(
            "B1/ReadArray.java",
            """
                public class ReadArray {
                    public static void main(String[] args) {
                        System.out.println(Helper.f());
                    }
                }
            """.trimIndent()
        )
        assertDuplicateClassRejected(listOf(helper1, readArray, helper4), true, "B1/Helper.java, B4/Helper.java")
        assertDuplicateClassRejected(listOf(helper4, helper1, readArray), true, "B4/Helper.java, B1/Helper.java")

        val main = FilepathAndContent("Main.java", readArray.content.replace("ReadArray", "Main"))
        val webHelper2 = FilepathAndContent("Helper2.java", "class Helper { static int f() { return 2; } }")
        val webHelper = FilepathAndContent("Helper.java", "class Helper { static int f() { return 1; } }")
        assertDuplicateClassRejected(listOf(main, webHelper2, webHelper), false, "Helper2.java, Helper.java")
    }

    private fun assertDuplicateClassRejected(files: List<FilepathAndContent>, vscExtensionActive: Boolean, fileList: String) {
        val response = requestCompile(files, vscExtensionActive)
        assertTrue(response is CompileFailResponse) {
            "expected a compile error for ${files.map { it.localUri }}, got " +
                ((response as? ErrorResponse)?.error ?: response::class.simpleName)
        }
        assertEquals(
            "Class Helper is declared in more than one file: $fileList.\n" +
                "Java allows a class name only once per package. Rename the class in one of these files or remove one of them.",
            (response as CompileFailResponse).error
        )
    }

    // Cyclic inheritance is a compile error, but javac still enters the classes, so the syntax tree is built for them.
    // Following the superclasses of an implicit constructor upward must stop at the cycle (JW-938).
    @Test
    fun testCyclicInheritanceIsRejected() {
        val source = """
            public class HelloWorld {
                static class A extends B {
                }
                static class B extends A {
                }
                static class C extends A {
                }
                public static void main(String[] args) {
                    C c = new C();
                }
            }
        """.trimIndent()
        val response = assertTimeoutPreemptively(Duration.ofSeconds(30), "the compile request did not finish within 30 s") {
            requestCompile(listOf(FilepathAndContent("HelloWorld.java", source)))
        }
        assertTrue(response is CompileFailResponse) { "expected a compile error, got ${response::class.simpleName}" }
        assertTrue((response as CompileFailResponse).error.contains("cyclic inheritance")) { response.error }
    }

    @Test
    fun testParallelStreamsAreRejectedBeforeLaunchingTheDebuggee() {
        val parallelSources = listOf(
            """
                void main() {
                    var names = java.util.List.of("Anne", "Benjamin", "Cici");
                    System.out.println(names.parallelStream().mapToInt(String::length).reduce(0, Math::max));
                }
            """.trimIndent(),
            """
                void main() {
                    var names = java.util.List.of("Anne", "Benjamin", "Cici");
                    System.out.println(names.stream().parallel().mapToInt(String::length).reduce(0, Math::max));
                }
            """.trimIndent(),
            """
                void main() {
                    System.out.println(java.util.stream.IntStream.range(1, 4).parallel().sum());
                }
            """.trimIndent(),
            """
                void main() {
                    var names = java.util.List.of("Anne", "Benjamin", "Cici");
                    System.out.println(names.stream().parallel().sequential().count());
                }
            """.trimIndent()
        )

        parallelSources.forEach { source ->
            val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)

            assertTrue(response is CompileFailResponse)
            assertTrue((response as CompileFailResponse).error.contains("Parallel stream execution is unsupported"))
            assertTrue(response.error.contains("sequential stream"))
        }

        val sequentialResponse = requestCompile(
            listOf(FilepathAndContent("Main.java", """
                void main() {
                    var names = java.util.List.of("Anne", "Benjamin", "Cici");
                    System.out.println(names.stream().mapToInt(String::length).reduce(0, Math::max));
                }
            """.trimIndent())),
            vscExtensionActive = true
        )
        assertTrue(sequentialResponse is CompileSuccessResponse) { (sequentialResponse as CompileFailResponse).error }
    }

    @Test
    fun testUserDefinedParallelMethodsAreNotRejected() {
        val source = """
            class Main {
                void parallel() { }
                void parallelStream() { }
                void main() {
                    parallel();
                    parallelStream();
                    System.out.println(8);
                }
            }
        """.trimIndent()

        val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)

        assertTrue(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
    }

    // Programs in JavaWiz do not run in a terminal, so System.console() returns null. Every use is rejected, also one
    // behind a null check, because recognizing such checks would need data-flow tracking.
    @Test
    fun testConsoleInputIsRejectedBeforeLaunchingTheDebuggee() {
        val consoleSources = listOf(
            """
                void main() {
                    String name = System.console().readLine("Name: ");
                    System.out.println(name);
                }
            """.trimIndent(),
            """
                void main() {
                    System.out.println(java.lang.System.console().readLine());
                }
            """.trimIndent(),
            """
                import static java.lang.System.console;

                void main() {
                    System.out.println(console().readLine());
                }
            """.trimIndent(),
            """
                void main() {
                    java.util.function.Supplier<java.io.Console> console = System::console;
                    System.out.println(console.get());
                }
            """.trimIndent(),
            """
                void main() {
                    java.io.Console console = System.console();
                    String name = console != null ? console.readLine() : new java.util.Scanner(System.in).nextLine();
                    System.out.println(name);
                }
            """.trimIndent()
        )

        consoleSources.forEach { source ->
            val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)

            assertTrue(response is CompileFailResponse) { "not rejected:\n$source" }
            assertTrue((response as CompileFailResponse).error.contains("System.console() is not supported")) { response.error }
            assertTrue(response.error.contains("Scanner"))
        }
    }

    // A read through FileDescriptor.in bypasses JavaWiz's System.in wrapper, so JavaWiz could not tell that the program
    // waits for input, and the step would never end.
    @Test
    fun testStandardInputFileDescriptorIsRejectedBeforeLaunchingTheDebuggee() {
        val fileDescriptorSources = listOf(
            """
                import java.io.*;

                void main() throws IOException {
                    var reader = new BufferedReader(new InputStreamReader(new FileInputStream(FileDescriptor.in)));
                    System.out.println(reader.readLine());
                }
            """.trimIndent(),
            """
                void main() throws java.io.IOException {
                    System.out.println(new java.io.FileInputStream(java.io.FileDescriptor.in).read());
                }
            """.trimIndent(),
            """
                import static java.io.FileDescriptor.in;

                void main() throws java.io.IOException {
                    System.out.println(new java.io.FileInputStream(in).read());
                }
            """.trimIndent()
        )

        fileDescriptorSources.forEach { source ->
            val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)

            assertTrue(response is CompileFailResponse) { "not rejected:\n$source" }
            assertTrue((response as CompileFailResponse).error.contains("FileDescriptor.in is not supported")) { response.error }
            assertTrue(response.error.contains("Scanner"))
        }
    }

    @Test
    fun testUserDefinedConsoleAndInAreNotRejected() {
        val sources = listOf(
            """
                class Main {
                    static int in = 3;
                    static String console() { return "own"; }
                    void main() {
                        System.out.println(console() + in + Main.in + Main.console());
                    }
                }
            """.trimIndent(),
            """
                void main() {
                    System.out.println(new java.util.Scanner(System.in).nextLine());
                }
            """.trimIndent()
        )

        sources.forEach { source ->
            val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)

            assertTrue(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        }
    }

    @Test
    fun compileResponseNamesTheRunningJavaExecutable() {
        val source = """
            class Main {
                void main() {
                    System.out.println(1);
                }
            }
        """.trimIndent()

        val response = requestCompile(listOf(FilepathAndContent("Main.java", source)), vscExtensionActive = true)
        assertTrue(response is CompileSuccessResponse) { (response as CompileFailResponse).error }

        // The server runs inside the test JVM, so it must report the java program of this process.
        val json = jacksonObjectMapper().valueToTree<JsonNode>(response)
        val javaExecutable = json.path("data").path("javaExecutable").asText()
        assertEquals(ProcessHandle.current().info().command().get(), javaExecutable) { "data: ${json.path("data").fieldNames().asSequence().toList()}" }
        assertTrue(java.io.File(javaExecutable).isAbsolute) { javaExecutable }
        assertTrue(java.io.File(javaExecutable).canExecute()) { javaExecutable }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testErrorMessage(testFlags: TestFlags) {
        val path = "$MISC/ErrorMessage"
        val response = requestCompile(
            listOf(
                createFilePathAndContent(path, "p/A.java"),
                createFilePathAndContent(path, "p/Main.java")
            ),
            vscExtensionActive = false
        )
        assert(response is CompileFailResponse)
        response as CompileFailResponse
        assert(!response.error.contains("duplicate"), { "incorrect error message: ${response.error}" })
    }

    // A compile error in a file other than the main file must be reported in that file, with javac's own message,
    // not as "cannot find symbol" in the main file (JW-903). The second case puts both files into a package.
    @Test
    fun testCompileErrorInOtherFileIsReportedInThatFile() {
        val main = """
            public class Main {
              public static void main(String[] args) {
                Helper.bar();
              }
            }
        """.trimIndent()
        val helper = """
            public class Helper {
              static void bar() {
                int x = "s";
              }
            }
        """.trimIndent()
        for (vscExtensionActive in listOf(false, true)) {
            assertCompileErrorInHelper(
                listOf(FilepathAndContent("Main.java", main), FilepathAndContent("Helper.java", helper)), vscExtensionActive, "Helper.java:3:"
            )
            assertCompileErrorInHelper(
                listOf(FilepathAndContent("p/Main.java", "package p;\n$main"), FilepathAndContent("p/Helper.java", "package p;\n$helper")),
                vscExtensionActive,
                "p/Helper.java:4:"
            )
        }
    }

    private fun assertCompileErrorInHelper(files: List<FilepathAndContent>, vscExtensionActive: Boolean, location: String) {
        val response = requestCompile(files, vscExtensionActive)
        assertTrue(response is CompileFailResponse) { "expected a compile error, got ${(response as? ErrorResponse)?.error ?: response::class.simpleName}" }
        val error = (response as CompileFailResponse).error
        val context = "vscExtensionActive=$vscExtensionActive, files ${files.map { it.localUri }}:\n$error"
        assertTrue(error.contains("$location error: incompatible types: String cannot be converted to int")) { context }
        assertFalse(error.contains("cannot find symbol")) { context }
        assertFalse(error.contains(COMPILATION_DIR_NAME)) { context }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNoParseErrorCrash(testFlags: TestFlags) {
        val response = requestCompile(
            listOf(
                createFilePathAndContent("$MISC/NoParseErrorCrash", "HelloWorld.java"),
                createFilePathAndContent("$MISC/NoParseErrorCrash", "NoHelloWorld.java")
            )
        )
        assert(response !is ErrorResponse)
    }

    /**
     * The compile response sends, with each file's syntax tree, what the backend learned about the file while compiling
     * it: the lines it steps through in constructors, the main class, and the instrumented conditions and array accesses.
     * The check reads the response as JSON, as the frontend receives it.
     */
    @Test
    fun testSourceFileInfoIsSentWithEachSyntaxTree() {
        val response = requestCompile(listOf(createFilePathAndContent("$MISC/SourceFileInfo", "Counter.java")))
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        val ast = jacksonObjectMapper().valueToTree<JsonNode>(response).path("data").path("asts").single()
        val sourceInfo = ast.path("sourceInfo")
        assertTrue(sourceInfo.isObject) { "syntax tree fields: ${ast.fieldNames().asSequence().toList()}" }

        fun ints(name: String) = sourceInfo.path(name).map { it.asInt() }.toSet()
        assertEquals(listOf("Counter"), sourceInfo.path("typeNames").map { it.asText() })
        assertEquals("Counter", sourceInfo.path("mainClass").asText())
        assertEquals(setOf(2, 3, 4), ints("initializerLines"))
        assertEquals((6..8).toSet() + (10..15).toSet(), ints("methodLines"))
        // As javac prints the condition of the `if`, with its parentheses (see the comment on SourceFileInfo.conditions).
        assertEquals(listOf("(c.count > 1)"), sourceInfo.path("conditions").map { it.asText() })
        // Only `values[0] = count` is listed: the backend records accesses to arrays named by a variable, not through a
        // field of another object such as `c.values[0]`.
        val arrayAccess = sourceInfo.path("arrayAccesses").single()
        assertEquals(0, arrayAccess.path("id").asInt())
        assertTrue(arrayAccess.path("isWrittenTo").asBoolean())
    }
}
