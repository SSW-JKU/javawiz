package at.jku.ssw.wsdebug.logging

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.writeText

/** Bug reports send the log of the current backend run only, with a size limit (JW-841). */
internal class BackendLogFilesTest {
    @TempDir
    lateinit var dir: Path

    @Test
    fun returnsOnlyTheTextWrittenAfterTheRunStarted() {
        val earlierRuns = "Java information:\nearlier run\n"
        val log = dir.resolve("backend_stdout_20261128.log")
        log.writeText(earlierRuns + "Java information:\ncurrent run\n")

        assertEquals("Java information:\ncurrent run\n", readCurrentRunLog(log, earlierRuns.toByteArray().size.toLong()))
    }

    @Test
    fun keepsTheStartAndTheEndOfALongRun() {
        val head = "H".repeat(10)
        val middle = "M".repeat(100)
        val tail = "T".repeat(20)
        val log = dir.resolve("backend_stdout_20261128.log")
        log.writeText(head + middle + tail)

        val excerpt = readCurrentRunLog(log, 0, headBytes = 10, tailBytes = 20)

        assertEquals("$head\n[... 100 bytes left out ...]\n$tail", excerpt)
    }

    @Test
    fun returnsTheWholeRunWhenItFitsTheLimit() {
        val log = dir.resolve("backend_stderr_20261128.log")
        log.writeText("short")

        assertEquals("short", readCurrentRunLog(log, 0, headBytes = 3, tailBytes = 2))
    }

    @Test
    fun returnsAnEmptyTextForAMissingFile() {
        assertEquals("", readCurrentRunLog(dir.resolve("missing.log"), 0))
        assertEquals("", readCurrentRunLog(null, 0))
    }

    @Test
    fun replacesBytesThatAreNotValidUtf8() {
        val log = dir.resolve("backend_stdout_20261128.log")
        log.toFile().writeBytes(byteArrayOf('a'.code.toByte(), 0xC3.toByte(), 'b'.code.toByte()))

        val text = readCurrentRunLog(log, 0)

        assertTrue(text.startsWith("a") && text.endsWith("b"), text)
    }
}
