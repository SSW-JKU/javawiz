package at.jku.ssw.wsdebug.compilation

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class CompileOutputTest {
    @Test
    fun removesInputDirOnLinuxAndMacOs() {
        val output = "/tmp/JavaWiz-on-the-fly-compiler123/p/Helper.java:4: error: incompatible types\nMain.java:3: error: x\n"
        assertEquals(
            "p/Helper.java:4: error: incompatible types\nMain.java:3: error: x\n",
            withoutCompilationInputDir(output, "/tmp/JavaWiz-on-the-fly-compiler123", '/')
        )
    }

    // javac names the file with backslashes on Windows; the user must see p/Helper.java, as for the main file.
    @Test
    fun removesInputDirAndWritesForwardSlashesOnWindows() {
        val inputDir = "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\JavaWiz-on-the-fly-compiler123"
        val output = "$inputDir\\p\\Helper.java:4: error: incompatible types\n    int x = \"a\\\\b\";\n1 error\n"
        assertEquals(
            "p/Helper.java:4: error: incompatible types\n    int x = \"a\\\\b\";\n1 error\n",
            withoutCompilationInputDir(output, inputDir, '\\')
        )
    }
}
