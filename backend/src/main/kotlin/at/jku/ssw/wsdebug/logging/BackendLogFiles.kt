package at.jku.ssw.wsdebug.logging

import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.charset.CodingErrorAction
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import kotlin.io.path.exists
import kotlin.io.path.fileSize

/**
 * Remembers where the current backend run starts in the log files `~/.javawiz/backend_stdout_<date>.log`
 * and `backend_stderr_<date>.log`. Every backend start appends to the same daily files, so a bug report
 * reads only from these start offsets on. [at.jku.ssw.wsdebug.runWithWebSocket] sets the values before
 * it writes anything; while they are unset, both reads return an empty text.
 */
object BackendLogFiles {
    var stdout: Path? = null
    var stdoutStart: Long = 0
    var stderr: Path? = null
    var stderrStart: Long = 0

    /** Returns the current size of [path] (0 if it does not exist yet): the offset where this run's text will start. */
    fun startOffsetOf(path: Path): Long = if (path.exists()) path.fileSize() else 0

    fun readStdout(): String = readSafely(stdout, stdoutStart)
    fun readStderr(): String = readSafely(stderr, stderrStart)

    /**
     * Reads like [readCurrentRunLog], but returns a short note instead of failing: an exception would
     * turn the answer into an ErrorResponse, which makes the frontend reset the user's debug session.
     */
    private fun readSafely(path: Path?, start: Long): String =
        try {
            readCurrentRunLog(path, start)
        } catch (e: IOException) {
            "[The log file $path could not be read: $e]"
        }
}

/**
 * Returns the text of [path] from byte [start] on, as UTF-8 (broken characters are replaced).
 * A run longer than [headBytes] + [tailBytes] keeps its first [headBytes], which hold the Java report
 * printed at startup, and its last [tailBytes], joined by a line that says how much was left out:
 *
 *     readCurrentRunLog(log, 0, headBytes = 3, tailBytes = 2)   // "abc0123456xy" -> "abc\n[... 7 bytes left out ...]\nxy"
 *
 * A missing file or a null [path] gives an empty text; a file that cannot be read throws an [java.io.IOException]. With the defaults, the result is at most about 1.8 MB,
 * so that several logs still fit Discord's upload limit.
 */
fun readCurrentRunLog(path: Path?, start: Long, headBytes: Int = 256 * 1024, tailBytes: Int = 1536 * 1024): String {
    if (path == null || !path.exists()) return ""
    FileChannel.open(path, StandardOpenOption.READ).use { channel ->
        // Read the size once: the backend may write to the file while it is read.
        val end = channel.size()
        val length = (end - start).coerceAtLeast(0)
        if (length <= headBytes + tailBytes) {
            return decode(read(channel, start, length.toInt()))
        }
        val head = read(channel, start, headBytes)
        val tail = read(channel, end - tailBytes, tailBytes)
        val leftOut = length - headBytes - tailBytes
        return decode(head) + "\n[... $leftOut bytes left out ...]\n" + decode(tail)
    }
}

private fun read(channel: FileChannel, position: Long, count: Int): ByteArray {
    val buffer = ByteBuffer.allocate(count)
    // FileChannel.read may return fewer bytes than requested, so read until the buffer is full or the file ends.
    while (buffer.hasRemaining()) {
        if (channel.read(buffer, position + buffer.position()) < 0) break
    }
    return buffer.array().copyOf(buffer.position())
}

/** Decodes UTF-8 and replaces broken byte sequences, for example a character cut in half at the head/tail border. */
private fun decode(bytes: ByteArray): String =
    Charsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPLACE)
        .onUnmappableCharacter(CodingErrorAction.REPLACE)
        .decode(ByteBuffer.wrap(bytes))
        .toString()
