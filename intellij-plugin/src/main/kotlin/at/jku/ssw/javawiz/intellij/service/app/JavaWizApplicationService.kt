package at.jku.ssw.javawiz.intellij.service.app

import at.jku.ssw.javawiz.intellij.general.Globals.Props
import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.util.PathUtil
import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import java.nio.file.StandardCopyOption
import java.util.jar.JarFile
import kotlin.io.path.absolutePathString

// https://plugins.jetbrains.com/docs/intellij/plugin-services.html
// Get via service<JavaWizApplicationService>()
@Service(Service.Level.APP)
class JavaWizApplicationService : Disposable {
    // There are two ways to store information:
    // ApplicationManager.getApplication().putUserData / getUserData -> Extension-wide (once for whole IDE)
    // Project.putUserData -> Project-wide (for each opened project)
    // Both are non-persistent, i.e. they are lost when the IDE is closed
    // For persistent storage, we would have to define IntelliJ settings
    val TEMP_DIR_PATH: String by lazy {
        val version = Props.PLUGIN_VERSION
        val home = Path.of(System.getProperty("user.home"))
        removeOldExtractionFolder(home)

        // Version-stamped subdirectory: <home>/.javawiz/intellij-plugin/<version>/
        // This ensures files from previous plugin versions (e.g. renamed Vite
        // content-hashed frontend assets) never linger alongside the current ones.
        // A hidden folder is fine: the start page is opened by JCEF, IntelliJ's built-in browser, which
        // runs inside the IDE and can read hidden folders. Snap-confined system browsers, which cannot, are never used.
        val versionedDir = home.resolve(Props.PLUGIN_EXTRACTION_PATH).resolve(version)

        // Delete sibling version directories before creating ours. The parent must be a folder that
        // only holds plugin versions (never ~/.javawiz itself, which also holds the logs).
        val parentDir = versionedDir.parent.toFile()
        if (parentDir.exists()) {
            parentDir.listFiles()
                ?.filter { it.isDirectory && it.name != version }
                ?.forEach { stale ->
                    println("Deleting stale plugin version directory: ${stale.absolutePath}")
                    stale.deleteRecursively()
                }
        }

        versionedDir.toFile().mkdirs()

        versionedDir.absolutePathString()
    }

    val BACKEND_JAR_PATH: String
        get() = Paths.get(TEMP_DIR_PATH, Props.BACKEND, Props.BACKEND_JAR_NAME).toString()
    // The start page as a file:// URL for the browser in the JavaWiz tool window.
    // Unlike the Ktor folder below, the browser needs a URL, not a plain path: on Linux and macOS
    // it would read "/home/user/..." as the web address "http://home/user/..." and fail to find the host "home".
    val DEFAULT_FRONTEND_URL: String
        get() = Paths.get(TEMP_DIR_PATH, Props.DEFAULT, Props.DEFAULT_INDEX_URL).toUri().toString()

    // The folder the Ktor server serves the frontend from. Ktor needs a plain path here, so do not use .toUri().toString()
    // .toString() will result in a working configuration, see log "Configuring to serve frontend from path C:\Users\marku\AppData\Local\Temp\javawiz-tmp\Frontend on port 43210 ..."
    // .toUri().toString() will result in a non-working configuration, see log "Configuring to serve frontend from path file:///C:/Users/marku/AppData/Local/Temp/javawiz-tmp/Frontend/ on port 43210 ..."
    val JAVAWIZ_FRONTEND_URL_PATH: String
        get() = Paths.get(TEMP_DIR_PATH, Props.FRONTEND).toString()

    init {
        println("Plugin is initializing...")
        extractJarOnStartup()
        println("Temp dir ${TEMP_DIR_PATH} created ")
    }

    /**
     * Recursively prints every file and directory within Globals.Paths.TEMP_DIR_PATH.
     *
     * The output is formatted as a tree structure:
     * - Directories are prefixed with "- "
     * - Files are prefixed with "* "
     * - Indentation is used to show nesting.
     *
     * For example:
     * - temp
     *   - docs
     *     * manual.txt
     *     * notes.txt
     *   - images
     *     * icon.png
     *   * config.json
     */
    fun printTempDir() {
        // Helper function to perform the recursive directory traversal.
        fun printDirectoryTree(file: File, indent: String) {
            // Print the current directory name.
            println("$indent- ${file.name}")

            // Get all files and subdirectories, handle null case if the directory is not readable.
            val children = file.listFiles()
            if (children != null) {
                // Sort to show directories first, then files, both alphabetically.
                children.sortedWith(compareBy({ !it.isDirectory }, { it.name })).forEach { child ->
                    if (child.isDirectory) {
                        // If the child is a directory, recurse with increased indentation.
                        printDirectoryTree(child, "$indent  ")
                    } else {
                        // If it's a file, print its name with the appropriate prefix and indentation.
                        println("$indent  * ${child.name}")
                    }
                }
            }
        }

        // Get the root directory from the specified path.
        val rootDir = File(TEMP_DIR_PATH)

        // Check if the path exists and is a directory before starting the process.
        if (rootDir.exists() && rootDir.isDirectory) {
            printDirectoryTree(rootDir, "")
        } else {
            println("Directory not found or is not a directory: ${TEMP_DIR_PATH}")
        }
    }

    private fun extractJarOnStartup() {
        try {
            // Find the JAR file and its entries
            val location = PathUtil.getJarPathForClass(this::class.java)
            val jarFile = JarFile(location)
            val entries = jarFile.entries()

            val allEntries = mutableListOf<String>()

            // Extract all entries from the JAR file
            while (entries.hasMoreElements()) {
                val entry = entries.nextElement()
                allEntries.add(entry.name)
                val entryTargetFile = Paths.get(TEMP_DIR_PATH, entry.name).toFile()

                if (entry.isDirectory) {
                    entryTargetFile.mkdirs()
                    continue
                }

                // Create parent directories for the file
                entryTargetFile.parentFile?.mkdirs()

                val existing = entryTargetFile.exists()
                // Copy the entry to the file
                jarFile.getInputStream(entry).use { input ->
                    try {
                        Files.copy(input, entryTargetFile.toPath(), StandardCopyOption.REPLACE_EXISTING)
                    } catch (e: Exception) {
                        println("[ERROR] Error ${if (existing) "replacing existing" else "creating"} target file for JAR entry ${entry.name}: $e")
                    }
                }
            }

            println("Processed JAR entries: ${allEntries.joinToString("\n") { "-  $it" }}")

            // Check that all necessary directories are present in the JAR
            // Otherwise, the developer (we ;)) might have forgotten to include them in the artifacts
            if (allEntries.none { entryName -> Props.FRONTEND in entryName }) {
                error("[ERROR] Extraction failed: ${Props.FRONTEND} directory not found in extracted entries.")
            }
            if (allEntries.none { entryName -> Props.BACKEND in entryName }) {
                error("[ERROR] Extraction failed: ${Props.BACKEND} directory not found in extracted entries.")
            }
            if (allEntries.none { entryName -> Props.DEFAULT in entryName }) {
                error("[ERROR] Extraction failed: ${Props.DEFAULT} directory not found in extracted entries.")
            }
        } catch (e: Exception) {
            println("[ERROR] Error extracting JAR: ${e.toString()}")
        }
    }

    override fun dispose() {
        print("JavaWizService disposed")
        // Here we can add code that should be executed when IntelliJ ends
    }
}

/** Name of the visible folder in the home folder into which plugin versions up to 2.4.3 extracted their files. */
private const val OLD_EXTRACTION_FOLDER = "javawiz-intellij"

/** Matches version folder names such as "2.4.3" or "2.4.3-SNAPSHOT". */
private val VERSION_FOLDER_NAME = Regex("""^\d+\.\d+\.\d+.*""")

/**
 * Removes `<home>/javawiz-intellij`, where plugin versions up to 2.4.3 extracted their files.
 *
 * Deletes only the version folders in it (such as `2.4.3`), then the folder itself if it is then empty,
 * so anything else a user put there stays. Does nothing if the folder does not exist.
 */
internal fun removeOldExtractionFolder(home: Path) {
    val oldFolder = home.resolve(OLD_EXTRACTION_FOLDER).toFile()
    if (!oldFolder.isDirectory) return
    oldFolder.listFiles()
        ?.filter { it.isDirectory && VERSION_FOLDER_NAME.matches(it.name) }
        ?.forEach { versionFolder ->
            println("Deleting old plugin extraction folder: ${versionFolder.absolutePath}")
            versionFolder.deleteRecursively()
        }
    if (oldFolder.list()?.isEmpty() == true) {
        oldFolder.delete()
    }
}
