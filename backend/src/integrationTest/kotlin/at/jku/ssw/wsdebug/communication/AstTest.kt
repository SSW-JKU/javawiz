package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.compilation.ast.lang.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Checks the syntax trees that the backend sends to the frontend with a successful compilation.
 */
internal class AstTest : BackendIntegrationTest() {
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNoParensInConditions(testFlags: TestFlags) {
        val response =
            requestCompile(listOf(createFilePathAndContent("$AST/NoParensInConditions", "NoParensInConditions.java")), vscExtensionActive = true, internalClassPatterns = listOf())
        assert(response is CompileSuccessResponse)
        response as CompileSuccessResponse
        response.data.asts.forEach { ast ->
            ast.file.descendents().forEach { item ->
                when (item) {
                    is Conditional -> assert(!item.condition.contains("(") && !item.condition.contains(")"))
                    is Switch -> assert(!item.selector.contains("(") && !item.selector.contains(")"))
                }
            }
        }
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstHitBox(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$AST/HitBox", listOf("HitBox.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstConstructor(testFlags: TestFlags) {
        val directoryPath = "$AST/Constructor"
        val className = "Constructor.java"
        val response = requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        if (response is ErrorResponse) {
            error(response.error)
        }
        if (response is CompileFailResponse) {
            error(response.error)
        }
        assert(((response as CompileSuccessResponse).data.asts[0].file.classes[0].methods[1].body.statements.last() as Statement).endOfStatementList)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun astRepeatedLastStatement(testFlags: TestFlags) {
        callRunToEndAndCompareTestcaseMetadataFiles("$AST/RepeatedLastStatement", listOf("RepeatedLastStatement.java"), testFlags = testFlags)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstConstructorCall(testFlags: TestFlags) {
        val directoryPath = "$AST/ConstructorCall"
        val className = "ConstructorCall.java"
        val response = requestCompile(listOf(createFilePathAndContent(directoryPath, className)))

        if (response is ErrorResponse) {
            error(response.error)
        }
        if (response is CompileFailResponse) {
            error(response.error)
        }
        val calls = ((response as CompileSuccessResponse).data.asts[0].file.descendents().filterIsInstance<MethodCallExpr>())
        val init = "<init>"
        // val clinit = "<clinit>"
        // TODO JW-887: reconsider this test case
        //assertEquals(9, calls.count {it.name==clinit})
        assertEquals(5, calls.count { it.name == init })
        assertEquals(1, calls.count { it.name == "eat" })
        /*val classNames = calls.map { it.className }
        assertEquals("Object", classNames[1])
        assertEquals("Cat", classNames[5])
        // don't check index 2 because className field is incorrect for dynamic calls
        assertEquals("Animal", classNames[9])
        assertEquals("Cat", classNames[12])*/
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstClassName(testFlags: TestFlags) {
        val response = requestCompile(
            listOf(
                createFilePathAndContent("$AST/ClassName", "This.java"),
                createFilePathAndContent("$AST/ClassName", "pckg1/That.java"),
                createFilePathAndContent("$AST/ClassName", "pckg1/pckg2/Other.java")
            ),
            vscExtensionActive = true
        )
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        response as CompileSuccessResponse
        val actual = response.data.asts.flatMap { it.file.classes }.map { it.name }
        assertIterableEquals(listOf("This", "pckg1.That", "pckg1.pckg2.Other", "pckg1.pckg2.Other\$Inner"), actual)
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstWithAbstractMethod(testFlags: TestFlags) {
        val dir = "$AST/Abstract/Code/Abstract.java"
        assert(compiles(dir, "Abstract.java", testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstInterface(testFlags: TestFlags) {
        val dir = "$AST/Interface/Code/"
        assert(compiles(listOf(Pair(dir + "Main.java", "Main.java"), Pair(dir + "Interface.java", "Interface.java")), testFlags = testFlags))
    }

    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstMethodCall(testFlags: TestFlags) {
        val path = "$AST/MethodCall"
        val response = requestCompile(listOf(createFilePathAndContent(path, "MethodCall.java")))
        assert(response is CompileSuccessResponse) { (response as CompileFailResponse).error }
        response as CompileSuccessResponse
        val astFile = response.data.asts[0].file
        val methodCallExpressions = astFile.descendents().filterIsInstance<MethodCallExpr>()

        val foo1 = methodCallExpressions.find { it.name == "foo" && it.begin == 3 }
        val con1 = methodCallExpressions.find { it.name == "<init>" && it.begin == 4 }
        val bar1 = methodCallExpressions.find { it.name == "bar" && it.begin == 5 }
        val buzz1 = methodCallExpressions.find { it.name == "buzz" }
        val println1 = methodCallExpressions.find { it.name == "println" }
        val con2 = methodCallExpressions.find { it.begin == 8 }
        val con3 = methodCallExpressions.find { it.begin == 9 }
        val foo2 = methodCallExpressions.find { it.name == "foo" && it.begin == 10 }
        val foo3 = methodCallExpressions.find { it.name == "foo" && it.begin == 11 }
        val con4 = methodCallExpressions.find { it.begin == 12 }
        val foo4 = methodCallExpressions.find { it.name == "foo" && it.begin == 13 }

        val res = buildMap {
            methodCallExpressions.forEach { expr ->
                val methods = astFile.descendents().filterIsInstance<Method>().filter { method -> expr.candidates.contains(method.uuid) }
                put(expr, methods)
            }
        }

        listOf(foo1, con1, con3, con4, buzz1, foo2, foo3, foo4).forEach {
            assertEquals(1, res[it]!!.size) {
                it.toString()
            }
        }

        assertEquals(16, res[foo1]!![0].begin)
        assertEquals("A", res[con1]!![0].className)
        assertIterableEquals(
            res[bar1]!!.map { it.begin },
            listOf(26, 32, 41)
        )
        assertEquals(28, res[buzz1]!![0].begin)
        assert(res[println1]!!.isEmpty())
        assert(res[con2]!!.isEmpty())
        assertEquals("Base", res[con3]!![0].className)
        assertEquals(18, res[foo2]!![0].begin)
        assertEquals(20, res[foo3]!![0].begin)
        assertEquals("B", res[con4]!![0].className)
        assertEquals(22, res[foo4]!![0].begin)
    }

    /**
     * An implicit constructor whose steps are shown spans its class line in the syntax tree, so its line is in
     * `methodLines` and the Flowchart View finds its `super();` call. A hidden one stays out of `methodLines` (JW-935).
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstImplicitConstructorRange(testFlags: TestFlags) {
        val source = """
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
                static class Plain {
                    int p = 3;
                }
                public static void main(String[] args) {
                    Sub s = new Sub();
                    Plain q = new Plain();
                }
            }
        """.trimIndent()
        val response = requestCompile(listOf(FilepathAndContent("HelloWorld.java", source)))
        val ast = (response as? CompileSuccessResponse)?.data?.asts?.single() ?: error(response.toString())

        val sub = ast.file.classes.single { it.name == "HelloWorld\$Sub" }.methods.single { it.name == "<init>" }
        assertEquals(8 to 8, sub.begin to sub.end)
        val superCall = sub.body.statements.single() as Statement
        assertEquals("super();", superCall.code)
        assertEquals(8 to 8, superCall.begin to superCall.end)

        assertTrue(8 in ast.sourceInfo.methodLines) { "methodLines: ${ast.sourceInfo.methodLines}" }
        assertTrue(9 in ast.sourceInfo.initializerLines) { "initializerLines: ${ast.sourceInfo.initializerLines}" }
        assertFalse(11 in ast.sourceInfo.methodLines) { "methodLines: ${ast.sourceInfo.methodLines}" }
        assertFalse(12 in ast.sourceInfo.initializerLines) { "initializerLines: ${ast.sourceInfo.initializerLines}" }
    }

    /**
     * javac adds `super();` to a constructor that starts with neither `super(...)` nor `this(...)`. The syntax tree
     * keeps it only when the constructor it calls is shown, so the Flowchart View can draw that constructor there,
     * and then places it on its line, like a `super();` written there. A call of `Object()` or of a hidden implicit
     * constructor is left out, so the Flowchart View does not draw a statement that nobody wrote (JW-937).
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testAstAddedSuperCallOnlyWhereItLeadsToShownConstructor(testFlags: TestFlags) {
        val source = """
            public class HelloWorld {
                static class Top {
                    int t;
                    Top() {
                        t = 1;
                    }
                }
                static class Base extends Top {
                    int v;
                    Base() {
                        v = 1;
                    }
                }
                static class Plain {
                    int p;
                    Plain() {
                        super();
                        p = 2;
                    }
                }
                static class A {
                    int a = 1;
                }
                static class B extends A {
                    int b;
                    B() {
                        b = 2;
                    }
                }
                static class Sub extends Base {
                }
                public static void main(String[] args) {
                    new Base(); new Plain(); new B(); new Sub();
                }
            }
        """.trimIndent()
        val response = requestCompile(listOf(FilepathAndContent("HelloWorld.java", source)))
        val ast = (response as? CompileSuccessResponse)?.data?.asts?.single() ?: error(response.toString())
        fun constructorBody(cls: String) = ast.file.classes.single { it.name == "HelloWorld\$$cls" }
            .methods.single { it.name == "<init>" }.body.statements
            .map { it as Statement }.map { Triple(it.code, it.begin, it.end) }

        assertAll(
            // Calls Object(): left out.
            { assertEquals(listOf(Triple("t = 1;", 5, 5)), constructorBody("Top")) },
            // Calls Top(), which is written in the source: kept, on the line of `Base() {`.
            { assertEquals(listOf(Triple("super();", 10, 10), Triple("v = 1;", 11, 11)), constructorBody("Base")) },
            // Written in the source: unchanged.
            { assertEquals(listOf(Triple("super();", 17, 17), Triple("p = 2;", 18, 18)), constructorBody("Plain")) },
            // Calls the hidden implicit constructor of A: left out.
            { assertEquals(listOf(Triple("b = 2;", 27, 27)), constructorBody("B")) },
            // The shown implicit constructor of Sub keeps its call of Base() on its class line (JW-935).
            { assertEquals(listOf(Triple("super();", 30, 30)), constructorBody("Sub")) },
            // The hidden implicit constructor of A has nothing to draw.
            { assertEquals(emptyList<Triple<String, Int, Int>>(), constructorBody("A")) },
        )
    }
}
