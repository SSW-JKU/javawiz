@file:Suppress("JAVA_MODULE_DOES_NOT_EXPORT_PACKAGE")

package at.jku.ssw.wsdebug.compilation.ast

import at.jku.ssw.wsdebug.compilation.ast.lang.*
import at.jku.ssw.wsdebug.compilation.instrumentation.Positioning
import com.sun.source.tree.CompilationUnitTree
import com.sun.tools.javac.code.Flags
import com.sun.tools.javac.code.Symbol
import com.sun.tools.javac.tree.JCTree
import com.sun.tools.javac.tree.TreeInfo

val CONSTRUCTOR_NAME = "<init>"

/**
 * Reports whether the debugger shows the steps of the constructor that javac adds to [cls] when its source declares
 * none. It does so only when its superclasses, followed upward through the classes of the program, lead to a
 * constructor written in the source, so that the steps lead into a constructor the user wrote. For example,
 * `new Sub()` with `class Sub extends Base {}` and `Base() { v = 1; }` stops on the line `class Sub extends Base {`
 * for the `super()` call, runs `Base()`, then runs the field initializers of `Sub`. With `class Mid extends Base {}`
 * and `class Sub extends Mid {}`, both `Sub()` and `Mid()` are shown.
 *
 * Hidden stay the added constructors of a chain that has no constructor written in the source, such as
 * `class A { int a = 1; }` and `class B extends A {}`: they only call `super()` and run field initializers, which
 * are not shown either. The same holds when the chain reaches `Object` or a JDK class such as `Exception` without
 * such a constructor, and for enums and records.
 */
fun showsImplicitConstructor(cls: Symbol.ClassSymbol): Boolean {
    var superclass = cls.superclass?.tsym as? Symbol.ClassSymbol
    // Cyclic inheritance (`class A extends B`, `class B extends A`) is a compile error, but the syntax tree is still
    // built, so the walk stops at a class it has already seen.
    val seen = mutableSetOf(cls)
    // javac sets FROM_SOURCE on every class it enters from a source file of this compilation, in any of its files.
    while (superclass != null && seen.add(superclass) && (superclass.flags() and Flags.FROM_SOURCE.toLong()) != 0L) {
        val declaresConstructor = superclass.members().getSymbols { it.isConstructor }
            .any { (it.flags() and Flags.GENERATEDCONSTR) == 0L }
        if (declaresConstructor) return true
        superclass = superclass.superclass?.tsym as? Symbol.ClassSymbol
    }
    return false
}

class AstGenerator(val pos: Positioning, val callFixup: CallFixup) {
    fun generateAstFile(node: CompilationUnitTree): AstFile {
        val real = node as JCTree.JCCompilationUnit
        fun classes(decl: JCTree.JCClassDecl): List<Class> =
            listOf(generateClass(decl))+
                    decl.defs.filterIsInstance<JCTree.JCClassDecl>().flatMap {classes(it)}
        val file = AstFile(
            pos.getBeginLine(real),
            pos.getEndLine(real),
            real.typeDecls.filterIsInstance<JCTree.JCClassDecl>().flatMap { classes(it) }
        )
        file.labelEndOfStatementList()
        return file
    }

   private fun generateClass(node: JCTree.JCClassDecl): Class {
        return Class(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            node.sym.flatName().toString(),
            node.members.filterIsInstance<JCTree.JCMethodDecl>()
                .filterNot { it.body == null }
                .map { generateMethod(it) },
            staticFieldLines(node),
        )
    }

    /**
     * Returns the declaration line of each static field of [node]: fields declared `static`, enum constants (javac
     * marks them static), and the fields of an interface, which are static without the keyword.
     */
    private fun staticFieldLines(node: JCTree.JCClassDecl): Map<String, Int> {
        val isInterface = (node.mods.flags and Flags.INTERFACE.toLong()) != 0L
        return node.members.filterIsInstance<JCTree.JCVariableDecl>()
            .filter { isInterface || (it.mods.flags and Flags.STATIC.toLong()) != 0L }
            .associate { it.name.toString() to pos.getBeginLine(it) }
    }

    private fun generateMethod(node: JCTree.JCMethodDecl): Method {
        val uuid = callFixup.registerMethodOrConstructor(node)
        val className = node.sym.owner.name.toString()
        var signature = "${node.restype} ${node.name} (${node.params})"
        if (node.sym.isConstructor) {
            signature = "$className $className (${node.params})"
        }
        val begin = pos.getBeginLine(node)
        val body = withAddedSuperCallOnlyIfShown(node, generateBlock(node.getBody()))
        // javac places the constructor it adds on the class declaration line and gives it no end position, so its
        // range ends on line 0 and contains no line. The debugger shows only steps on lines inside a method, so this
        // keeps the constructor hidden. A shown implicit constructor gets its class line as its whole range instead,
        // like a one-line constructor `Sub() { super(); }`, so its steps are shown and the Flowchart View finds its
        // `super();` call on that line.
        val shownImplicitConstructor = (node.mods.flags and Flags.GENERATEDCONSTR) != 0L &&
                showsImplicitConstructor(node.sym.owner as Symbol.ClassSymbol)
        return Method(
            begin,
            if (shownImplicitConstructor) begin else pos.getEndLine(node),
            node.name.toString(),
            signature,
            if (shownImplicitConstructor) body.onLine(begin) else body,
            className,
            node.params.length(),
            uuid
        )
    }

    /**
     * Returns the [body] generated for the constructor [node], with the `super();` that javac adds kept only where it
     * leads to a constructor whose steps are shown. javac adds `super();` as the first statement of every constructor
     * that starts with neither `super(...)` nor `this(...)`, without an end position in the source.
     *
     * - When it calls a constructor of `Object` or a JDK class, or an added constructor of the program that stays
     *   hidden (see [showsImplicitConstructor]), it is left out: nothing of that call is shown, and the Flowchart View
     *   should not draw a statement that nobody wrote. `Base() { v = 1; }` in `class Base` gets the body `v = 1;`.
     * - Otherwise it stays, because the Flowchart View draws the called constructor at this call, and it is placed on
     *   its begin line, so it is highlighted on the step that runs it, like a `super();` written there. With
     *   `class Base extends Top` and `Top() { t = 1; }`, `Base() { v = 1; }` gets the body `super(); v = 1;`.
     */
    private fun withAddedSuperCallOnlyIfShown(node: JCTree.JCMethodDecl, body: Block): Block {
        val first = node.body.statements.firstOrNull() ?: return body
        if (!node.sym.isConstructor || !TreeInfo.isSuperCall(first) || pos.hasEndPosition(first)) return body
        val called = TreeInfo.symbol(((first as JCTree.JCExpressionStatement).expr as JCTree.JCMethodInvocation).meth)
        val calledClass = called?.owner as? Symbol.ClassSymbol
        val calledIsShown = calledClass != null && (calledClass.flags() and Flags.FROM_SOURCE.toLong()) != 0L &&
                ((called.flags() and Flags.GENERATEDCONSTR) == 0L || showsImplicitConstructor(calledClass))
        val superCall = body.statements.first() as Statement
        val rest = body.statements.drop(1)
        return Block(body.begin, body.end, if (calledIsShown) listOf(superCall.copy(end = superCall.begin)) + rest else rest)
    }

    /** Returns this block with itself and its statements placed on [line], for a block that has no end position. */
    private fun Block.onLine(line: Int): Block =
        Block(line, line, statements.map { if (it is Statement) it.copy(begin = line, end = line) else it })

    private fun generateBlock(node: JCTree.JCBlock): Block {
        return Block(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            node.statements.map { generateAstItem(it) }
        )
    }

    private fun generateIf(node: JCTree.JCIf): IfStatement {
        var falseCase: Block? = null
        if (node.elseStatement !== null) {
            val elseStmt = node.elseStatement
            falseCase =
                if (elseStmt is JCTree.JCIf) {
                    val elseThen = generateIf(elseStmt)
                    Block(elseThen.begin, elseThen.end, listOf(elseThen))
                } else {
                    if (elseStmt is JCTree.JCBlock) {
                        generateBlock(elseStmt)
                    } else {
                        Block(
                            pos.getBeginLine(elseStmt),
                            pos.getEndLine(elseStmt),
                            listOf(generateAstItem(elseStmt))
                        )
                    }
                }
        }
        val code = (node.condition as JCTree.JCParens).expr.toString()
        return IfStatement(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            "$code?",
            pos.getBeginLine(node.condition),
            pos.getEndLine(node.condition),
            if (node.thenStatement is JCTree.JCBlock) generateBlock(node.thenStatement as JCTree.JCBlock)
            else
                Block(
                    pos.getBeginLine(node.thenStatement),
                    pos.getEndLine(node.thenStatement),
                    listOf(generateAstItem(node.thenStatement))
                ),
            falseCase,
            findCalls(node.condition, code)
        )
    }

    private fun generateAstItem(node: JCTree.JCStatement): AstItem {
        return when(node) {
            is JCTree.JCBlock -> generateBlock(node)
            is JCTree.JCWhileLoop -> generateWhileLoop(node)
            is JCTree.JCIf -> generateIf(node)
            is JCTree.JCDoWhileLoop -> generateDoWhileLoop(node)
            is JCTree.JCBreak -> {
                return Statement(
                    pos.getBeginLine(node),
                    pos.getEndLine(node),
                    node.toString().dropLast(1),
                    findCalls(node),
                    StatementType.BREAK
                )
            }
            is JCTree.JCThrow -> {
                return Statement(
                    pos.getBeginLine(node),
                    pos.getEndLine(node),
                    node.toString().dropLast(1),
                    findCalls(node),
                    StatementType.THROW
                )
            }
            is JCTree.JCContinue -> {
                return Statement(
                    pos.getBeginLine(node),
                    pos.getEndLine(node),
                    node.toString().dropLast(1),
                    findCalls(node),
                    StatementType.CONTINUE
                )
            }
            is JCTree.JCReturn -> {
                return Statement(
                    pos.getBeginLine(node),
                    pos.getEndLine(node),
                    node.toString().dropLast(1),
                    findCalls(node),
                    StatementType.RETURN
                )
            }
            is JCTree.JCYield -> {
                return Statement(
                    pos.getBeginLine(node),
                    pos.getEndLine(node),
                    node.toString().dropLast(1),
                    findCalls(node),
                    StatementType.YIELD
                )
            }
            is JCTree.JCForLoop -> generateForLoop(node)
            is JCTree.JCSwitch -> generateSwitch(node)
            is JCTree.JCTry -> generateTryCatchFinallyBlock(node)
            else -> Statement(
                pos.getBeginLine(node),
                pos.getEndLine(node),
                node.toString(),
                findCalls(node),
            )
        }
    }

    private fun generateTryCatchFinallyBlock(node: JCTree.JCTry): TryCatchFinally {
        return TryCatchFinally(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            generateBlock(node.block),
            node.catches.map {
                CatchClause(
                    pos.getBeginLine(it),
                    if (it.body.statements.isEmpty()) {
                        pos.getEndLine(it)
                    } else {
                        pos.getEndLine(it.body.statements.last())
                    },
                    it.parameter.toString(),
                    pos.getBeginLine(it.parameter),
                    pos.getEndLine(it.parameter),
                    generateBlock(it.body)
                )
            },
            if (node.finallyBlock !== null) generateBlock(node.finallyBlock) else null
        )
    }

    private fun generateSwitch(node: JCTree.JCSwitch): Switch {
        val switchEntries = mutableListOf<SwitchEntry>()

        var defaultEntry: SwitchEntry? = null

        var currentBegin: Int? = null
        val leftOverLabels = mutableListOf<String>()
        for (entry in node.cases) {
            if (entry.labels.isEmpty()) {
                defaultEntry =
                    SwitchEntry(
                        pos.getBeginLine(entry),
                        pos.getEndLine(entry),
                        listOf("default"),
                        Block(
                            pos.getBeginLine(entry),
                            pos.getEndLine(entry),
                            entry.statements.map { stmt -> generateAstItem(stmt) }
                        ),
                        true
                    )
           } else if (entry.statements == null || entry.statements.isEmpty()) {
                currentBegin = pos.getBeginLine(entry)
                leftOverLabels.addAll(entry.labels.map { l -> l.toString() })
            } else {
                switchEntries.add(
                    SwitchEntry(
                        currentBegin ?: pos.getBeginLine(entry),
                        pos.getEndLine(entry),
                        leftOverLabels.union(entry.labels.map { l -> l.toString() }).toList(),
                        Block(
                            currentBegin ?: pos.getBeginLine(entry),
                            pos.getEndLine(entry),
                            entry.statements.map { stmt -> generateAstItem(stmt) }
                        )
                    )
                )
                currentBegin = null
                leftOverLabels.clear()
            }
        }

        return Switch(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            (node.selector as JCTree.JCParens).expression.toString(),
            switchEntries,
            defaultEntry
        )
    }

    private fun generateForLoop(node: JCTree.JCForLoop): Conditional {
        var header = ""
        val callExpressions: MutableList<MethodCallExpr> = mutableListOf()
        var i: MutableIterator<JCTree.JCStatement> = node.init.iterator()
        while (i.hasNext()) {
            val e = i.next()
            header += e.toString()
            callExpressions += findCalls(e)
            if (i.hasNext()) {
                header += ", "
            }
        }

        header += "; "
        if (node.cond !== null) {
            header += node.cond.toString()
            callExpressions += findCalls(node.cond, header)
        }
        header += "; "

        i = node.update.iterator()
        while (i.hasNext()) {
            val e = i.next()
            header += if (e.toString().get(e.toString().length - 1) == ';') e.toString().dropLast(1) else e.toString()
            callExpressions += findCalls(e, header)
            if (i.hasNext()) {
                header += ", "
            }

        }
        return Conditional(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            header,
            if (node.init.isNotEmpty()) pos.getBeginLine(node.init.first().tree) else 0,
            if(node.condition != null) pos.getEndLine(node.condition) else 0,
            generateStatementAsBlock(node.body),
            ConditionalType.FOR,
            callExpressions
        )
    }

    private fun generateStatementAsBlock(stmt: JCTree.JCStatement): Block {
        val parsed = generateAstItem(stmt)
        if (parsed is Block) {
            return parsed
        }
        return Block(
            parsed.begin,
            parsed.end,
            listOf(parsed)
        )
    }

    private fun generateDoWhileLoop(node: JCTree.JCDoWhileLoop): AstItem {
        val body = node.body
        val trueCase = if (body is JCTree.JCBlock) {
            generateBlock(body)
        } else {
            Block(
                pos.getBeginLine(body),
                pos.getEndLine(body),
                listOf(generateAstItem(body))
            )
        }

        val code = (node.condition as JCTree.JCParens).expression.toString()
        return Conditional(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            code,
            pos.getBeginLine(node.condition),
            pos.getEndLine(node.condition),
            trueCase = trueCase,
            type = ConditionalType.DO_WHILE,
            methodCallExpressions = findCalls(node.condition, code)
        )
    }


    private fun generateWhileLoop(node: JCTree.JCWhileLoop): AstItem {
        val body = node.body
        val trueCase = if (body is JCTree.JCBlock) {
            generateBlock(body)
        } else {
            Block(
                pos.getBeginLine(body),
                pos.getEndLine(body),
                listOf(generateAstItem(body))
            )
        }
        val code = (node.condition as JCTree.JCParens).expr.toString()
        return Conditional(
            pos.getBeginLine(node),
            pos.getEndLine(node),
            code,
            pos.getBeginLine(node.condition),
            pos.getEndLine(node.condition),
            trueCase = trueCase,
            type = ConditionalType.WHILE,
            methodCallExpressions = findCalls(node.condition, code)
        )
    }

    private fun findCalls(expr: JCTree.JCExpression, surrounding: String): List<MethodCallExpr> {
        val methodCallCollector = MethodCallCollector(pos, surrounding , callFixup)
        expr.accept(methodCallCollector)
        return methodCallCollector.getMethodCalls()
    }

    private fun findCalls(expr: JCTree.JCExpressionStatement, surrounding: String): List<MethodCallExpr> {
        val methodCallCollector = MethodCallCollector(pos, surrounding , callFixup)
        expr.accept(methodCallCollector)
        return methodCallCollector.getMethodCalls()
    }

    private fun findCalls(expr: JCTree.JCStatement): List<MethodCallExpr> {
        val methodCallCollector = MethodCallCollector(pos, expr.toString(), callFixup)
        expr.accept(methodCallCollector)
        return methodCallCollector.getMethodCalls()
    }


    private fun AstItem.labelEndOfStatementList() {
        when(this) {
            is AstFile -> classes.forEach { it.labelEndOfStatementList() }
            is Block -> {
                statements.forEachIndexed { i, item ->
                    item.labelEndOfStatementList()
                    if(i == 0) return@forEachIndexed
                    val previous = statements[i-1]
                    if(previous !is Statement) return@forEachIndexed
                    when(item) {
                        is Conditional -> previous.endOfStatementList = true
                        is Switch -> previous.endOfStatementList = true
                    }
                }
            }
            is CatchClause -> body.labelEndOfStatementList()
            is Class -> methods.forEach { it.labelEndOfStatementList() }
            is Method -> {
                body.labelEndOfStatementList()
                val last = body.statements.lastOrNull()
                if(last != null && last is Statement) {
                    last.endOfStatementList = true
                }
            }
            is Conditional -> {
                if(type != ConditionalType.DO_WHILE) return
                val last = trueCase.statements.lastOrNull()
                if(last != null && last is Statement) {
                    last.endOfStatementList = true
                }
            }
            is Switch -> {
                entries.forEach { it.labelEndOfStatementList() }
                defaultEntry?.labelEndOfStatementList()
            }
            is SwitchEntry -> {
                block.labelEndOfStatementList()
            }
        }
    }
}
