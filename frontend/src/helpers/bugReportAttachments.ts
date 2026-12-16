import type { DebuggerProtocol } from '@/dto/DebuggerProtocol'

/** One file sent next to the Discord message of a bug report. */
export interface ReportAttachment {
  readonly fileName: string
  readonly blob: Blob
}

/** Discord's upload limit per message on a server without boosts; all attachments together must stay below it. */
export const MAX_DISCORD_UPLOAD_BYTES = 10 * 1024 * 1024

/** Discord accepts at most this many files per message. */
export const MAX_DISCORD_ATTACHMENTS = 10

/**
 * Picks the source code a bug report sends. While a debug session runs, that is the code of the last
 * successful compilation, which the shown trace belongs to, even if the editor was changed since.
 * Otherwise it is the current editor code (web) or the files the IDE integration reported.
 */
export function chooseReportSources ({ running, compiledSources, editorSources }: {
  running: boolean,
  compiledSources: readonly DebuggerProtocol.ClassContent[],
  editorSources: readonly DebuggerProtocol.ClassContent[]
}): { origin: 'debug session' | 'editor', files: readonly DebuggerProtocol.ClassContent[] } {
  return running && compiledSources.length > 0
    ? { origin: 'debug session', files: compiledSources }
    : { origin: 'editor', files: editorSources }
}

/**
 * Turns source files into attachments: one file each, named after the last part of its path, or, above
 * [maxFiles], one `source-code.txt` with a header line per file. When two files share a name, their
 * whole paths are used instead, with `/` replaced by `_`:
 *
 *     sourceAttachments([{ localUri: 'a/Main.java', ... }, { localUri: 'b/Main.java', ... }], 5)
 *     // -> a_Main.java, b_Main.java
 */
export function sourceAttachments (files: readonly DebuggerProtocol.ClassContent[], maxFiles: number): ReportAttachment[] {
  if (files.length > maxFiles) {
    const combined = files.map(file => `===== ${file.localUri} =====\n${file.content}\n`).join('\n')
    return [{ fileName: 'source-code.txt', blob: new Blob([combined], { type: 'text/plain' }) }]
  }
  const baseName = (localUri: string) => localUri.split(/[\\/]/).pop() ?? localUri
  const names = files.map(file => baseName(file.localUri))
  return files.map((file, i) => ({
    fileName: names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : file.localUri.replace(/[\\/]/g, '_'),
    blob: new Blob([file.content], { type: 'text/plain' })
  }))
}

/** Returns the size of all attachments together, in bytes. */
export function totalSize (attachments: readonly ReportAttachment[]): number {
  return attachments.reduce((sum, attachment) => sum + attachment.blob.size, 0)
}

/**
 * Builds the multipart body of a Discord webhook request that sends [payload] (the message and its embeds)
 * together with [attachments]. Discord reads the message from `payload_json`, the files from `files[0]`,
 * `files[1]`, …, and matches them through `payload.attachments`. An embed can then show an attached
 * image with `attachment://<file name>`.
 */
export function buildDiscordFormData (payload: object, attachments: readonly ReportAttachment[]): FormData {
  const form = new FormData()
  form.append('payload_json', JSON.stringify({
    ...payload,
    attachments: attachments.map((attachment, id) => ({ id, filename: attachment.fileName }))
  }))
  attachments.forEach((attachment, i) => form.append(`files[${i}]`, attachment.blob, attachment.fileName))
  return form
}
