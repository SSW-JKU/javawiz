@file:Suppress("JAVA_MODULE_DOES_NOT_EXPORT_PACKAGE")

package at.jku.ssw.wsdebug.compilation.instrumentation

import com.sun.source.util.JavacTask
import com.sun.source.util.Trees
import com.sun.tools.javac.tree.JCTree
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.net.URI
import javax.tools.JavaFileObject
import javax.tools.SimpleJavaFileObject
import javax.tools.ToolProvider

/**
 * Instruments the full Stream View example program and compares the result with the reviewed
 * `StreamExamples.instrumented.java`. The unit tests in `StreamOperationInstrumentationTest` cover single
 * stream pipelines; this test checks every operation site of a large program at once.
 */
class StreamExamplesInstrumentationTest {
    @Test
    fun fullStreamExamplesSourceIsInstrumentedAsIndependentOperationSites() {
        val source = StreamExamplesInstrumentationTest::class.java
            .getResource("/TestCases/StreamVisualization/StreamExamples/Code/StreamExamples.java")!!
            .readText()
        val infos = collectInfos(source)
        val instrumented = applySourceInsertions(source, buildInstrumentationInsertions(emptyList(), emptyList(), infos))
        val expected = StreamExamplesInstrumentationTest::class.java
            .getResource("/TestCases/StreamVisualization/StreamExamples/Code/StreamExamples.instrumented.java")!!
            .readText()

        assertEquals(expected, instrumented)
    }

    /** Parses and attributes [source] with javac and collects its stream operation sites. */
    private fun collectInfos(source: String): List<StreamOperationInstrumentationInfo> {
        val compiler = ToolProvider.getSystemJavaCompiler()
        val sourceFile = object : SimpleJavaFileObject(URI.create("string:///Main.java"), JavaFileObject.Kind.SOURCE) {
            override fun getCharContent(ignoreEncodingErrors: Boolean): CharSequence = source
        }
        val task = compiler.getTask(null, null, null, listOf("-proc:none"), null, listOf(sourceFile)) as JavacTask
        val tree = task.parse().single() as JCTree.JCCompilationUnit
        task.analyze()
        return collectStreamOperationInstrumentationInfos(tree, Positioning(tree, Trees.instance(task).sourcePositions))
    }
}
