export type FrontendToExtensionMessage = HighlightLine | HoverLine | GetFileContents | GetDiagnostics | ConsoleEnabled | ChangeConsoleHistory | Notification | CompileError

interface HighlightLine {
	readonly kind: 'highlightLine'
	readonly line: number
	readonly uri: string
}

interface HoverLine {
	readonly kind: 'hoverLine'
	readonly line: number
	readonly uri: string
}

interface GetFileContents {
	readonly kind: 'getFileContents'
}

/** Asks the IDE integration for its version and log of the current session, for bug reports. */
interface GetDiagnostics {
	readonly kind: 'getDiagnostics'
}

interface ConsoleEnabled {
	readonly kind: 'consoleEnabled'
	readonly consoleEnabled: boolean
}

interface ChangeConsoleHistory {
	readonly kind: 'changeConsoleHistory'
	readonly newConsoleHistory: ConsoleLine[]
}

interface Notification {
	readonly kind: 'notification'
	readonly type: 'error' | 'warning' | 'information'
	readonly message: string
}

interface CompileError {
	readonly kind: 'compileError'
	readonly message: string
}

export interface ConsoleLine {
	readonly output: string
	readonly input: string
	readonly error: string
}

export type ExtensionToFrontendMessage = ConsoleInput

interface ConsoleInput {
	readonly kind: 'consoleInput'
	readonly consoleInput: string
}





export type ExtensionResponseData = EmptyResponseData | GetFileContentsResponseData | GetDiagnosticsResponseData

export interface Response {
	readonly message: FrontendToExtensionMessage | ExtensionToFrontendMessage
	readonly result: 'SUCCESS' | 'ERROR' | 'FAIL'
	readonly data?: ExtensionResponseData // on SUCCESS
	readonly error?: string // on ERROR or FAIL
}

export type EmptyResponseData = Record<string, never>

export interface GetFileContentsResponseData {
	readonly fileContents: {
		localUri: string,
		content: string
	}[]
	/** Patterns for classes excluded from stepping and instrumentation. */
	readonly excludeFromSteppingPatterns: string[] | undefined
	/** Patterns for classes at which ordinary heap traversal stops. */
	readonly heapTraversalStopPatterns: string[] | undefined
	/** Patterns for Java data structures whose fields are collected despite being heap-traversal stops. */
	readonly dataStructurePatterns: string[] | undefined
	readonly openEditorLocalUri: string | undefined
}

export interface GetDiagnosticsResponseData {
	/** Which integration answered; the bug report names the log file after it. */
	readonly integration: 'vscode-extension' | 'intellij-plugin'
	/** The IDE's name, for example "Visual Studio Code" or "IntelliJ IDEA". */
	readonly ide: string
	readonly ideVersion: string
	/** The version of the JavaWiz extension or plugin. */
	readonly extensionVersion: string
	/** The extension's or plugin's log of the current IDE session, shortened like the backend logs. */
	readonly log: string
}
