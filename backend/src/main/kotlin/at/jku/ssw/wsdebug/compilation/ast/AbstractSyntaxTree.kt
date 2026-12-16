package at.jku.ssw.wsdebug.compilation.ast
import at.jku.ssw.wsdebug.compilation.SourceFileInfo
import at.jku.ssw.wsdebug.compilation.ast.lang.AstFile

data class AbstractSyntaxTree(
    val file: AstFile,
    val localFileUri: String,
    /** What the backend learned about this file while compiling it; see [SourceFileInfo]. */
    val sourceInfo: SourceFileInfo
)
