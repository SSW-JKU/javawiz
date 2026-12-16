@file:Suppress("JAVA_MODULE_DOES_NOT_EXPORT_PACKAGE")

package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.asStringWithStackTrace
import at.jku.ssw.wsdebug.OperationIdAllocator
import at.jku.ssw.wsdebug.compilation.*
import at.jku.ssw.wsdebug.compilation.ast.CallFixup
import at.jku.ssw.wsdebug.debugger.Debugger
import at.jku.ssw.wsdebug.debugger.StartStepTask
import at.jku.ssw.wsdebug.debugger.vm.VirtualMachine.Companion.DATA_STRUCTURE_CLASSES
import at.jku.ssw.wsdebug.debugger.vm.VirtualMachine.Companion.INTERNAL_CLASS_PATTERNS
import at.jku.ssw.wsdebug.debugger.vm.jdi.JDIVirtualMachine
import at.jku.ssw.wsdebug.identEachLine
import at.jku.ssw.wsdebug.logging.BackendLogFiles
import at.jku.ssw.wsdebug.outerClassMatchesOuterClassPattern
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import com.sun.source.tree.Tree
import com.sun.source.util.JavacTask
import com.sun.source.util.TreeScanner
import com.sun.tools.javac.tree.JCTree
import java.io.StringWriter
import java.nio.file.Paths
import javax.tools.ToolProvider


data class PetAnnotation(
    val action: String,
    val view: String?,
    val target: String?,
    val payload: String,
    val uri: String,
    val lineNr: Long
)

private var latestDebugger: Debugger? = null

private const val DEFAULT_VIEW = "MemoryView"
private const val JAVAWIZ_VIEW = "JavaWizView"
private val JAVAWIZ_TARGET_KINDS = setOf("button", "input", "ui")

internal fun exitLatestDebugger() {
    latestDebugger?.exit()
    latestDebugger = null
}

internal fun generateResponseFromString(message: String): Response {
    return try {
        val jsonWorker = jacksonObjectMapper()
        val request: Request = jsonWorker.readValue(message)

        generateResponse(request)
    } catch (ex: Exception) {
        println("  Could not convert message to request: ${ex.asStringWithStackTrace()}")
        ErrorResponse("Could not convert message to request: ${ex.message}", request = null)
    }
}

internal fun generateResponse(request: Request): Response {
    return try {
        println("[request]\n" + request.toString().identEachLine(4))
        processRequest(request) ?: ErrorResponse("Could not process request", request)
    } catch (ex: Exception) {
        println("  Error while processing request: ${ex.asStringWithStackTrace()}")
        ErrorResponse("Error while processing request: ${ex.message}", request)
    } catch (e: Error) {
        println("  Error while processing request: ${e.stackTraceToString()}")
        ErrorResponse("Error while processing request: ${e.message}", request)
    }
}

private fun processRequest(request: Request): Response? {
    when (request) {
        is Compile -> {
            return handleCompileRequest(request)
        }

        is StepRequest -> {
            latestDebugger?.let { debugger ->
                return StepResultResponse(request, debugger.step(request.toDebuggerStepTask(debugger)))
            }
        }

        is Diagnostics -> {
            return DiagnosticsResponse(request, DiagnosticsData(BackendLogFiles.readStdout(), BackendLogFiles.readStderr()))
        }

        is Input -> {
            latestDebugger?.let { debugger ->
                // either continue the last uncompleted request, or if no uncompleted request exists make a single step into
                return InputResponse(request, debugger.inputAndContinueInterruptedStep(request.text))
            }
        }
    }
    return null
}

private fun handleCompileRequest(request: Compile): Response {
    val timing = CompileTimingReport()
    try {
        val tShutdown = timing.now()
        exitLatestDebugger()
        timing.add("shutdown previous debugger: ${timing.elapsed(tShutdown)}ms")

        val tRequestSetup = timing.now()
        val excludeFromSteppingPatterns = (request.excludeFromSteppingPatterns ?: INTERNAL_CLASS_PATTERNS) + "$JAVAWIZ_PACKAGE.$JAVAWIZ_CLASS"
        val heapTraversalStopPatterns = (request.heapTraversalStopPatterns ?: INTERNAL_CLASS_PATTERNS) + "$JAVAWIZ_PACKAGE.$JAVAWIZ_CLASS"
        val dataStructurePatterns = request.dataStructurePatterns ?: DATA_STRUCTURE_CLASSES
        val additionalSourcePaths = if (request.vscExtensionActive) {
            listOf(JAVAWIZ_PATH)
        } else {
            listOf(JAVAWIZ_PATH, "In.java", "Out.java", "Rand.java").filter { name -> request.classContents.none { it.localUri.endsWith(name) } }
        }

        val requestSourceFiles = request.classContents.map { FilepathAndContent(it.localUri, it.content.replace('\t', ' ')) }
        timing.add("request setup: ${timing.elapsed(tRequestSetup)}ms (${requestSourceFiles.size} request files, ${additionalSourcePaths.size} additional paths)")

        val tAdditionalSources = timing.now()
        val additionalSourceCodes = additionalSourcePaths.map { name ->
            FilepathAndContent(
                name,
                request.let { it.javaClass.getResourceAsStream(BASE_RESOURCE_PATH + name)?.reader()?.readText() ?: "" },
            )
        }
        timing.add("load additional sources: ${timing.elapsed(tAdditionalSources)}ms (${additionalSourceCodes.size} files)")

        val tInitialJavacSetup = timing.now()
        val sources = requestSourceFiles + additionalSourceCodes
        val sourceFiles = sources.map { FakeJavaSourceFile(it) }
        val javac = ToolProvider.getSystemJavaCompiler()
        val out = StringWriter()
        val task = javac.getTask(
            out, null, null, null, null, sourceFiles
        ) as JavacTask
        timing.add("initial javac setup: ${timing.elapsed(tInitialJavacSetup)}ms (${sourceFiles.size} files)")

        timing.openBlock("parse + analyze")
        val tParse = timing.now()
        val trees = task.parse().toList()
        timing.add("parse: ${timing.elapsed(tParse)}ms (${trees.size} trees)")

        val tAnalyze = timing.now()
        val analyzedElements = task.analyze().toList() // needed for filling the symbol table
        timing.add("analyze (fill symbol table): ${timing.elapsed(tAnalyze)}ms (${analyzedElements.size} elements)")

        val tCollectUnits = timing.now()
        val allUnits = trees.filterIsInstance<JCTree.JCCompilationUnit>()
        timing.add("collect compilation units: ${timing.elapsed(tCollectUnits)}ms (${allUnits.size} units)")
        timing.closeBlock("(${allUnits.size} units)")

        duplicateClassMessage(allUnits)?.let { return CompileFailResponse(request, it) }

        // Classes marked as "excludeFromStepping" are not modified, i.e., we do not track their boolean condition evaluations and their array accesses.
        val tPartition = timing.now()
        val (internalCompilationUnits, compilationUnits) = allUnits.partition { cu -> isInternal(cu, excludeFromSteppingPatterns) }
        timing.add("partition internal files: ${timing.elapsed(tPartition)}ms (${compilationUnits.size} user, ${internalCompilationUnits.size} internal)")

        val tPetScan = timing.now()
        val treesInstance = com.sun.source.util.Trees.instance(task)
        val pets = mutableListOf<PetAnnotation>()
        compilationUnits.forEach { unit ->
            val source = unit.sourceFile.getCharContent(true).toString()
            PetScanner(unit, treesInstance, source, pets).scan(unit, null)
        }
        timing.add("scan PET annotations: ${timing.elapsed(tPetScan)}ms (${pets.size} annotations)")

        val tUnchangedFiles = timing.now()
        val unmodifiedInternalSources = internalCompilationUnits.map { unit ->
            val packageDot = if (unit.packageName == null) "" else (unit.packageName.toString() + ".")
            val prefix = if (request.vscExtensionActive) "" else packageDot.replace(".", "/")
            FilepathAndContent(
                prefix + unit.sourceFile.name,
                unit.sourceFile.getCharContent(true).toString()
            )
        }
        timing.add("collect unchanged internal files: ${timing.elapsed(tUnchangedFiles)}ms (${unmodifiedInternalSources.size} files)")

        val callFixup = CallFixup()
        val operationIdAllocator = OperationIdAllocator()
        timing.openBlock("instrumentation")
        val sourcePositions = treesInstance.sourcePositions
        val parseInfos = mutableListOf<ParseInfo>()
        // Files that do not compile together with the others are left out of the program; the frontend warns about them.
        val skippedFiles = mutableListOf<String>()
        compilationUnits.forEach {
            val parseInfo = modifyAndComputeParseInfos(it, callFixup, timing, sourcePositions, operationIdAllocator)
            if (parseInfo != null) parseInfos += parseInfo else skippedFiles += it.sourceFile.name
        }
        val totalConditions = parseInfos.sumOf { it.sourceInfo.conditions.size }
        val totalArrayAccesses = parseInfos.sumOf { it.sourceInfo.arrayAccesses.size }
        timing.closeBlock("(${compilationUnits.size} user + ${internalCompilationUnits.size} internal files) | $totalConditions conditions, $totalArrayAccesses array accesses")

        val unsupportedFeatures = parseInfos.flatMap { it.unsupportedFeatures }.toSet()
        if (unsupportedFeatures.isNotEmpty()) {
            return CompileFailResponse(request, unsupportedFeatures.joinToString("\n") { it.diagnostic })
        }

        val tCallFixup = timing.now()
        callFixup.resolve(task.types)
        timing.add("callFixup.resolve: ${timing.elapsed(tCallFixup)}ms")

        val tMainClassSelection = timing.now()
        var mainParseInfo: ParseInfo? = null
        if (request.openEditorLocalUri != null) {
            println("Frontend explicitly requested ${request.openEditorLocalUri} as main class")
            mainParseInfo = parseInfos.find { info -> info.localUri == request.openEditorLocalUri && info.sourceInfo.mainClass != null }
            if (mainParseInfo != null) {
                println("Requested main class found")
            } else {
                println("Requested main class not found. Following main classes would have been available: " + parseInfos.filter { info -> info.sourceInfo.mainClass != null }
                    .map { it.localUri })
            }
        }
        if (mainParseInfo == null) {
            mainParseInfo = parseInfos.find { it.sourceInfo.mainClass != null }
            println("Using first main class: " + mainParseInfo?.localUri)
        }
        timing.add("main class selection: ${timing.elapsed(tMainClassSelection)}ms (${mainParseInfo?.localUri ?: "none"})")
        if (mainParseInfo == null) {
            val message = out.toString().ifEmpty {
                "Could not find main class"
            }
            return CompileFailResponse(request, message)
        }

        fun modifiedUri(parseInfo: ParseInfo) = if (request.vscExtensionActive) parseInfo.localUri else parseInfo.packageExtendedUri

        val tModifiedSources = timing.now()
        val modifiedSources = parseInfos.map {
            FilepathAndContent(modifiedUri(it), it.modifiedSource)
        }
        timing.add("collect modified sources: ${timing.elapsed(tModifiedSources)}ms (${modifiedSources.size} files)")


        val mainUri = modifiedUri(mainParseInfo)
        val modifiedCompileResult = compile(
            mainUri,
            modifiedSources + unmodifiedInternalSources,
            additionalSourceCodes,
            timing = timing,
            timingLabel = "javac (modified)"
        )

        if (!modifiedCompileResult.success) {
            // Compile the original sources the same way, with all files on the source path: if they fail too, javac's output names
            // the user's own errors in the files that contain them; if they compile, the instrumentation broke the code.
            val tUnmodifiedSources = timing.now()
            val originalSources = parseInfos.map {
                FilepathAndContent(modifiedUri(it), it.source)
            }
            timing.add("collect original sources: ${timing.elapsed(tUnmodifiedSources)}ms (${originalSources.size} files)")

            val unmodifiedCompileResult = compile(
                mainUri,
                originalSources + unmodifiedInternalSources,
                additionalSourceCodes,
                timing = timing,
                timingLabel = "javac (unmodified)"
            )

            if (unmodifiedCompileResult.success) {
                throw Exception("Source code modification caused an unexpected compile error: " + modifiedCompileResult.compileOutput)
            }
            return CompileFailResponse(request, unmodifiedCompileResult.compileOutput)
        }

        val tJdiLaunch = timing.now()
        latestDebugger = Debugger(
            JDIVirtualMachine(
                mainParseInfo.sourceInfo.mainClass!!,
                Paths.get(COMPILATION_OUTPUT_DIR).toAbsolutePath().toString(),
                parseInfos,
                excludeFromSteppingPatterns,
                heapTraversalStopPatterns,
                dataStructurePatterns,
            )
        )
        timing.add("JDI launch: ${timing.elapsed(tJdiLaunch)}ms")

        val tFirstStep = timing.now()
        val firstStepResult = latestDebugger!!.step(StartStepTask())
        timing.add("first step: ${timing.elapsed(tFirstStep)}ms")

        val tWarnings = timing.now()
        val warnings = generateWarnings(parseInfos)
        timing.add("aggregate warnings: ${timing.elapsed(tWarnings)}ms (${warnings.size} warnings)")

        val tResponse = timing.now()
        return CompileSuccessResponse(
            request,
            CompileSendData(
                modifiedCompileResult,
                firstStepResult,
                parseInfos.flatMap { it.sourceInfo.typeNames },
                parseInfos.map { it.ast },
                warnings,
                skippedFiles,
                pets
            )
        ).also {
            timing.add("build compile response: ${timing.elapsed(tResponse)}ms")
        }
    } finally {
        timing.printWithTotal()
    }
}

fun parsePetComment(comment: String): PetAnnotation? {
    val cleaned = comment
        .replace("/*", "")
        .replace("*/", "")
        .lines().joinToString(" ") { it.trim().removePrefix("*").trim() }

    // extract action and payload
    val petPart = cleaned.substringAfter("@PET").trim()

    val colonIndex = petPart.indexOf(':')
//    if (colonIndex < 0) return null

//    val header = petPart.substring(0, colonIndex).trim()
//    val payload = petPart.substring(colonIndex + 1).trim()

    val header: String
    val payload: String

    if (colonIndex >= 0) {
        header = petPart.substring(0, colonIndex).trim()
        payload = petPart.substring(colonIndex + 1).trim()
    } else {
        header = petPart.trim()
        payload = ""
    }

    // extract action and modifiers
    val firstSpace = header.indexOf(' ')
    if (firstSpace < 0) return null

    val action = header.substring(0, firstSpace)
    val modifiers = header.substring(firstSpace + 1).trim()

    if (
        action != "Highlight" &&
        payload.isBlank()
    ) {
        return null
    }

    // extract target and view from modifiers
    var view: String? = null
    var target: String? = null

    val atIndex = modifiers.indexOf("at ")
    val inIndex = modifiers.indexOf("in ")

    if (atIndex in 0..<inIndex) {
        target = modifiers.substring(atIndex + 3, inIndex).trim()
        view = modifiers.substring(inIndex + 3).trim()
    } else if (inIndex in 0..<atIndex) {
        view = modifiers.substring(inIndex + 3, atIndex).trim()
        target = modifiers.substring(atIndex + 3).trim()
    } else if (atIndex >= 0 && inIndex < 0) {
        target = modifiers.substring(atIndex + 3).trim()
    }

    // a target is mandatory
    target ?: return null

    // use a target-specific default view if none was specified
    view = view ?: defaultPetView(target)

    return PetAnnotation(
        action = action,
        view = view,
        target = target,
        payload = payload,
        uri = "",
        lineNr = -1,
    )
}

private fun defaultPetView(target: String): String {
    val targetKind = target.substringBefore(' ').lowercase()
    return if (targetKind in JAVAWIZ_TARGET_KINDS) JAVAWIZ_VIEW else DEFAULT_VIEW
}

private class PetScanner(
    private val compilationUnit: JCTree.JCCompilationUnit,
    private val trees: com.sun.source.util.Trees,
    private val source: String,
    private val pets: MutableList<PetAnnotation>
) : TreeScanner<Void?, Void?>() {
    override fun scan(
        tree: Tree?,
        p: Void?
    ): Void? {

        val node = tree as? JCTree ?: return super.scan(tree, p)

        // Check relevant nodes
        if (node is JCTree.JCStatement || node is JCTree.JCMethodDecl) {

            val startPos =
                trees.sourcePositions.getStartPosition(
                    compilationUnit,
                    node
                )

            if (startPos >= 0) {

                val lineNr = compilationUnit.lineMap.getLineNumber(startPos)

                val petComments = findPetCommentsAbove(lineNr)

                petComments.forEach { comment ->

                    val pet = parsePetComment(comment) ?: return@forEach

                    pets.add(
                        pet.copy(
                            uri =
                                compilationUnit
                                    .sourceFile
                                    .name,
                            lineNr = lineNr
                        )
                    )
                }
            }
        }

        return super.scan(tree, p)
    }

    private fun findPetCommentsAbove(
        statementLine: Long
    ): List<String> {

        val lines = source.lines()

        val result = mutableListOf<String>()

        // Row directly above statement
        var currentLine = statementLine.toInt() - 2

        while (currentLine >= 0) {

            val line = lines[currentLine].trim()

            // skip empty lines
            if (line.isBlank()) {
                currentLine--
                continue
            }

            // Stop if there is no block comment directly above
            if (!line.endsWith("*/")) {
                break
            }

            // Save full comment
            val commentLines = mutableListOf<String>()

            while (currentLine >= 0) {

                val current = lines[currentLine]

                commentLines.add(0, current)

                if (current.contains("/*")) {
                    break
                }
                currentLine--
            }

            val fullComment = commentLines.joinToString("\n")

            if (fullComment.contains("@PET")){
                result.add(fullComment)
            }

            currentLine--
        }
        return result.reversed()
    }
}


/**
 * Returns an error message if two of the [units] declare a top-level class with the same fully qualified name,
 * otherwise `null`.
 *
 * Java allows a class name only once per package, and folders do not count: `B1/Helper.java` and
 * `B4/Helper.java` without a `package` line both declare `Helper`. javac would report "duplicate class" and leave
 * the second file out, so the program would run with whichever `Helper` came first, or not compile at all.
 * Refusing such programs gives the same clear message in any file order, for example:
 *
 * ```
 * Class Helper is declared in more than one file: Helper2.java, Helper.java.
 * Java allows a class name only once per package. Rename the class in one of these files or remove one of them.
 * ```
 *
 * Nested classes need no check: they can only clash when their top-level classes do.
 */
private fun duplicateClassMessage(units: List<JCTree.JCCompilationUnit>): String? {
    val filesByClassName = linkedMapOf<String, MutableList<String>>()
    units.forEach { unit ->
        val packageDot = if (unit.packageName == null) "" else (unit.packageName.toString() + ".")
        unit.typeDecls.filterIsInstance<JCTree.JCClassDecl>().forEach { classDecl ->
            filesByClassName.getOrPut(packageDot + classDecl.name) { mutableListOf() } += unit.sourceFile.name
        }
    }
    val duplicates = filesByClassName.filterValues { it.size > 1 }
    if (duplicates.isEmpty()) return null
    return duplicates.entries.joinToString("\n") { (className, files) ->
        "Class $className is declared in more than one file: ${files.joinToString(", ")}."
    } + "\nJava allows a class name only once per package. Rename the class in one of these files or remove one of them."
}

private fun generateWarnings(parseInfos: List<ParseInfo>) = buildSet {
    parseInfos.filter { it.featureWarnings.isNotEmpty() }
        .forEach { addAll(it.featureWarnings) }
}.toList()

private fun isInternal(compilationUnit: JCTree.JCCompilationUnit, internalClassPatterns: List<String>): Boolean {
    val packageDot = if (compilationUnit.packageName == null) "" else (compilationUnit.packageName.toString() + ".")
    val typeNames = compilationUnit.typeDecls.filterIsInstance<JCTree.JCClassDecl>().flatMap { getTypeNames(packageDot, it) }

    return typeNames.all { name -> name.outerClassMatchesOuterClassPattern(internalClassPatterns) }
}
