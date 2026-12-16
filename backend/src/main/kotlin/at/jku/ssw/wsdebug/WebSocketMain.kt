package at.jku.ssw.wsdebug

import at.jku.ssw.wsdebug.communication.DebugWebSocketServer
import at.jku.ssw.wsdebug.logging.BackendLogFiles
import at.jku.ssw.wsdebug.logging.TeeStream
import kotlinx.coroutines.runBlocking
import java.io.PrintStream
import java.net.BindException
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.io.path.createDirectories
import kotlin.io.path.createFile
import kotlin.io.path.notExists
import kotlin.io.path.outputStream
import kotlin.system.exitProcess


private const val DEFAULT_PORT = 51234
private const val STARTUP_TIMEOUT_SECONDS = 5L

/**
 * Prints neon-util's Java report like `neon.jvm.printFullJavaInformation()`, in the same section order,
 * but without `printEnvironmentInformation()`: the log files in `~/.javawiz` are attached to bug reports,
 * and environment values may contain personal data such as e-mail addresses or user names.
 * When a new neon-util version adds a section, add it here as well.
 */
private fun printJavaInformationWithoutEnvironment() {
    println()
    println("|==================================|")
    println("|======== JAVA INFORMATION ========|")
    println("|==================================|")
    neon.jvm.printRuntimeInformation()
    neon.jvm.printOperatingSystemInformation()
    neon.jvm.printMemoryInformation()
    neon.jvm.printMemoryPoolInformation()
    neon.jvm.printGarbageCollectorInformation()
    neon.jvm.printMemoryManagerInformation()
    neon.jvm.printThreadInformation()
    neon.jvm.printClassLoadingInformation()
    neon.jvm.printJitCompilationInformation()
    neon.jvm.printBufferPoolInformation()
    neon.jvm.printHotSpotVmFlags()
    neon.jvm.printFlightRecorderInformation()
    neon.jvm.printRuntimeResourceInformation()
    neon.jvm.printProcessInformation()
    neon.jvm.printLocalizationInformation()
    neon.jvm.printModuleInformation()
    neon.jvm.printJavaCompilerInformation()
    neon.jvm.printJdiInformation()
    println("==================================")
    println()
}

internal fun parseWebSocketPort(args: Array<String>): Int {
    return if (args.isNotEmpty()) {
        try {
            Integer.parseInt(args[0])
        } catch (e: NumberFormatException) {
            println("could not parse the port specified in the arguments, proceeding on default port")
            DEFAULT_PORT
        }
    } else {
        DEFAULT_PORT
    }
}

internal fun isTcpPortAvailable(port: Int): Boolean {
    return try {
        ServerSocket().use { socket ->
            socket.reuseAddress = false
            socket.bind(InetSocketAddress(port))
        }
        true
    } catch (ex: BindException) {
        false
    }
}

/**
 * Ends the backend as soon as the process that started it ends, usually IntelliJ or VS Code.
 *
 * The IDEs stop the backend when they close normally, but a crashed or killed IDE runs no
 * cleanup, and an IDE may also end before its cleanup has finished. Without this, the backend
 * would keep running and keep its port. Ending the backend runs its shutdown hook, which also
 * ends the program being debugged.
 *
 * `ProcessHandle.onExit()` also works for a process that is not our child: the JDK then checks
 * every few seconds (at most every 5 s) whether that process still exists, and it recognizes a
 * process id that the operating system has reused for another process.
 */
internal fun exitWhenParentEnds() {
    ProcessHandle.current().parent().ifPresent { parent ->
        parent.onExit().thenRun {
            println("[Parent ended] the process that started the backend (pid ${parent.pid()}) has ended, stopping the backend")
            exitProcess(0)
        }
    }
}

fun runWithWebSocket(args: Array<String>) {
    // Watch the parent first: an IDE that crashes while the backend is still starting must stop it too.
    // Registered later, the parent could already be gone, and the backend would then keep running.
    exitWhenParentEnds()
    runBlocking { // not yet needed, but using this we could run coroutines in the future
        try {
            val homeDir = System.getProperty("user.home")

            val dateString = SimpleDateFormat("yyyyMMdd").format(Date())
            val stdoutLogFile = Path.of(homeDir, ".javawiz", "backend_stdout_$dateString.log")
            BackendLogFiles.stdout = stdoutLogFile
            BackendLogFiles.stdoutStart = BackendLogFiles.startOffsetOf(stdoutLogFile)
            if (stdoutLogFile.notExists()) {
                stdoutLogFile.parent.createDirectories()
                stdoutLogFile.createFile()
            }
            val stdoutLogStream = PrintStream(stdoutLogFile.outputStream(StandardOpenOption.APPEND), true)
            val stderrLogFile = Path.of(homeDir, ".javawiz", "backend_stderr_$dateString.log")
            BackendLogFiles.stderr = stderrLogFile
            BackendLogFiles.stderrStart = BackendLogFiles.startOffsetOf(stderrLogFile)
            if (stderrLogFile.notExists()) {
                stderrLogFile.parent.createDirectories()
                stderrLogFile.createFile()
            }
            val stderrLogStream = PrintStream(stderrLogFile.outputStream(StandardOpenOption.APPEND), true)

            val stdoutTeeStream: PrintStream = TeeStream(System.out, stdoutLogStream)
            val stderrTeeStream: PrintStream = TeeStream(System.err, stderrLogStream)

            System.setOut(stdoutTeeStream)
            System.setErr(stderrTeeStream)

            println("Java information:")
            printJavaInformationWithoutEnvironment()

            val port = parseWebSocketPort(args)
            if (!isTcpPortAvailable(port)) {
                System.err.println("Cannot start JavaWiz backend: port $port is already in use.")
                System.err.println("Stop the process currently listening on port $port and start the backend again.")
                return@runBlocking
            }

            println("Websocket Debugger starting on port: $port")
            val startupFinished = CountDownLatch(1)
            val startupFailure = AtomicReference<Exception?>(null)
            val websocketServer = DebugWebSocketServer(
                InetSocketAddress(port),
                onStarted = { startupFinished.countDown() },
                onStartupFailure = { ex ->
                    startupFailure.set(ex)
                    startupFinished.countDown()
                }
            )
            websocketServer.start()
            if (!startupFinished.await(STARTUP_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                System.err.println("Cannot confirm JavaWiz backend startup on port $port within $STARTUP_TIMEOUT_SECONDS seconds.")
                websocketServer.stop()
                return@runBlocking
            }
            startupFailure.get()?.let { ex ->
                System.err.println("Cannot start JavaWiz backend on port $port: ${ex.message}")
                return@runBlocking
            }

            println("Start")

            Runtime.getRuntime().addShutdownHook(Thread {
                // A program started for debugging keeps running when its debugger ends, so end it here.
                // This comes first so that it also happens if stopping the server takes long.
                println("[Shutdown Hook] ending the debugged program")
                ProcessHandle.current().descendants().forEach { it.destroyForcibly() }
                println("[Shutdown Hook] trying to stop websocket server")
                websocketServer.stop()
            })

            thread {
                // try {
                // Graceful shutdown by entering something in console
                while (readln().isEmpty()) {
                }
                // } catch(ex: Exception) {
                //     System.err.println("Encountered an error while waiting for console shutdown signal")
                // }
                println("[Console Input] trying to stop websocket server")
                websocketServer.stop()

            }
        } catch (ex : Exception) {
            System.err.println(ex.asSingleLineStringWithStackTrace())
        }
    }
    println("runBlocking completed")
}
