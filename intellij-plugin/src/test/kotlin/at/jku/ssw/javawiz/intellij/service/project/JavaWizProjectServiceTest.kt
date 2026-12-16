package at.jku.ssw.javawiz.intellij.service.project

import at.jku.ssw.javawiz.intellij.components.Component
import at.jku.ssw.javawiz.intellij.general.Globals
import com.intellij.openapi.project.Project
import com.intellij.notification.Notification
import com.intellij.notification.NotificationType
import com.intellij.notification.Notifications
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.service
import com.intellij.testFramework.PlatformTestUtil
import com.intellij.testFramework.fixtures.LightJavaCodeInsightFixtureTestCase
import com.intellij.testFramework.fixtures.LightJavaCodeInsightFixtureTestCase5
import org.junit.jupiter.api.Test
import java.util.concurrent.CompletableFuture
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Checks the project service's user-visible error paths that work without a running JavaWiz session.
 */
internal class JavaWizProjectServiceTest :
  LightJavaCodeInsightFixtureTestCase5(LightJavaCodeInsightFixtureTestCase.JAVA_25) {

  /** These tests use no source files and therefore have no external test-data root. */
  override fun getTestDataPath(): String = ""

  private val service get() = fixture.project.service<JavaWizProjectService>()

  @Test
  fun testShowsNotificationsWithMappedType() {
    val notifications = mutableListOf<Notification>()
    // Notifications.TOPIC is the application-wide channel on which IntelliJ announces each notification.
    ApplicationManager.getApplication().messageBus.connect(fixture.testRootDisposable)
      .subscribe(Notifications.TOPIC, object : Notifications {
        override fun notify(notification: Notification) {
          notifications += notification
        }
      })
    val expectedTypes = listOf(
      "information" to NotificationType.INFORMATION,
      "warning" to NotificationType.WARNING,
      "error" to NotificationType.ERROR,
      "unexpected" to NotificationType.INFORMATION,
    )

    try {
      for ((type, _) in expectedTypes) {
        service.showInformationMessage(type, "message-$type", focusFrontend = false)
      }
      // Off the UI thread, IntelliJ delivers notifications with invokeLater; run that queued work.
      ApplicationManager.getApplication().invokeAndWait {
        PlatformTestUtil.dispatchAllInvocationEventsInIdeEventQueue()
      }

      assertEquals(
        expectedTypes.map { (type, notificationType) -> "message-$type" to notificationType },
        notifications.map { it.content to it.type },
      )
      for (notification in notifications) {
        assertEquals(Globals.Props.NOTIFICATION_GROUPID, notification.groupId)
        assertEquals(Globals.Props.NOTIFICATION_TITLE, notification.title)
      }
    } finally {
      notifications.forEach(Notification::expire)
    }
  }

  @Test
  fun testEndDebugWithoutSessionDoesNothing() {
    var callbackInvoked = false

    service.endDebug { callbackInvoked = true }

    assertFalse(callbackInvoked)
    assertFalse(service.isJavaWizRunning)
    assertFalse(service.connectionInitialized)
    assertEquals(listOf(-1, -1, -1), listOf(service.frontendPort, service.communicationPort, service.debuggerPort))
  }

  @Test
  fun testStartsAllPartsInOrderWhenEachIsReady() {
    val started = mutableListOf<Pair<String, Int>>()
    val parts = listOf("A", "B", "C").mapIndexed { i, name -> StandInPart(fixture.project, name, started) to i + 1 }

    assertTrue(service.startComponents(parts))
    assertEquals(listOf("A" to 1, "B" to 2, "C" to 3), started)
  }

  @Test
  fun testStopsStartingAfterThePartThatIsNotReady() {
    val started = mutableListOf<Pair<String, Int>>()
    // A failed future takes the same path as a timeout, without waiting for it.
    val notReady = CompletableFuture<Boolean>().apply { completeExceptionally(IllegalStateException("not ready")) }
    val parts = listOf(
      StandInPart(fixture.project, "A", started, readyFuture = notReady) to 1,
      StandInPart(fixture.project, "B", started) to 2,
      StandInPart(fixture.project, "C", started) to 3,
    )

    assertFalse(service.startComponents(parts))
    assertEquals(listOf("A" to 1), started)
  }

  @Test
  fun testDoesNotWaitForAPartThatCouldNotStart() {
    val started = mutableListOf<Pair<String, Int>>()
    val parts = listOf(
      StandInPart(fixture.project, "A", started, startSucceeds = false, readyFuture = CompletableFuture()) to 1,
      StandInPart(fixture.project, "B", started) to 2,
    )

    val startTime = System.currentTimeMillis()
    assertFalse(service.startComponents(parts))
    val elapsedMs = System.currentTimeMillis() - startTime

    assertEquals(listOf("A" to 1), started)
    assertTrue(elapsedMs < Globals.Props.TIMEOUT_DURATION_MS, "waited $elapsedMs ms for a part that could not start")
  }

  /**
   * Stands in for one part of a session (Communication, Debugger, or Frontend) without opening a
   * port or starting a process. It records each start with its port in [started].
   */
  private class StandInPart(
    project: Project,
    private val name: String,
    private val started: MutableList<Pair<String, Int>>,
    private val startSucceeds: Boolean = true,
    override val readyFuture: CompletableFuture<Boolean> = CompletableFuture.completedFuture(true),
  ) : Component(project) {
    override var isRunning: Boolean = false

    override fun start(port: Int): Boolean {
      started += name to port
      return startSucceeds
    }

    override fun stop(): Boolean = true
  }
}
