package at.jku.ssw.wsdebug.communication

import at.jku.ssw.wsdebug.debugger.*
import com.fasterxml.jackson.annotation.JsonSubTypes
import com.fasterxml.jackson.annotation.JsonTypeInfo

data class FilepathAndContent(val localUri: String, val content: String)

// https://stackoverflow.com/questions/68938577/kotlin-sealed-class-subtyping-in-jackson
// EXISTING_PROPERTY: Jackson reads the `task` property to choose the request class and, when writing,
// takes `task` from the getter instead of adding it a second time as an extra type id.
// So each subtype name below must equal the TaskKind its class returns.
// Each `task` is a getter without a backing field, so Jackson never writes into a final field,
// which JDK 26 and newer warn about and a future JDK will block (JEP 500).
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.EXISTING_PROPERTY, property = "task")
@JsonSubTypes(
    JsonSubTypes.Type(value = Compile::class, name = "COMPILE"),
    JsonSubTypes.Type(value = StepInto::class, name = "STEP_INTO"),
    JsonSubTypes.Type(value = StepOver::class, name = "STEP_OVER"),
    JsonSubTypes.Type(value = StepOut::class, name = "STEP_OUT"),
    JsonSubTypes.Type(value = RunToLine::class, name = "RUN_TO_LINE"),
    JsonSubTypes.Type(value = RunToEnd::class, name = "RUN_TO_END"),
    JsonSubTypes.Type(value = Input::class, name = "INPUT"),
    JsonSubTypes.Type(value = Diagnostics::class, name = "DIAGNOSTICS"),
)
sealed class Request {
    abstract val task: TaskKind
}

data class Compile(
    val classContents: List<FilepathAndContent>,
    val vscExtensionActive: Boolean,
    /** Patterns for classes that are excluded from stepping and instrumentation. Defaults to [VirtualMachine.INTERNAL_CLASS_PATTERNS]. */
    val excludeFromSteppingPatterns: List<String>?,
    /** Patterns for classes at which ordinary heap traversal stops. Defaults to [VirtualMachine.INTERNAL_CLASS_PATTERNS]. */
    val heapTraversalStopPatterns: List<String>?,
    /** Patterns for Java data structures whose fields are collected despite being heap-traversal stops. Defaults to [VirtualMachine.DATA_STRUCTURE_CLASSES]. */
    val dataStructurePatterns: List<String>?,
    val openEditorLocalUri: String? = null
) : Request() {
    override val task: TaskKind
        get() = TaskKind.COMPILE

    override fun toString(): String {
        return "CompileRequest(classes=${classContents.map { cc -> cc.localUri }}, vscExtensionActive=$vscExtensionActive, " +
                "excludeFromSteppingPatterns=$excludeFromSteppingPatterns, heapTraversalStopPatterns=$heapTraversalStopPatterns, " +
                "dataStructurePatterns=$dataStructurePatterns, openEditorLocalUri=$openEditorLocalUri)"
    }
}

abstract class StepRequest : Request() {
    abstract fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask
}

class StepInto() : StepRequest() {
    override fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask {
        return StepIntoTask(debugger.getPreviousTraceState())
    }

    override val task: TaskKind
        get() = TaskKind.STEP_INTO
}

data class StepOut(val referenceStackDepth: Int) : StepRequest() {
    override val task: TaskKind
        get() = TaskKind.STEP_OUT

    override fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask {
        return StepOutTask(debugger.getPreviousTraceState(), referenceStackDepth)
    }
}

data class StepOver(val referenceStackDepth: Int) : StepRequest() {
    override val task: TaskKind
        get() = TaskKind.STEP_OVER

    override fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask {
        return StepOverTask(debugger.vm.getPreviousTraceState(), referenceStackDepth)
    }
}

data class RunToLine(val line: Int, val className: String) : StepRequest() {
    override val task: TaskKind
        get() = TaskKind.RUN_TO_LINE

    override fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask {
        return RunToLineTask(debugger.vm.getPreviousTraceState(), line, className)
    }
}

class RunToEnd() : StepRequest() {
    override val task: TaskKind
        get() = TaskKind.RUN_TO_END

    override fun toDebuggerStepTask(debugger: Debugger): DebuggerStepTask {
        return RunToEndTask(debugger.vm.getPreviousTraceState())
    }
}

data class Input(val text: String) : Request() {
    override val task: TaskKind
        get() = TaskKind.INPUT
}

/** Asks for the backend's logs of the current run, which the report popup attaches to bug reports. Works at any time. */
class Diagnostics : Request() {
    override val task: TaskKind
        get() = TaskKind.DIAGNOSTICS

    override fun toString() = "Diagnostics"
}
