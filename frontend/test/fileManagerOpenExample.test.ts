import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// The file manager keeps each file in a Monaco text model. Monaco only runs in a browser, so this test
// replaces it with a stub that stores the text of each model, just enough for FileManager.
const monacoStub = `
  const models = new Map()
  let nextId = 0
  export const editor = {
    createModel (text) {
      const uri = { id: nextId++ }
      const model = { uri, getValue: () => text, onDidChangeContent () {}, updateOptions () {}, dispose () { models.delete(uri) } }
      models.set(uri, model)
      return model
    },
    getModel: uri => models.get(uri) ?? null
  }
`

const vite = await createTestServer({
  // Let Vite resolve Monaco imports through the plugin below instead of loading the package in Node.
  ssr: { noExternal: ['monaco-editor'] },
  plugins: [{
    name: 'monaco-editor-stub',
    enforce: 'pre',
    resolveId: (id: string) => id === 'monaco-editor' || id.startsWith('monaco-editor/') ? '\0monaco-editor-stub' : undefined,
    load: (id: string) => id === '\0monaco-editor-stub' ? monacoStub : undefined
  }]
})
after(async () => await vite.close())

const { FileManager } = await vite.ssrLoadModule('/src/file-manager/FileManager.ts')

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

// Answers each requested address from the given table, and everything else with 404.
function serve (answers: Record<string, () => Response>) {
  globalThis.fetch = (async (input: string) => (answers[input] ?? (() => new Response('', { status: 404 })))()) as typeof fetch
}

test('an example address answered with the start page, as the development server does, is reported as not loaded', async () => {
  serve({
    'examples/HelloWorld/config.json': () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
  })
  const fileManager = new FileManager()
  assert.equal(await fileManager.openExample('HelloWorld'), false)
  assert.equal(fileManager.fileContents.size, 0)
})

test('an example whose request fails is reported as not loaded', async () => {
  globalThis.fetch = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
  const fileManager = new FileManager()
  assert.equal(await fileManager.openExample('HelloWorld'), false)
  assert.equal(fileManager.fileContents.size, 0)
})

test('a missing example is reported as not loaded', async () => {
  serve({})
  const fileManager = new FileManager()
  assert.equal(await fileManager.openExample('HelloWorld'), false)
  assert.equal(fileManager.fileContents.size, 0)
})

test('an example without source files is reported as not loaded and leaves the open files unchanged', async () => {
  serve({ 'examples/Empty/config.json': () => Response.json({ sources: [] }) })
  const fileManager = new FileManager()
  fileManager.addFile('Open.java', 'public class Open {}', 'java')
  assert.equal(await fileManager.openExample('Empty'), false)
  assert.deepEqual([...fileManager.fileContents], [['Open.java', 'public class Open {}']])
})

test('an existing example opens its source files', async () => {
  const source = 'public class Greeter {}'
  serve({
    'examples/Greeter/config.json': () => Response.json({ sources: ['Greeter.java'] }),
    'examples/Greeter/Greeter.java': () => new Response(source)
  })
  const fileManager = new FileManager()
  assert.equal(await fileManager.openExample('Greeter'), true)
  assert.deepEqual([...fileManager.fileContents], [['Greeter.java', source]])
  assert.equal(fileManager.openFile, 'Greeter.java')
})
