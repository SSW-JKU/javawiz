import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createPinia } from 'pinia'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createTestServer } from './viteTestServer.ts'

// JW-833: the Settings button in the top bar and the Settings overlay.
// The top bar reads the general store, which imports the Monaco editor through the debugger. Monaco only
// runs in a browser, so this test replaces it with an empty module, as aboutOverlayJava.test.ts does.
const vite = await createTestServer({
  ssr: { noExternal: ['monaco-editor'] },
  plugins: [{
    name: 'empty-monaco-editor',
    enforce: 'pre',
    resolveId: (id: string) => id === 'monaco-editor' || id.startsWith('monaco-editor/') ? '\0empty-monaco-editor' : undefined,
    load: (id: string) => id === '\0empty-monaco-editor' ? 'export default {}' : undefined
  }]
})
after(async () => await vite.close())

const { default: TheTitleArea } = await vite.ssrLoadModule('/src/components/TheToolbar/TheTitleArea.vue')
const { default: TheSettingsOverlay } = await vite.ssrLoadModule('/src/components/Overlays/TheSettingsOverlay.vue')
const { useGeneralStore } = await vite.ssrLoadModule('/src/store/GeneralStore.ts')

/** Renders `component` on the server, with the debugger shown as connected so the top bar buttons appear. */
async function render (component: Component): Promise<string> {
  const pinia = createPinia()
  const app = createSSRApp({ render: () => h(component) })
  app.use(pinia)
  // Only `connected` is read by the top bar; a stand-in avoids starting a real debugger connection.
  useGeneralStore(pinia).debugger = { connected: true } as unknown as never
  return await renderToString(app)
}

test('the Settings button sits between the bug report and help buttons', async () => {
  const html = await render(TheTitleArea)
  const report = html.indexOf('data-pet-target="button ReportIssue"')
  const settings = html.indexOf('data-pet-target="button Settings"')
  const help = html.indexOf('data-pet-target="button Help"')
  assert.ok(report >= 0 && settings > report && help > settings, `order report ${report}, settings ${settings}, help ${help}`)
})

test('the Settings button is labeled and shows the settings icon', async () => {
  const html = await render(TheTitleArea)
  const button = html.slice(html.indexOf('data-pet-target="button Settings"'), html.indexOf('data-pet-target="button Help"'))
  assert.match(button, /aria-label="Settings"/)
  assert.match(button, /<img[^>]*src="[^"]*settings\.png"/)
})

test('the Settings overlay has the title and the Hover Settings section', async () => {
  const html = await render(TheSettingsOverlay)
  assert.match(html, />Settings</)
  assert.match(html, />\s*Hover Settings\s*</)
  assert.match(html, /Choose what JavaWiz highlights when you point at something\. These settings apply to every view\./)
})

test('the Hover Settings ask whether to highlight the header or the full referenced object', async () => {
  const html = await render(TheSettingsOverlay)
  assert.match(html, /What should be highlighted\?/)
  // The attributes of an <input> can come in any order, so each radio button's tag is checked on its own.
  const radio = (value: string) => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>\\s*([^<]*)<`))
  assert.match(radio('header')?.[0] ?? '', /type="radio"/)
  assert.match(radio('header')?.[0] ?? '', /\bchecked\b/)
  assert.equal(radio('header')?.[1].trim(), 'Header')
  assert.doesNotMatch(radio('fullObject')?.[0] ?? 'checked', /\bchecked\b/)
  assert.equal(radio('fullObject')?.[1].trim(), 'Full Object')
})

test('the Hover Settings ask which referenced objects to highlight, before what to highlight of them', async () => {
  const html = await render(TheSettingsOverlay)
  const question = html.indexOf('Which referenced objects should be highlighted?')
  assert.ok(question >= 0, 'the question is shown')
  assert.ok(question < html.indexOf('What should be highlighted?'), 'it comes before the Full Object question')
  const radio = (value: string) => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>\\s*([^<]*)<`))
  assert.match(radio('direct')?.[0] ?? '', /\bchecked\b/)
  assert.equal(radio('direct')?.[1].trim(), 'Directly Pointed')
  assert.doesNotMatch(radio('transitive')?.[0] ?? 'checked', /\bchecked\b/)
  assert.equal(radio('transitive')?.[1].trim(), 'Transitive')
})


test('the Hover Settings first ask which things highlight referenced objects, with only Variables and Fields checked', async () => {
  const html = await render(TheSettingsOverlay)
  const question = html.indexOf('Which things should highlight referenced objects?')
  assert.ok(question >= 0, 'the question is shown')
  assert.ok(question < html.indexOf('Which referenced objects should be highlighted?'), 'it is the first hover question')
  const checkbox = (value: string) => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>\\s*([^<]*)<`))
  const labels = { variables: 'Variables and Fields', objects: 'Objects', methods: 'Methods', classes: 'Static Classes' }
  for (const [value, label] of Object.entries(labels)) {
    assert.match(checkbox(value)?.[0] ?? '', /type="checkbox"/, `${label} is a checkbox`)
    assert.equal(checkbox(value)?.[1].trim(), label)
    if (value === 'variables')
      assert.match(checkbox(value)?.[0] ?? '', /\bchecked\b/, `${label} is checked by default`)
    else
      assert.doesNotMatch(checkbox(value)?.[0] ?? 'checked', /\bchecked\b/, `${label} is not checked by default`)
  }
})
