@file:Suppress("JAVA_MODULE_DOES_NOT_EXPORT_PACKAGE")

package at.jku.ssw.wsdebug.compilation

import com.sun.tools.javac.tree.JCTree
import com.sun.tools.javac.tree.TreeScanner
import com.sun.tools.javac.code.Symbol

val IMPORT_BLACKLIST = listOf(
    "java.util.concurrent",
    "java.awt",
    "java.lang.reflect",
    "java.awt",
    "javafx",
)
val IDENT_BLACKLIST = listOf("Thread", "Runnable")
private val STREAM_TYPES = setOf(
    "java.util.stream.BaseStream",
    "java.util.stream.Stream",
    "java.util.stream.IntStream",
    "java.util.stream.LongStream",
    "java.util.stream.DoubleStream"
)

enum class UnsupportedFeature(val diagnostic: String) {
    PARALLEL_STREAM(
        "Parallel stream execution is unsupported; use a sequential stream instead. " +
                "Explicit parallel calls are rejected even when followed by sequential()."
    ),

    // JavaWiz connects the program's standard input and output to pipes, not to a terminal. The JDK creates a
    // console only for a terminal, so System.console() always returns null in JavaWiz. Every use is rejected, also
    // one behind a null check: recognizing such checks reliably would need data-flow tracking.
    CONSOLE(
        "Reading input through System.console() is not supported: programs in JavaWiz do not run in a terminal, " +
                "so System.console() returns null. Read input with a Scanner on System.in instead, " +
                "for example new Scanner(System.in).nextLine()."
    ),

    // JavaWiz notices that a program waits for input only while it reads System.in (see $JavaWiz.trackStandardInput).
    // A read through FileDescriptor.in bypasses System.in, so the program would wait without the console accepting input.
    STANDARD_INPUT_FILE_DESCRIPTOR(
        "Reading input through FileDescriptor.in is not supported: JavaWiz cannot see when such a read waits for input. " +
                "Read input with a Scanner on System.in instead, for example new Scanner(System.in).nextLine()."
    )
}

/**
 * Returns the unsupported way of reading input that [symbol] refers to, or null if it is not one. Comparing the
 * resolved symbol instead of the source text finds every spelling (`System.console()`, `java.lang.System.console()`,
 * a statically imported `console()`, `System::console`) and ignores the user's own `console()` methods or `in` fields.
 */
private fun unsupportedInputFeature(symbol: Symbol?): UnsupportedFeature? {
    val owner = symbol?.owner?.qualifiedName?.toString() ?: return null
    return when {
        symbol is Symbol.MethodSymbol && symbol.name.contentEquals("console") && owner == "java.lang.System" ->
            UnsupportedFeature.CONSOLE
        symbol is Symbol.VarSymbol && symbol.name.contentEquals("in") && owner == "java.io.FileDescriptor" ->
            UnsupportedFeature.STANDARD_INPUT_FILE_DESCRIPTOR
        else -> null
    }
}

fun generateWarnings(tree: JCTree.JCCompilationUnit): Set<String> {
    val visitor = WarningGenerator()
    tree.accept(visitor)
    return visitor.warnings
}

fun detectUnsupportedFeatures(tree: JCTree.JCCompilationUnit): Set<UnsupportedFeature> {
    val visitor = WarningGenerator()
    tree.accept(visitor)
    return visitor.unsupportedFeatures
}

class WarningGenerator() : TreeScanner() {
    var warnings = mutableSetOf<String>()
    var unsupportedFeatures = mutableSetOf<UnsupportedFeature>()

    override fun visitIdent(tree: JCTree.JCIdent) {
        val name = tree.toString()
        if (IDENT_BLACKLIST.contains(name)) {
            warnings += name
        }
        unsupportedInputFeature(tree.sym)?.let { unsupportedFeatures += it }
        super.visitIdent(tree)
    }

    override fun visitSelect(tree: JCTree.JCFieldAccess) {
        unsupportedInputFeature(tree.sym)?.let { unsupportedFeatures += it }
        super.visitSelect(tree)
    }

    override fun visitReference(tree: JCTree.JCMemberReference) {
        unsupportedInputFeature(tree.sym)?.let { unsupportedFeatures += it }
        super.visitReference(tree)
    }


    override fun visitImport(tree: JCTree.JCImport) {
        val importedPackageName = tree.toString()
        for(packageName in IMPORT_BLACKLIST) {
            if(importedPackageName.startsWith("import $packageName")) {
                warnings += packageName
            }
        }
        super.visitImport(tree)
    }

    override fun visitLambda(tree: JCTree.JCLambda) {
        warnings += "Lambda expressions"
        super.visitLambda(tree)
    }

    override fun visitApply(tree: JCTree.JCMethodInvocation) {
        val method = (tree.meth as? JCTree.JCFieldAccess)?.sym as? Symbol.MethodSymbol
        val isParallelStream = method?.name?.contentEquals("parallelStream") == true &&
                method.owner.qualifiedName.contentEquals("java.util.Collection")
        val isParallelBaseStream = method?.name?.contentEquals("parallel") == true &&
                method.owner.qualifiedName.toString() in STREAM_TYPES
        if (isParallelStream || isParallelBaseStream) {
            unsupportedFeatures += UnsupportedFeature.PARALLEL_STREAM
        }
        super.visitApply(tree)
    }

    override fun visitClassDef(tree: JCTree.JCClassDecl) {
        if (tree.typeParameters.isNotEmpty()) {
            warnings += "Generics"
        }
        super.visitClassDef(tree)
    }
}
