package at.jku.ssw.wsdebug

import at.jku.ssw.wsdebug.debugger.vm.VirtualMachine.Companion.INTERNAL_CLASS_PATTERNS
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Checks which class names [outerClassMatchesOuterClassPattern] counts as JavaWiz-internal classes. */
internal class OuterClassPatternTest {
    @Test
    fun internalClassPatternsMatchOuterClasses() {
        assertTrue("inout.In".outerClassMatchesOuterClassPattern(INTERNAL_CLASS_PATTERNS))
        assertTrue("jdk.\$InternalDummyClassName1234".outerClassMatchesOuterClassPattern(INTERNAL_CLASS_PATTERNS))
        assertTrue("dummy.packaage123.In".outerClassMatchesOuterClassPattern(INTERNAL_CLASS_PATTERNS))
        assertFalse("SomethIn".outerClassMatchesOuterClassPattern(INTERNAL_CLASS_PATTERNS))
        assertFalse("jdk".outerClassMatchesOuterClassPattern(INTERNAL_CLASS_PATTERNS))
    }
}
