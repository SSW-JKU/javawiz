/**
 * Keeps the frontend's console messages since the page was loaded, so a bug report can attach them.
 * Inside the VS Code and IntelliJ windows, users cannot open the developer tools easily, so errors there
 * are otherwise invisible to us.
 */

type Level = 'log' | 'info' | 'warn' | 'error' | 'debug'
const LEVELS: Level[] = ['log', 'info', 'warn', 'error', 'debug']

/** Keeps about the newest 1 MB of text, so a long session does not grow memory without bound. */
const DEFAULT_MAX_CHARS = 1024 * 1024

export interface ConsoleCapture {
  /** The recorded messages, one per line: `<ISO time> [<level>] <text>`. */
  text (): string
}

/**
 * Wraps the methods of [target] so that every message is recorded and still reaches the original method,
 * and records uncaught errors and rejected promises reported by [events]. The oldest messages are dropped
 * when the text grows beyond [maxChars].
 *
 *     const capture = createConsoleCapture(console, window)
 *     console.warn('careful', { port: 51234 })
 *     capture.text()   // "2026-11-28T09:30:00.000Z [warn] careful {"port":51234}"
 */
export function createConsoleCapture (target: Pick<Console, Level>, events: EventTarget, maxChars = DEFAULT_MAX_CHARS): ConsoleCapture {
  const entries: string[] = []
  let length = 0

  function record (level: string, values: unknown[]) {
    const entry = `${new Date().toISOString()} [${level}] ${values.map(format).join(' ')}`
    entries.push(entry)
    length += entry.length + 1
    while (length - 1 > maxChars && entries.length > 0) {
      length -= entries.shift()!.length + 1
    }
  }

  for (const level of LEVELS) {
    const original = target[level].bind(target)
    target[level] = (...values: unknown[]) => {
      original(...values)
      record(level, values)
    }
  }
  events.addEventListener('error', event => {
    const error = event as ErrorEvent
    record('uncaught', [error.error ?? error.message])
  })
  events.addEventListener('unhandledrejection', event => {
    record('unhandledrejection', [(event as PromiseRejectionEvent).reason])
  })

  return { text: () => entries.join('\n') }
}

/** Formats one console argument: errors with their stack, objects as JSON, everything else as text. */
function format (value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`
  }
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value)
    } catch {
      // For example a cyclic object, which JSON cannot represent.
      return String(value)
    }
  }
  return String(value)
}

let installed: ConsoleCapture | undefined

/** Starts recording the browser console of this page; call it once, as early as possible. */
export function installConsoleCapture (): void {
  installed ??= createConsoleCapture(console, window)
}

/** Returns the recorded console text, or an empty text before {@link installConsoleCapture} was called. */
export function getConsoleText (): string {
  return installed?.text() ?? ''
}
