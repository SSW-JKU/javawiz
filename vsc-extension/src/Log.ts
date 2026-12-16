import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * The extension's log, written to `~/.javawiz/vscode-extension_<yyyyMMdd>.log` next to the backend's logs,
 * so a bug report can attach it. All VS Code windows of a day share the file: every session starts with a
 * header line, and every line names its workspace:
 *
 *     ===== 2026-11-28T09:30:00.000Z session start: Visual Studio Code 1.99.0, JavaWiz 2.4.4, demo, pid 4242 =====
 *     2026-11-28T09:30:01.123Z [info] [demo] Backend started on port 43212
 *
 * Writing never throws: a log that cannot be written must not break the extension.
 */

let logFile: string | undefined
let workspaceName = ''
// Where this session's text starts in logFile; earlier text belongs to other windows or earlier sessions.
let sessionStart = 0

/** The folder JavaWiz keeps its logs in, shared with the backend and the IntelliJ plugin. */
export function logDirectory (): string {
  return path.join(os.homedir(), '.javawiz')
}

/**
 * Starts this window's session: picks the daily file in [logDir] for the date [now] and writes the header.
 * The file stays the same for the whole session, also past midnight.
 *
 *     startLogSession(logDirectory(), 'demo', 'Visual Studio Code 1.99.0, JavaWiz 2.4.4')
 */
export function startLogSession (logDir: string, workspace: string, description: string, now: Date = new Date()): void {
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  logFile = path.join(logDir, `vscode-extension_${day}.log`)
  workspaceName = workspace
  try {
    fs.mkdirSync(logDir, { recursive: true })
    sessionStart = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0
  } catch (e) {
    console.error(`JavaWiz cannot write its log to ${logDir}: ${e}`)
    logFile = undefined
    return
  }
  appendLine(`===== ${new Date().toISOString()} session start: ${description}, ${workspace}, pid ${process.pid} =====`)
}

/** Writes [message] to the log and to the console. */
export function log (message: string): void {
  console.log(message)
  appendLine(formatLine('info', message))
}

/** Writes [message] as an error to the log and to the console. */
export function logError (message: string): void {
  console.error(message)
  appendLine(formatLine('error', message))
}

/**
 * Returns this session's part of the log file. Text longer than [headChars] + [tailChars] keeps its
 * start (with the session header) and its end, joined by a line that says how much was left out, so the
 * bug report stays below Discord's upload limit. Returns an empty text when nothing could be written.
 */
export function readSessionLog (headChars = 256 * 1024, tailChars = 1536 * 1024): string {
  if (!logFile) {
    return ''
  }
  let text: string
  try {
    text = fs.readFileSync(logFile).subarray(sessionStart).toString('utf8')
  } catch {
    return ''
  }
  if (text.length <= headChars + tailChars) {
    return text
  }
  const leftOut = text.length - headChars - tailChars
  return `${text.slice(0, headChars)}\n[... ${leftOut} characters left out ...]\n${text.slice(text.length - tailChars)}`
}

function formatLine (level: 'info' | 'error', message: string): string {
  return `${new Date().toISOString()} [${level}] [${workspaceName}] ${message.replace(/\n/g, '\\n')}`
}

/**
 * Appends one line in a single synchronous write. Lines are short and rare, so this is simpler than
 * keeping asynchronous writes in order, and lines of several windows do not mix within a line.
 */
function appendLine (line: string): void {
  if (!logFile) {
    return
  }
  try {
    fs.appendFileSync(logFile, `${line}\n`)
  } catch (e) {
    console.error(`JavaWiz cannot write to ${logFile}: ${e}`)
  }
}
