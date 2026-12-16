package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.debugger.recording.HeapArray
import at.jku.ssw.wsdebug.debugger.recording.HeapObject
import at.jku.ssw.wsdebug.debugger.recording.NullVal
import at.jku.ssw.wsdebug.debugger.recording.PrimitiveVal
import at.jku.ssw.wsdebug.debugger.recording.ReferenceVal
import at.jku.ssw.wsdebug.debugger.recording.TraceState
import at.jku.ssw.wsdebug.debugger.recording.Val
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Runs whole programs that combine several features and checks several results of one run together.
 */
internal class ProgramWalkthroughTest : BackendIntegrationTest() {
    /**
     * Runs a program with a nested class, a constructor, a two-dimensional array that shares a row with a variable,
     * a linked list, and method calls, and checks several results of the whole run together.
     */
    @ParameterizedTest
    @MethodSource("at.jku.ssw.wsdebug.communication.TestFlags#allTestFlagCombinations")
    fun testNodesArraysAndCallsWalkthrough(testFlags: TestFlags) {
        val trace = fullTraceWithDefaultPatterns(
            "HelloWorld", """
            public class HelloWorld {
                static class Node {
                    int val;
                    Node next;
                    Node(int val) { this.val = val; }
                }

                static int sum(int[] a) {
                    int s = 0;
                    for (int i = 0; i < a.length; i++) {
                        s += a[i];
                    }
                    return s;
                }

                public static void main(String[] args) {
                    int[] row = {1, 2, 3};
                    int[][] grid = {row, {4, 5, 6}};
                    Node head = new Node(1);
                    head.next = new Node(2);
                    head.next.next = new Node(3);
                    int total = sum(grid[0]) + sum(grid[1]);
                    String text = "Total: " + total;
                    System.out.println(text);
                }
            }
        """, testFlags
        )
        fun TraceState.local(name: String) = stack.last().localVariables.single { it.name == name }.value
        fun TraceState.array(id: Val) = heap.filterIsInstance<HeapArray>().single { ReferenceVal(it.id) == id }
        fun TraceState.node(id: Val) = heap.filterIsInstance<HeapObject>().single { ReferenceVal(it.id) == id }

        // Right after `new Node(2)` returns, the new node has no variable yet and is kept with its current values.
        val afterSecondNode = trace.first { state ->
            state.stack.size == 1 && state.heap.filterIsInstance<HeapObject>()
                .any { it.faked && it.type == "HelloWorld\$Node" && it.fieldValue("val") == PrimitiveVal("2") }
        }
        val keptNode = afterSecondNode.heap.filterIsInstance<HeapObject>().single { it.faked && it.type == "HelloWorld\$Node" }
        assertEquals(NullVal(), keptNode.fieldValue("next"))

        // The stack lists main first and the current frame last.
        assertTrue(trace.all { it.stack.first().method == "main" })
        val insideSum = trace.first { it.stack.last().method == "sum" }
        assertEquals(listOf("main", "sum"), insideSum.stack.map { it.method })

        // The first row of grid is the array that row refers to.
        val withGrid = trace.first { state -> state.stack.last().localVariables.any { it.name == "grid" } }
        assertEquals(withGrid.local("row"), withGrid.array(withGrid.local("grid")).elements[0].value)

        // At the end, head leads through three nodes with the values 1, 2, 3.
        val last = trace.last { state -> state.stack.last().localVariables.any { it.name == "text" } }
        val values = generateSequence(last.node(last.local("head"))) { node ->
            node.fieldValue("next").takeIf { it != NullVal() }?.let { last.node(it) }
        }.map { it.fieldValue("val") }.toList()
        assertEquals(listOf("1", "2", "3").map { PrimitiveVal(it) }, values)

        assertEquals("Total: 21\n", trace.joinToString("") { it.output })
    }
}
