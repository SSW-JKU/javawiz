@file:Suppress("JAVA_MODULE_DOES_NOT_EXPORT_PACKAGE")

package at.jku.ssw.wsdebug.compilation

import at.jku.ssw.wsdebug.OperationIdAllocator
import at.jku.ssw.wsdebug.communication.FilepathAndContent
import at.jku.ssw.wsdebug.compilation.ast.AbstractSyntaxTree
import at.jku.ssw.wsdebug.compilation.ast.AstGenerator
import at.jku.ssw.wsdebug.compilation.ast.CallFixup
import at.jku.ssw.wsdebug.compilation.ast.lang.AstFile
import at.jku.ssw.wsdebug.compilation.ast.showsImplicitConstructor
import at.jku.ssw.wsdebug.compilation.instrumentation.*
import com.sun.source.util.SourcePositions
import com.sun.tools.javac.code.Flags
import com.sun.tools.javac.tree.JCTree
import java.io.File
import java.io.StringWriter
import java.nio.file.Files
import java.nio.file.Paths
import javax.lang.model.element.Modifier
import javax.lang.model.type.ArrayType
import javax.lang.model.type.TypeKind
import javax.tools.*
import kotlin.io.path.isRegularFile

val COMPILATION_DIR_NAME = "JavaWiz-on-the-fly-compiler"
val COMPILATION_OUTPUT_DIR = Files.createTempDirectory(COMPILATION_DIR_NAME).toAbsolutePath().toString()
val COMPILATION_INPUT_DIR = Files.createTempDirectory(COMPILATION_DIR_NAME)
val BASE_RESOURCE_PATH = "/additionalclasses/"
val JAVAWIZ_PACKAGE = "jwdebug"
val JAVAWIZ_CLASS = "\$JavaWiz"
val JAVAWIZ_PATH = "$JAVAWIZ_PACKAGE/$JAVAWIZ_CLASS.java"
/** The field that instrumentation adds to each main class to install `$JavaWiz`'s standard input tracking. */
val JAVAWIZ_STANDARD_INPUT_FIELD = "\$javaWizStandardInput"

fun compile(
    mainUri: String,
    sources: List<FilepathAndContent>,
    additionalSources: List<FilepathAndContent>,
    timing: CompileTimingReport? = null,
    timingLabel: String = "javac"
): CompileResult {
    timing?.openBlock(timingLabel)
    println("OnTheFlyCompiler.compile called with mainUri '$mainUri', sources '${sources.map { it.localUri }}', additionalSources '${additionalSources.map { it.localUri }}'")

    val tSetup = timing?.now()
    val javac: JavaCompiler = ToolProvider.getSystemJavaCompiler()
    val sourceFiles = sources.map { FakeJavaSourceFile(it) }
    val additionalSourceFiles = additionalSources.map { FakeJavaSourceFile(it) }
    val main = sourceFiles.find { it.contents.localUri == mainUri } ?: error("Main source file with URI $mainUri not found among provided sources.")

    val allSources = sourceFiles + additionalSourceFiles.filter { additionalSourceFile -> sourceFiles.none { sourceFile -> sourceFile.name == additionalSourceFile.name } }

    val fileManager = javac.getStandardFileManager(null, null, null)
    val mainCompilationUnit: List<FakeJavaSourceFile> = listOf(main)
    val outWriter = StringWriter()
    val diagnosticListener: DiagnosticListener<in JavaFileObject?>? = null

    val DEBUG_FLAG = "-g"
    val options: List<String> = listOf(DEBUG_FLAG)
    val classesToBeAnnotationProcessed: List<String>? = null
    if (tSetup != null) {
        timing.add("setup: ${timing.elapsed(tSetup)}ms (${sourceFiles.size} source files, ${additionalSourceFiles.size} additional files)")
    }

    val tFileManager = timing?.now()
    initializeFileManager(fileManager, mainUri, allSources)
    if (tFileManager != null) {
        timing.add("initializeFileManager: ${timing.elapsed(tFileManager)}ms")
    }

    val tGetTask = timing?.now()
    val task = javac.getTask(outWriter, fileManager, diagnosticListener, options, classesToBeAnnotationProcessed, mainCompilationUnit)
    if (tGetTask != null) {
        timing.add("getTask: ${timing.elapsed(tGetTask)}ms")
    }
    println(
        "Compilation calling javac.getTask with outWriter '$outWriter', fileManager '$fileManager', diagnosticListener '$diagnosticListener', options '$options', classes '$classesToBeAnnotationProcessed', " +
                "compilationUnits '$mainCompilationUnit'"
    )

    val tCall = timing?.now()
    val success = task.call()
    if (tCall != null) {
        timing.add("task.call: ${timing.elapsed(tCall)}ms")
    }
    timing?.closeBlock("(${sources.size} files)")
    return CompileResult(success, withoutCompilationInputDir(outWriter.toString()))
}

/**
 * javac names the files it finds through the source path by their full path in the temporary input directory, for example
 * `C:\...\JavaWiz-on-the-fly-compiler123\p\Helper.java:4: error: ...`. Cuts that directory off and writes the rest of the path
 * with `/`, so the user sees `p/Helper.java:4:`, the way javac names the main file.
 */
internal fun withoutCompilationInputDir(
    output: String,
    inputDir: String = COMPILATION_INPUT_DIR.toAbsolutePath().toString(),
    separator: Char = File.separatorChar
): String =
    // The file path ends at the ':' before the line number; file names cannot contain ':' on Windows.
    Regex(Regex.escape(inputDir + separator) + "([^:\\r\\n]*)").replace(output) { it.groupValues[1].replace(separator, '/') }

private fun initializeFileManager(fileManager: StandardJavaFileManager, mainUri: String, sourceFiles: List<FakeJavaSourceFile>) {
    File(COMPILATION_OUTPUT_DIR).deleteRecursively()
    Files.createDirectories(Paths.get(COMPILATION_OUTPUT_DIR))
    fileManager.setLocation(StandardLocation.CLASS_OUTPUT, listOf(File(COMPILATION_OUTPUT_DIR)))

    File(COMPILATION_INPUT_DIR.toAbsolutePath().toString()).deleteRecursively()
    Files.createDirectories(COMPILATION_INPUT_DIR)

    // Only the main file is compiled directly; javac finds the other files through the source path, under a folder whose
    // subfolders match their package, for example p.Helper as p/Helper.java. The backend does not know which folder that is,
    // so every folder that encloses the main file is a candidate, from the outermost to the innermost. For the main file
    // app/src/main/java/p/Main.java, the source path is the input folder, app, app/src, app/src/main, app/src/main/java,
    // and app/src/main/java/p. The input folder comes first because it also holds JavaWiz's own files, such as In.java.
    val enclosingFolders = Paths.get(mainUri).parent?.let { mainFolder ->
        (1..mainFolder.nameCount).map { COMPILATION_INPUT_DIR.resolve(mainFolder.subpath(0, it)) }
    } ?: listOf()
    val sourcePaths = listOf(COMPILATION_INPUT_DIR) + enclosingFolders

    fileManager.setLocation(StandardLocation.SOURCE_PATH, sourcePaths.map { it.toFile() })

    for (fake in sourceFiles) {
        val path = Paths.get(COMPILATION_INPUT_DIR.toString(), fake.name)
        Files.createDirectories(path.parent)
        Files.write(path, fake.contents.content.encodeToByteArray())
    }

    printInputDirectoryContents()
}

private fun printInputDirectoryContents() {
    println("Compilation input directory content (${COMPILATION_INPUT_DIR.toAbsolutePath()}):")
    Files.walk(COMPILATION_INPUT_DIR).use { paths ->
        paths
            .sorted()
            .forEach { path -> if (path.isRegularFile()) println("  $path") }
    }
}

fun modifyAndComputeParseInfos(
    tree: JCTree.JCCompilationUnit,
    callFixup: CallFixup,
    timing: CompileTimingReport,
    sourcePositions: SourcePositions,
    operationIdAllocator: OperationIdAllocator = OperationIdAllocator()
): ParseInfo? {
    val label = tree.sourceFile.name.substringAfterLast('/')
    timing.openBlock("$label total")
    try {
        val positioning = Positioning(tree, sourcePositions)
        val t0 = timing.now()
        val packageDot = if (tree.packageName == null) "" else (tree.packageName.toString() + ".")
        val typeNames = tree.typeDecls.filterIsInstance<JCTree.JCClassDecl>().flatMap { getTypeNames(packageDot, it) }
        timing.add("collectTypeNames: ${timing.elapsed(t0)}ms (${typeNames.size} classes)")

        val t1 = timing.now()
        val astFile = AstGenerator(positioning, callFixup).generateAstFile(tree)
        timing.add("generateAst: ${timing.elapsed(t1)}ms (${typeNames.size} classes)")

        val t2 = timing.now()
        val conditions = generateConditions(tree, positioning)
        timing.add("generateConditions: ${timing.elapsed(t2)}ms (${conditions.size} conditions)")

        val t3 = timing.now()
        val (arrayAccesses, indexWrappers) = generateArrayAccessInfo(tree, positioning)
        timing.add("generateArrayAccessInfo: ${timing.elapsed(t3)}ms (${arrayAccesses.size} accesses, ${indexWrappers.size} wrappers)")

        val t4 = timing.now()
        val streamOperationInstrumentationInfos = collectStreamOperationInstrumentationInfos(tree, positioning, operationIdAllocator)
        timing.add("collectStreamOperationInstrumentationInfos: ${timing.elapsed(t4)}ms (${streamOperationInstrumentationInfos.size} stream ops)")

        val t5 = timing.now()
        val collectorFlatMappingMappers = collectCollectorFlatMappingMappers(tree, positioning)
        val mainClassDeclaration = findMainClassDeclaration(tree)
        val standardInputTrackingSite = mainClassDeclaration?.let { findStandardInputTrackingSite(it, positioning) }
        val instrumentationInsertions = buildInstrumentationInsertions(
            conditions, indexWrappers, streamOperationInstrumentationInfos, collectorFlatMappingMappers, standardInputTrackingSite
        )
        timing.add("buildInstrumentationInsertions: ${timing.elapsed(t5)}ms (${instrumentationInsertions.size} points)")

        val t6 = timing.now()
        val content = tree.sourceFile.getCharContent(true).toString()
        timing.add("readSourceContent: ${timing.elapsed(t6)}ms (${content.lines().size} lines)")

        val t7 = timing.now()
        val modified = applySourceInsertions(content, instrumentationInsertions)
        timing.add("applySourceInsertions: ${timing.elapsed(t7)}ms (${content.lines().size} -> ${modified.lines().size} lines)")

        val t8 = timing.now()
        val featureWarnings = generateWarnings(tree)
        timing.add("generateWarnings: ${timing.elapsed(t8)}ms (${featureWarnings.size} warnings)")
        val unsupportedFeatures = detectUnsupportedFeatures(tree)

        val sourceInfo = SourceFileInfo(
            typeNames,
            mainClassDeclaration?.let { packageDot + it.name },
            methodLines(astFile),
            initializerLines(tree, positioning),
            conditions.map { it.content },
            arrayAccesses,
        )
        val parseInfo = ParseInfo(
            tree.sourceFile.name,
            packageDot.replace('.', '/') + tree.sourceFile.name.substringAfterLast('/'),
            content,
            modified,
            AbstractSyntaxTree(astFile, tree.sourceFile.name, sourceInfo),
            featureWarnings,
            unsupportedFeatures
        )
        timing.closeBlock()
        return parseInfo
    } catch (e: NullPointerException) {
        /*
        * In all known cases, NPE is thrown when symbol table is not completely filled due to compile error.
        * The confirmed case is a class that another file in the same package already declares: javac reports
        * "duplicate class" and creates no symbols for the second class's methods (see CallFixup.registerMethodOrConstructor).
        * The request handler now refuses duplicate classes before this point, so this catch is a safety net; it still
        * reports every file left out here to the user as a warning.
        * I know no other way of checking whether a syntactically correct file contributes to a compile error.
        * If a compile error occurs, we do not want to stop handling the request but instead move on to files with complete symbol table.
        * Therefore, we just ignore files with incomplete symbol table.
        * Risk: NPE's thrown for other reasons will be erroneously caught as well.
        * */
        timing.closeBlock("(skipped: incomplete symbol table)")
        return null
    }
}

private fun methodLines(astFile: AstFile): Set<Int> {
    val result = mutableSetOf<Int>()
    astFile.classes
        .flatMap { it.methods }
        .forEach {
            result.addAll(IntRange(it.begin, it.end))
        }
    return result.toSet()
}

/**
 * Returns the lines of the instance field initializers (`int b = 2;`) and instance initializer blocks (`{ c = 7; }`)
 * of every class in [tree] whose constructor steps are shown: classes that declare a constructor in the source, and
 * classes whose implicit constructor is shown (see [showsImplicitConstructor]).
 *
 * Java runs these as part of each constructor, right after `super(...)`, so the debugger stops on them inside `<init>`.
 * Their lines lie outside every method, so the debugger would otherwise hide these steps like those of a hidden
 * implicit constructor. The other classes without a constructor in the source are left out: their initializers stay
 * hidden, together with the implicit constructor that runs them. javac adds that implicit constructor to the tree with
 * the flag [Flags.GENERATEDCONSTR]; record classes and their canonical constructors cannot have instance initializers.
 */
private fun initializerLines(tree: JCTree.JCCompilationUnit, positioning: Positioning): Set<Int> {
    fun lines(decl: JCTree.JCClassDecl): List<Int> {
        val hasSourceConstructor = decl.members.any {
            it is JCTree.JCMethodDecl && it.sym?.isConstructor == true && (it.mods.flags and Flags.GENERATEDCONSTR) == 0L
        }
        val constructorShown = hasSourceConstructor || showsImplicitConstructor(decl.sym)
        val initializers = if (!constructorShown) emptyList() else decl.members.filter {
            (it is JCTree.JCVariableDecl && it.init != null && (it.mods.flags and Flags.STATIC.toLong()) == 0L) ||
                    (it is JCTree.JCBlock && (it.flags and Flags.STATIC.toLong()) == 0L)
        }
        return initializers.flatMap { positioning.getBeginLine(it)..positioning.getEndLine(it) } +
                decl.members.filterIsInstance<JCTree.JCClassDecl>().flatMap { lines(it) }
    }
    return tree.typeDecls.filterIsInstance<JCTree.JCClassDecl>().flatMap { lines(it) }.toSet()
}

/** Returns the first top-level class, record, enum, or implicit class of a compact source file that declares a `main` method. */
private fun findMainClassDeclaration(tree: JCTree.JCCompilationUnit): JCTree.JCClassDecl? {
    val classDeclarations = tree.typeDecls.filterIsInstance<JCTree.JCClassDecl>().filterNot { it.modifiers.toString().contains("interface") }
    return classDeclarations.find { cls ->
        cls.members.filterIsInstance<JCTree.JCMethodDecl>().any(::isCandidateMainMethod)
    }
}

/**
 * Reports whether javac attributed [method] as a directly declared Java 25 candidate main method.
 *
 * Candidate methods return `void`, have non-private access, and accept either no arguments or one
 * `String[]`/`String...` argument. They may be static or instance methods; the Java launcher owns
 * candidate priority and instance construction after JavaWiz selects the containing top-level class.
 */
private fun isCandidateMainMethod(method: JCTree.JCMethodDecl): Boolean {
    if (!method.name.contentEquals("main") || method.mods.getFlags().contains(Modifier.PRIVATE)) {
        return false
    }
    if (method.restype.type.kind != TypeKind.VOID) {
        return false
    }
    if (method.params.isEmpty()) {
        return true
    }
    if (method.params.size != 1) {
        return false
    }

    val parameterType = method.params.single().vartype.type as? ArrayType ?: return false
    return parameterType.componentType.toString() == "java.lang.String"
}

data class ParseInfo(
    val localUri: String,
    val packageExtendedUri: String,
    val source: String,
    val modifiedSource: String,
    val ast: AbstractSyntaxTree,
    val featureWarnings: Set<String>,
    val unsupportedFeatures: Set<UnsupportedFeature>
) {
    /** What the backend learned about this file while compiling it. It is stored once, in the syntax tree sent to the frontend. */
    val sourceInfo get() = ast.sourceInfo
}

fun getTypeNames(packageDot: String, tree: JCTree.JCClassDecl): List<String> {
    val flatInnerClassDeclarations = tree.members.filterIsInstance<JCTree.JCClassDecl>()
    val recursiveInnerClasses = flatInnerClassDeclarations.flatMap { inner ->
        getTypeNames("", inner).map {
            packageDot + tree.name.toString() + "\$" + it
        }
    }
    return listOf(packageDot + tree.name.toString()) + recursiveInnerClasses
}
