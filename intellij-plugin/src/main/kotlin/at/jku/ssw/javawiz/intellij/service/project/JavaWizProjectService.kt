package at.jku.ssw.javawiz.intellij.service.project

// this must not be removed!
import at.jku.ssw.javawiz.intellij.components.Communication
import at.jku.ssw.javawiz.intellij.components.Component
import at.jku.ssw.javawiz.intellij.components.Debugger
import at.jku.ssw.javawiz.intellij.components.Frontend
import at.jku.ssw.javawiz.intellij.components.JavaRuntime
import at.jku.ssw.javawiz.intellij.components.JavaRuntimeValidation
import at.jku.ssw.javawiz.intellij.general.*
import at.jku.ssw.javawiz.intellij.service.app.JavaWizApplicationService
import at.jku.ssw.javawiz.intellij.toolwindows.InputListener
import at.jku.ssw.javawiz.intellij.toolwindows.JWToolWindowPanel
import at.jku.ssw.javawiz.intellij.toolwindows.TerminalToolWindowPanel
import com.intellij.notification.Notification
import com.intellij.notification.NotificationType
import com.intellij.notification.Notifications
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.editor.EditorFactory
import com.intellij.openapi.editor.event.DocumentEvent
import com.intellij.openapi.editor.event.DocumentListener
import com.intellij.openapi.editor.ex.EditorEventMulticasterEx
import com.intellij.openapi.editor.markup.HighlighterLayer
import com.intellij.openapi.editor.markup.MarkupModel
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.TextEditor
import com.intellij.openapi.project.BaseProjectDirectories.Companion.getBaseDirectories
import com.intellij.openapi.project.Project
import com.intellij.openapi.roots.ProjectRootManager
import com.intellij.openapi.vfs.VfsUtilCore
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowManager
import kotlinx.serialization.json.Json
import java.io.IOException
import java.net.ServerSocket
import java.util.concurrent.TimeUnit

// this must not be removed: import kotlinx.serialization.encodeToString
import kotlinx.serialization.encodeToString

// Useful manager calls
// WindowManager.getInstance().getFrame(project)
// WindowManager.getInstance().getStatusBar(project)
// WindowManager.getInstance().getIdeFrame(project)
// ...
// ApplicationManager.getApplication().getService<>()
// ApplicationManager.getApplication().invokeAndWait {  }
// ...
// ToolWindowManager.getInstance(project).getToolWindow(id)
// ProjectManager.getInstance().openProjectsProjectManager.getInstance().openProjects

// Get via project.service<JavaWizProjectService>()
@Service(Service.Level.PROJECT)
class JavaWizProjectService(private val project: Project) : Disposable {
  init {
    // Every time a first use the project service, we access the global application service (which is responsible for JAR extraction)
    // This ensures that the temp dir with all files is created
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Initializing project service, accessing temp dir")
    service<JavaWizApplicationService>().printTempDir()
  }

  // components
  val communication = Communication(project)
  val debugger = Debugger(project)
  val frontend = Frontend(project)

  // gui
  val frontendToolWindow: ToolWindow by lazy {
    ToolWindowManager.getInstance(project).getToolWindow(Globals.Props.GUI_FRONTEND_TOOLWINDOWID)
      ?: error("[ERROR] Frontend ToolWindow not found")
  }

  val frontendToolWindowPanel: JWToolWindowPanel by lazy {
    frontendToolWindow.contentManager.contents[0].component as JWToolWindowPanel
  }
  val terminalToolWindow: ToolWindow by lazy {
    ToolWindowManager.getInstance(project).getToolWindow(Globals.Props.GUI_TERMINAL_TOOLWINDOWID)
      ?: error("[ERROR] Terminal ToolWindow not found")
  }
  val terminalToolWindowPanel: TerminalToolWindowPanel by lazy {
    (terminalToolWindow.contentManager.contents[0].component as TerminalToolWindowPanel).also {
      // Initialize input listener on first access to terminalToolWindowPanel (lazy init)
      it.addInputListener(InputListener { input ->
        communication.sendConsoleInput(project, input)
      })
    }
  }

  val isJavaWizRunning: Boolean
    get() = frontend.isRunning && debugger.isRunning && communication.isRunning

  var connectionInitialized: Boolean = false

  // Guard against re-entrant endDebug() calls.
  // communication.stop() can trigger the WebSocket session's finally-block, which calls
  // endDebug() again. The flag prevents a redundant concurrent shutdown.
  @Volatile
  private var isShuttingDown: Boolean = false

  /**
   * The Java file the user launched for the current session, or `null` when no session runs.
   * It decides which `main` method JavaWiz runs (see [getFileContents]) and is also sent to the
   * frontend when it lies outside the project, such as a scratch file.
   *
   * The action sets it on the UI thread when the session starts; the frontend connection reads it
   * on its own thread. `@Volatile` makes the new value visible to that thread.
   */
  @Volatile
  internal var launchFile: VirtualFile? = null

  /**
   * Number of characters in the console history last shown in the I/O window; see [hasNewConsoleText].
   * [startDebug] resets it on the UI thread, and frontend messages update it on the connection's
   * thread, so it is `@Volatile` like [launchFile].
   */
  @Volatile
  private var shownConsoleTextLength = 0

  var frontendPort = -1
  var communicationPort = -1
  var debuggerPort = -1

  // project files
  private val projectBaseDir: VirtualFile? = project.getBaseDirectories().firstOrNull()

  private val stopDebugOnDocumentChangeListener = object : DocumentListener {
    override fun documentChanged(event: DocumentEvent) {
      project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Document changed: ${event.document} --> JavaWiz endDebug")
      if (isJavaWizRunning) {
        endDebug()
      }
    }
  }

  init {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "JavaWizProjectService initialized")
  }

  //-------------------------------------------------
  // Public Methods
  //-------------------------------------------------
  /**
   * Starts a JavaWiz session that runs the `main` method of [launchFile]. [callback] lets the caller
   * update its button after the start succeeds or fails.
   */
  fun startDebug(launchFile: VirtualFile, callback: () -> Unit) {
    // Validate before opening tool windows or starting servers so an unsuitable PATH cannot
    // leave a partial JavaWiz session behind.
    when (val validation = JavaRuntime.check()) {
      is JavaRuntimeValidation.Failure -> {
        project.service<LoggerProjectService>().log(LogSource.PLUGIN, "[ERROR] ${validation.message}")
        showInformationMessage("error", validation.message, focusFrontend = false)
        callback()
        return
      }
      is JavaRuntimeValidation.Success -> project.service<LoggerProjectService>().log(
        LogSource.PLUGIN,
        "Using Java ${validation.javaMajorVersion} and javac ${validation.javacMajorVersion}."
      )
    }

    this.launchFile = launchFile
    // The new session starts with an empty I/O window, so its first console text counts as new.
    shownConsoleTextLength = 0
    attachDocumentListeners()

    findAvailablePorts()

    startGUIFrontend(project)
    startGUITerminal(project)
    runJavaWiz(callback)
  }

  fun endDebug(callback: () -> Unit = {}) {
    // Prevent re-entrant calls: communication.stop() can trigger the WebSocket session's
    // finally-block, which calls endDebug() again. Guard here to avoid redundant shutdowns.
    if (isShuttingDown) {
      project.service<LoggerProjectService>().log(LogSource.PLUGIN, "endDebug() skipped — shutdown already in progress.")
      return
    }
    isShuttingDown = true

    if (!(isJavaWizRunning || debugger.isRunning || communication.isRunning || frontend.isRunning)) {
      project.service<LoggerProjectService>().log(LogSource.PLUGIN, "No active debug session to end.")
      isShuttingDown = false
      return
    }

    try {
      endDebugImpl(callback)
    } finally {
      isShuttingDown = false
    }
  }

  private fun endDebugImpl(callback: () -> Unit = {}) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "endDebug() called")
    try {
      // correct connection state
      connectionInitialized = false

      // Stop all components regardless of whether all three were fully started —
      // this ensures cleanup even after a partial startup failure.
      // Order mirrors the VSCode extension: backend first, frontend second,
      // communication last. Stopping communication last means the WebSocket
      // session's finally-block fires only after everything else is already
      // torn down, so the re-entrant endDebug() call it triggers is harmlessly
      // ignored by the isShuttingDown guard.
      debugger.stop()
      frontend.stop()
      communication.stop()

      // Reset port assignments so stale values are never visible after session end
      frontendPort = -1
      communicationPort = -1
      debuggerPort = -1

      // UI teardown must happen on the EDT
      ApplicationManager.getApplication().invokeAndWait {
        removeHighlights(project)
        // Cleared after removeHighlights, which still needs it to find a launched scratch file.
        launchFile = null
        // Reset the plugin gui windows
        frontendToolWindowPanel.defaultFrontend()
        frontendToolWindow.hide(null)
        terminalToolWindow.hide(null)
      }

      // Notify the user
      callback()

      // Log the end of the debug session
      project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Debug session ended successfully.")

    } catch (e: Exception) {
      project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Error while ending debug session: $e")
    }
  }

  //-------------------------------------------------
  // private methods for startup
  //-------------------------------------------------
  private fun attachDocumentListeners() {
    // Add Listeners (Help: https://intellij-support.jetbrains.com/hc/en-us/community/posts/4578776718354-How-do-I-listen-for-editor-focus-events)
    val multicaster = EditorFactory.getInstance().eventMulticaster
    if (multicaster is EditorEventMulticasterEx) {
      // remove if already attached
      multicaster.removeDocumentListener(stopDebugOnDocumentChangeListener)
      // (re-)attach
      multicaster.addDocumentListener(stopDebugOnDocumentChangeListener, this)
    }
  }

  // opens the frontend GUI and then executes startGUITerminal()
  private fun startGUIFrontend(project: Project, callback: () -> Unit = {}) {
    ApplicationManager.getApplication().invokeAndWait {
      // MW: The following line does not work on my machine, the alternative splitting into two statements does work
      // frontendToolWindow.activate({ startGUITerminal(project, callback) }, true)

      frontendToolWindow.activate(null, true)
    }
  }

  // opens the terminal GUI and then executes runJavaWiz()
  private fun startGUITerminal(project: Project, callback: () -> Unit = {}) {
    ApplicationManager.getApplication().invokeAndWait {
      // MW: The following line does not work on my machine, the alternative splitting into two statements does work
      // guiTerminalToolWindow?.activate({ runJavaWiz(project, callback) }, false)

      terminalToolWindow.activate(null, true)
    }
  }

  // starts the JavaWiz components and refreshes the frontend
  private fun runJavaWiz(callback: () -> Unit = {}) {
    ApplicationManager.getApplication().invokeAndWait {
      startComponents(listOf(communication to communicationPort, debugger to debuggerPort, frontend to frontendPort))
    }
    callback()
  }

  /**
   * Starts the session's [parts] (each a component with its port) one after the other and returns
   * whether all of them became ready.
   *
   * It stops at the first part that fails: [startComponent] has then already ended the session, and
   * the later parts would only start without the parts they connect to, possibly with port `-1`,
   * and block the UI thread for another timeout each.
   */
  internal fun startComponents(parts: List<Pair<Component, Int>>): Boolean =
    parts.all { (component, port) -> startComponent(component, port) }

  /**
   * Starts [component] on [port] and waits until it is ready, at most `timeoutDurationMs`.
   * Returns `false` and ends the session when the part cannot be started or is not ready in time.
   */
  private fun startComponent(component: Component, port: Int): Boolean {
    if (!component.start(port)) {
      project.service<LoggerProjectService>()
        .log(LogSource.PLUGIN, "[ERROR] ${component.javaClass.simpleName} could not be started.")
      endDebug()
      return false
    }
    try {
      component.readyFuture.get(Globals.Props.TIMEOUT_DURATION_MS, TimeUnit.MILLISECONDS)
      project.service<LoggerProjectService>()
        .log(LogSource.PLUGIN, "${component.javaClass.simpleName} started successfully.")
      return true
    } catch (e: Exception) {
      project.service<LoggerProjectService>()
        .log(LogSource.PLUGIN, "[ERROR] ${component.javaClass.simpleName} could not be started in time: $e")
      endDebug()
      return false
    }
  }

  private fun afterStartupFinished() {
    // correct connection state
    connectionInitialized = true

    // finished!
    project.service<LoggerProjectService>()
      .log(LogSource.PLUGIN, "startup process finished, first highlight line received, JavaWiz is running.")
  }

  //-------------------------------------------------
  // Private Methods
  //-------------------------------------------------

  private fun getProjectFiles(): Map<String, VirtualFile> {
    val projectFiles : MutableMap<String, VirtualFile> = mutableMapOf()

    // Initialize Project Files Map
    val roots =
      ProjectRootManager.getInstance(project).contentRoots // TODO: check how this is different from projectBaseDir (which is currently unused?)
    for (root in roots) {
      collectJavaFiles(root, root, projectFiles)
    }

    // A launched file outside the content roots, such as a scratch file, must be sent as well.
    launchFile?.let { file ->
      if (file !in projectFiles.values) projectFiles[localUriOf(file)] = file
    }

    return projectFiles
  }

  /**
   * Returns the path under which [file] is sent to the frontend: relative to the first content root
   * that contains it, for example `pkg/Main.java`, or just the file name for a file outside the
   * project, for example `scratch.java`.
   */
  private fun localUriOf(file: VirtualFile): String {
    val roots = ProjectRootManager.getInstance(project).contentRoots
    return roots.firstNotNullOfOrNull { root -> VfsUtilCore.getRelativePath(file, root) } ?: file.name
  }

  private fun collectJavaFiles(root: VirtualFile, file: VirtualFile, projectFiles: MutableMap<String, VirtualFile>) {
    if (isHiddenFileOrDirectory(file.name)) return

    if (file.isDirectory) {
      @Suppress("UnsafeVfsRecursion")
      file.children.forEach { collectJavaFiles(root, it, projectFiles) }
    } else if (file.extension in Globals.Props.DEBUGABLE_EXTENSION) {
      val localUri = VfsUtilCore.getRelativePath(file, root) ?: file.name
      projectFiles[localUri] = file
    }
  }

  private fun setPorts(project: Project, value: IntArray?): Boolean {
    if (value == null || value.size != 3) return false

    frontendPort = value[0]
    communicationPort = value[1]
    debuggerPort = value[2]

    return true
  }

  private fun findAvailablePorts() {
    // Scan sequentially from STARTPORT. Each candidate port is probed by opening a
    // ServerSocket — if it succeeds the socket is kept open (not closed immediately)
    // so no other process can claim it between the probe and the Ktor bind.
    // All three sockets are released together just before setPorts() hands the port
    // numbers to the components, minimising the remaining TOCTOU window to a
    // near-zero back-to-back close/bind on the same machine.
    var currentPort = Globals.Props.STARTPORT
    val sockets = mutableListOf<ServerSocket>()

    try {
      while (sockets.size < 3) {
        try {
          sockets.add(ServerSocket(currentPort))
          project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Port $currentPort is available.")
        } catch (e: IOException) {
          project.service<LoggerProjectService>()
            .log(LogSource.PLUGIN, "Port $currentPort already in use, trying next port. ($e)")
        }
        currentPort++
      }
      val ports = intArrayOf(sockets[0].localPort, sockets[1].localPort, sockets[2].localPort)
      sockets.forEach { it.close() }
      setPorts(project, ports)
    } catch (e: Exception) {
      sockets.forEach { runCatching { it.close() } }
      project.service<LoggerProjectService>()
        .log(LogSource.PLUGIN, "[ERROR] Could not find available ports: $e")
      e.printStackTrace()
    }
  }

  private fun removeHighlights(project: Project) {
    for ((_, file) in getProjectFiles()) {
      val editors = FileEditorManager.getInstance(project).getEditors(file)
      for (editor in editors) {
        if (editor is TextEditor) {
          val markupModel: MarkupModel = editor.editor.markupModel
          markupModel.removeAllHighlighters()
        }
      }
    }
  }

  private fun setFocusToToolWindow(toolWindow: ToolWindow) {
    ApplicationManager.getApplication().invokeAndWait {
      toolWindow.activate(null, true, true)
    }
  }

  //-------------------------------------------------
  // Handle Frontend Requests
  //-------------------------------------------------
  fun highlightLine(aLineNumber: Int, filePath: String) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Highlighting line: $aLineNumber in file: $filePath")
    val entry = getProjectFiles()[filePath.replace("\"", "")] ?: return

    val fileManager = FileEditorManager.getInstance(project)
    ApplicationManager.getApplication().invokeAndWait { // Ensure this runs on the EDT - else it throws an exception
      val editors = fileManager.openFile(entry, true)// fileManager.getEditors(entry)
      for (editor in editors) {
        if (editor is TextEditor) {
          val markupModel: MarkupModel = editor.editor.markupModel
          markupModel.removeAllHighlighters()
          markupModel.addLineHighlighter(
            aLineNumber - 1, // 0 is the first line
            HighlighterLayer.SELECTION,
            Globals.GUI.EDITOR_TEXTATTR_EXEC
          )
        }
      }

      // set Focus to JavaWiz Tool Windows
      setFocusToToolWindow(frontendToolWindow)
    }

    // Update the connectionInitialized state once we receive the first "highlight line" request after a new start
    if (isJavaWizRunning && !connectionInitialized) afterStartupFinished()
  }

  fun hoverLine(aLineNumber: Int) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Hovering line: $aLineNumber")
  }

  fun setWritingEnabled(enabled: Boolean) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Setting writing enabled: $enabled")
    terminalToolWindowPanel.isWritingEnabled = enabled
    // The header then reads "JavaWiz I/O: waiting for input", so the request is visible even when
    // the user looks at another window. Tool window changes must run on the UI thread.
    ApplicationManager.getApplication().invokeLater {
      terminalToolWindow.title = if (enabled) "waiting for input" else ""
    }
    // set the focus to the right tool window
    setFocusToToolWindow(if (enabled) terminalToolWindow else frontendToolWindow)

    /* This was a non-perfect prototype for a real terminal,
    // according to CoPilot, we need to invoke this on the EDT
    /* Copilot Comment:
        Your plugin likely gets unloaded because setWritingEnabled accesses
        the Terminal API (TerminalToolWindowManager) from a coroutine or
        background thread, and the terminal widget is created asynchronously
        on the Event Dispatch Thread (EDT). If the coroutine resumes before
        the terminal is initialized, or if an exception occurs
        (e.g., accessing UI from the wrong thread), the plugin system may
        treat this as a critical error and unload your plugin.
     */
    invokeLater{
            val terminalToolWindowManager = getTerminalManagerTool()
            var terminal = getTerminal(terminalToolWindowManager)
            if (terminal == null) {
                terminal = terminalToolWindowManager.createShellWidget(
                        projectBaseDir.toString(),
                        Constants.PLUGIN_NAME,
                        true,
                        true)
            }
        }
     */
  }

  fun changeConsoleHistory(history: List<ConsoleHistoryItem>) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Changing console history")
    terminalToolWindowPanel.setHistory(history)
    if (hasNewConsoleText(history)) {
      // show() reopens the window if the user closed it, but leaves the keyboard focus in the
      // JavaWiz window, so stepping with the keyboard continues. Input requests use activate()
      // instead (see setWritingEnabled), because the user has to type next.
      ApplicationManager.getApplication().invokeLater { terminalToolWindow.show() }
    }
  }

  /**
   * Returns whether [history] contains more text (output, error output or input) than the history
   * shown before, and remembers its amount for the next call.
   *
   * The frontend resends the whole history after every step. It stays the same when a step adds
   * nothing to the console and gets shorter when the user steps back, so only a larger amount means
   * new text appeared, for example when stepping forward through the history onto a read.
   *
   * Example: `[output "a"]` → true, then `[output "a", input "5"]` → true,
   * then `[output "a"]` (stepped back) → false.
   */
  internal fun hasNewConsoleText(history: List<ConsoleHistoryItem>): Boolean {
    val textLength = history.sumOf { it.output.length + it.input.length + it.error.length }
    val hasNew = textLength > shownConsoleTextLength
    shownConsoleTextLength = textLength
    return hasNew
  }

  fun changeConsoleHistory(text: String) {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Changing console history (plain text)")
    terminalToolWindowPanel.setHistory(listOf(at.jku.ssw.javawiz.intellij.general.ConsoleHistoryItem(
      input = "", output = text.replace("\\n", "\n"), error = ""
    )))
  }

  fun clearConsoleHistory() {
    terminalToolWindowPanel.setHistory(emptyList())
    /* This was a non-perfect prototype for a real terminal
    ApplicationManager.getApplication().invokeAndWait {
            val terminalToolWindowManager = getTerminalManagerTool()
            var terminal = getTerminal(terminalToolWindowManager)
            if (terminal != null) {
                terminal.sendCommandToExecute("clear")
            }
        }
     */
  }

  fun showInformationMessage(type: String, message: String, focusFrontend: Boolean = true) {
    val notificationType = when (type) {
      "information" -> NotificationType.INFORMATION
      "warning" -> NotificationType.WARNING
      "error" -> NotificationType.ERROR
      else -> NotificationType.INFORMATION
    }

    Notifications.Bus.notify(
      Notification(
        Globals.Props.NOTIFICATION_GROUPID,
        Globals.Props.NOTIFICATION_TITLE,
        message,
        notificationType
      )
    )

    if (focusFrontend) {
      setFocusToToolWindow(frontendToolWindow)
    }
  }

  fun getFileContents(message: FrontendMessage): String {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "Getting all files with content")

    // map the result from DEBUGGABLE_EXTENSION to FileContent
    // Prefer unsaved editor content over the content on disk
    val fileEditorManager = FileEditorManager.getInstance(project)
    val fileContents = getProjectFiles().map { (localUri, file) ->
      val document = fileEditorManager.getEditors(file)
        .filterIsInstance<TextEditor>()
        .firstOrNull()
        ?.editor
        ?.document
      val content = document?.text ?: VfsUtilCore.loadText(file)
      FileContent(localUri, content)
    }

    // create the response (this must match the *exact* expected format in the frontend)!!!!
    val response = ResponseData(
      message = message, //Message(Constants.Strings.MESSAGE_KIND_FILE_CONTENT),
      result = Globals.Strings.MESSAGE_RESULT_SUCCESS,
      // The backend runs the main class of the launched file. `launchFile` is null only outside a
      // session; the empty path then makes the backend use the first main class it finds.
      data = GetFileContentsData(fileContents, launchFile?.let(::localUriOf) ?: "")
    )

    // parse to JSON and send it to the client
    return Json.encodeToString(response)
  }

  override fun dispose() {
    project.service<LoggerProjectService>().log(LogSource.PLUGIN, "JavaWizProjectService disposed")
    // Here we can add code that should be executed when the project closes (most probably due to closing IntelliJ)
    endDebug()
  }
}
