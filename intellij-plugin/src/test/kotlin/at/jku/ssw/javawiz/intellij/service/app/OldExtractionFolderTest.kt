package at.jku.ssw.javawiz.intellij.service.app

import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.createTempDirectory
import kotlin.io.path.deleteRecursively
import kotlin.io.path.exists
import kotlin.io.path.writeText
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// Plugin versions up to 2.4.3 extracted their files into ~/javawiz-intellij/<version>.
// removeOldExtractionFolder only touches files, so a plain JUnit test with a temporary home is enough.
@OptIn(kotlin.io.path.ExperimentalPathApi::class)
class OldExtractionFolderTest {
    private val home: Path = createTempDirectory("javawiz-home")
    private val oldFolder: Path = home.resolve("javawiz-intellij")

    @AfterTest
    fun cleanUp() {
        home.deleteRecursively()
    }

    @Test
    fun `deletes old version folders and the then empty folder`() {
        oldFolder.resolve("2.4.3/Log/project 20261128").createDirectories()
        oldFolder.resolve("2.4.3/Log/project 20261128/log.txt").writeText("old log")
        oldFolder.resolve("2.4.2/Frontend").createDirectories()

        removeOldExtractionFolder(home)

        assertFalse(oldFolder.exists())
    }

    @Test
    fun `keeps entries that are not version folders`() {
        oldFolder.resolve("2.4.3/Backend").createDirectories()
        oldFolder.resolve("notes.txt").writeText("user notes")
        oldFolder.resolve("my-files").createDirectories()

        removeOldExtractionFolder(home)

        assertFalse(oldFolder.resolve("2.4.3").exists())
        assertTrue(Files.exists(oldFolder.resolve("notes.txt")))
        assertTrue(oldFolder.resolve("my-files").exists())
    }

    @Test
    fun `does nothing without the old folder`() {
        removeOldExtractionFolder(home)

        assertFalse(oldFolder.exists())
        assertTrue(home.exists())
    }
}
