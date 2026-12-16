package at.jku.ssw.javawiz.intellij.service.project

import at.jku.ssw.javawiz.intellij.general.Globals
import com.intellij.openapi.application.ApplicationInfo
import com.intellij.openapi.components.Service
import com.intellij.openapi.project.Project
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.time.LocalDate
import java.time.format.DateTimeFormatter

enum class LogSource {
  PLUGIN,
  ACTION,
  BACKEND,
  FRONTEND,
  COMMUNICATION
}

/**
 * Writes the plugin's log for one project to `~/.javawiz/intellij-plugin_<yyyyMMdd>.log`, next to the
 * backend's logs, so a bug report can attach it. All IntelliJ windows of a day share this file: every
 * session starts with a header line, and every line names its project:
 *
 *     ===== 2026-11-28T09:30:00Z session start: IntelliJ IDEA 2026.3, JavaWiz 2.4.4, demo, pid 4242 =====
 *     2026-11-28T09:30:01.123Z [COMMUNICATION] [demo] Received frame: {"kind":"getFileContents"}
 *
 * The file is chosen when the project opens and kept for the whole session, also past midnight.
 */
@Service(Service.Level.PROJECT)
class LoggerProjectService(val project: Project) {
  val logFile: File = File(
    File(System.getProperty("user.home"), ".javawiz"),
    "intellij-plugin_${LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}.log"
  )

  /** Where this session's text starts in [logFile]; earlier text belongs to other windows or earlier sessions. */
  private val sessionStart: Long

  init {
    logFile.parentFile.mkdirs()
    sessionStart = logFile.length()
    val ide = ApplicationInfo.getInstance()
    appendLine(
      "===== ${Instant.now().truncatedTo(ChronoUnit.MILLIS)} session start: ${ide.versionName} ${ide.fullVersion}, " +
        "JavaWiz ${Globals.Props.PLUGIN_VERSION}, ${project.name}, pid ${ProcessHandle.current().pid()} ====="
    )
  }

  /** Writes [message] to the log file and the IDE's standard output, unless logging is disabled in `config.properties`. */
  fun log(logSource: LogSource, message: String) {
    if (!Globals.Props.LOG_ENABLED) return
    val line = "${Instant.now().truncatedTo(ChronoUnit.MILLIS)} [$logSource] [${project.name}] ${message.replace("\n", "\\n")}"
    appendLine(line)
    println(line)
  }

  /** Returns this session's part of [logFile], shortened like the backend logs (see [readLogFrom]). */
  fun readSessionLog(): String = readLogFrom(logFile, sessionStart)

  /**
   * Appends one line in a single write that opens and closes the file, so lines of several windows
   * do not mix and nothing stays in an unflushed buffer. A failing write must never break the plugin.
   */
  private fun appendLine(line: String) {
    try {
      logFile.appendText("$line\n")
    } catch (e: Exception) {
      println("[LoggerProjectService] Cannot write to $logFile: $e")
    }
  }
}

/**
 * Returns the text of [file] from byte [start] on, as UTF-8 (broken characters are replaced). Text longer
 * than [headBytes] + [tailBytes] keeps its first [headBytes] (the session header) and its last [tailBytes],
 * joined by a line that says how much was left out:
 *
 *     readLogFrom(log, 0, headBytes = 3, tailBytes = 2)   // "abc0123456xy" -> "abc\n[... 7 bytes left out ...]\nxy"
 *
 * A missing file gives an empty text. With the defaults the result is at most about 1.8 MB, so the bug
 * report's attachments stay below Discord's upload limit.
 */
fun readLogFrom(file: File, start: Long, headBytes: Int = 256 * 1024, tailBytes: Int = 1536 * 1024): String {
  if (!file.exists()) return ""
  RandomAccessFile(file, "r").use { input ->
    val length = (input.length() - start).coerceAtLeast(0)
    fun bytesAt(position: Long, count: Int): ByteArray {
      input.seek(position)
      return ByteArray(count).also { input.readFully(it) }
    }
    if (length <= headBytes + tailBytes) {
      return decodeUtf8(bytesAt(start, length.toInt()))
    }
    val leftOut = length - headBytes - tailBytes
    return decodeUtf8(bytesAt(start, headBytes)) + "\n[... $leftOut bytes left out ...]\n" +
      decodeUtf8(bytesAt(input.length() - tailBytes, tailBytes))
  }
}

/** Decodes UTF-8 and replaces broken byte sequences, for example a character cut in half at the head/tail border. */
private fun decodeUtf8(bytes: ByteArray): String =
  Charsets.UTF_8.newDecoder()
    .onMalformedInput(CodingErrorAction.REPLACE)
    .onUnmappableCharacter(CodingErrorAction.REPLACE)
    .decode(ByteBuffer.wrap(bytes))
    .toString()
