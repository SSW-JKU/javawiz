package at.jku.ssw.javawiz.intellij.service.project

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * Bug reports attach the plugin log of the current IDE session only, with a size limit (JW-841).
 * [readLogFrom] only reads a file, so a plain JUnit test without an IntelliJ fixture is enough.
 */
class SessionLogTest {
  private val dir = createTempDirectory("javawiz-session-log").toFile()

  @Test
  fun `returns only the text written after the session started`() {
    val earlier = "line of an earlier IDE window\n"
    val log = File(dir, "intellij-plugin_20261128.log").apply { writeText(earlier + "current session\n") }

    assertEquals("current session\n", readLogFrom(log, earlier.toByteArray().size.toLong()))
  }

  @Test
  fun `keeps the start and the end of a long session`() {
    val log = File(dir, "intellij-plugin_20261128.log").apply { writeText("H".repeat(10) + "M".repeat(100) + "T".repeat(20)) }

    assertEquals(
      "HHHHHHHHHH\n[... 100 bytes left out ...]\nTTTTTTTTTTTTTTTTTTTT",
      readLogFrom(log, 0, headBytes = 10, tailBytes = 20),
    )
  }

  @Test
  fun `returns an empty text for a missing file`() {
    assertEquals("", readLogFrom(File(dir, "missing.log"), 0))
  }
}
