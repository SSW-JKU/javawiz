import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// The report popup's pure helpers decide which source files are attached and build the Discord request (JW-841).
const vite = await createTestServer()
after(async () => await vite.close())

const {
  buildDiscordFormData,
  chooseReportSources,
  MAX_DISCORD_UPLOAD_BYTES,
  sourceAttachments,
  totalSize
} = await vite.ssrLoadModule('/src/helpers/bugReportAttachments.ts')

const compiled = [{ localUri: 'Main.java', content: 'class Main { /* compiled */ }' }]
const edited = [{ localUri: 'Main.java', content: 'class Main { /* edited later */ }' }]

test('uses the compiled sources while a debug session runs', () => {
  assert.deepEqual(
    chooseReportSources({ running: true, compiledSources: compiled, editorSources: edited }),
    { origin: 'debug session', files: compiled }
  )
})

test('uses the editor sources when no debug session runs', () => {
  assert.deepEqual(
    chooseReportSources({ running: false, compiledSources: compiled, editorSources: edited }),
    { origin: 'editor', files: edited }
  )
})

test('uses the editor sources when a running session has no compiled sources', () => {
  assert.deepEqual(
    chooseReportSources({ running: true, compiledSources: [], editorSources: edited }),
    { origin: 'editor', files: edited }
  )
})

test('attaches each source file separately up to the limit', async () => {
  const files = [
    { localUri: 'src/Main.java', content: 'class Main {}' },
    { localUri: 'src/Node.java', content: 'class Node {}' }
  ]

  const attachments = sourceAttachments(files, 2)

  assert.deepEqual(attachments.map((a: { fileName: string }) => a.fileName), ['Main.java', 'Node.java'])
  assert.equal(await attachments[1].blob.text(), 'class Node {}')
})

test('combines the sources into one file above the limit', async () => {
  const files = [
    { localUri: 'A.java', content: 'class A {}' },
    { localUri: 'B.java', content: 'class B {}' },
    { localUri: 'C.java', content: 'class C {}' }
  ]

  const attachments = sourceAttachments(files, 2)

  assert.equal(attachments.length, 1)
  assert.equal(attachments[0].fileName, 'source-code.txt')
  assert.equal(
    await attachments[0].blob.text(),
    '===== A.java =====\nclass A {}\n\n===== B.java =====\nclass B {}\n\n===== C.java =====\nclass C {}\n'
  )
})

test('keeps file names unique when two folders contain the same name', () => {
  const files = [
    { localUri: 'a/Main.java', content: '' },
    { localUri: 'b/Main.java', content: '' }
  ]

  assert.deepEqual(sourceAttachments(files, 5).map((a: { fileName: string }) => a.fileName), ['a_Main.java', 'b_Main.java'])
})

test('adds up the attachment sizes against the Discord limit', () => {
  const attachments = [
    { fileName: 'a.txt', blob: new Blob(['12345']) },
    { fileName: 'b.txt', blob: new Blob(['123']) }
  ]

  assert.equal(totalSize(attachments), 8)
  assert.equal(MAX_DISCORD_UPLOAD_BYTES, 10 * 1024 * 1024)
})

test('builds the multipart body Discord expects', async () => {
  const attachments = [
    { fileName: 'Main.java', blob: new Blob(['class Main {}']) },
    { fileName: 'screenshot.png', blob: new Blob(['png'], { type: 'image/png' }) }
  ]

  const form = buildDiscordFormData({ content: 'New Bug report' }, attachments)

  const payload = JSON.parse(form.get('payload_json') as string)
  assert.equal(payload.content, 'New Bug report')
  assert.deepEqual(payload.attachments, [{ id: 0, filename: 'Main.java' }, { id: 1, filename: 'screenshot.png' }])
  const first = form.get('files[0]') as File
  assert.equal(first.name, 'Main.java')
  assert.equal(await first.text(), 'class Main {}')
  assert.equal((form.get('files[1]') as File).name, 'screenshot.png')
  assert.equal(form.get('files[2]'), null)
})
