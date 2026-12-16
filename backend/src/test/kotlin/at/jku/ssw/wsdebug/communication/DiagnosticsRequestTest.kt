package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.logging.BackendLogFiles
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import kotlin.io.path.writeText

/** The report popup asks the backend for its logs with a DIAGNOSTICS request (JW-841). */
internal class DiagnosticsRequestTest {
    @TempDir
    lateinit var dir: Path

    @AfterEach
    fun forgetLogFiles() {
        BackendLogFiles.stdout = null
        BackendLogFiles.stderr = null
    }

    @Test
    fun answersWithTheLogsOfTheCurrentBackendRun() {
        val stdout = dir.resolve("backend_stdout_20261128.log")
        stdout.writeText("earlier run\ncurrent run\n")
        val stderr = dir.resolve("backend_stderr_20261128.log")
        stderr.writeText("current warning\n")
        BackendLogFiles.stdout = stdout
        BackendLogFiles.stdoutStart = "earlier run\n".length.toLong()
        BackendLogFiles.stderr = stderr
        BackendLogFiles.stderrStart = 0

        val response = generateResponseFromString("""{"task":"DIAGNOSTICS"}""")

        val diagnostics = assertInstanceOf(DiagnosticsResponse::class.java, response)
        assertEquals(TaskResult.SUCCESS, diagnostics.status)
        assertEquals("current run\n", diagnostics.data.stdoutLog)
        assertEquals("current warning\n", diagnostics.data.stderrLog)
    }

    @Test
    fun answersEvenWhenALogFileCannotBeRead() {
        // An ErrorResponse would make the frontend reset the user's debug session, so a broken log
        // file must still give a DiagnosticsResponse. A folder in place of the file cannot be read.
        BackendLogFiles.stdout = dir
        BackendLogFiles.stdoutStart = 0

        val response = generateResponseFromString("""{"task":"DIAGNOSTICS"}""")

        val diagnostics = assertInstanceOf(DiagnosticsResponse::class.java, response)
        assertTrue(diagnostics.data.stdoutLog.startsWith("[The log file $dir could not be read:"), diagnostics.data.stdoutLog)
    }

    @Test
    fun answersWithoutARunningDebugSession() {
        // No COMPILE request came first; the logs are still available.
        val response = generateResponseFromString("""{"task":"DIAGNOSTICS"}""")

        val diagnostics = assertInstanceOf(DiagnosticsResponse::class.java, response)
        assertEquals("", diagnostics.data.stdoutLog)
    }
}
