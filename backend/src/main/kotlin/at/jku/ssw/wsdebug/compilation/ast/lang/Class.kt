package at.jku.ssw.wsdebug.compilation.ast.lang

import at.jku.ssw.wsdebug.compilation.ast.AstItem

data class Class (
    override val begin: Int,
    override val end: Int,
    val name: String,
    val methods: List<Method>,
    /**
     * The line of each static field's declaration, by field name. The Event History View lists the initial values of
     * static fields there, because they are set by these declarations before `main` starts.
     */
    val staticFieldLines: Map<String, Int>,
) : AstItem(begin, end)
