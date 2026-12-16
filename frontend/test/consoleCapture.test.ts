import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// Bug reports attach the frontend's console messages since the page was loaded (JW-841).
const vite = await createTestServer()
after(async () => await vite.close())

const { createConsoleCapture } = await vite.ssrLoadModule('/src/helpers/consoleCapture.ts')

/** A console replacement that records what reaches the original methods. */
function fakeConsole () {
  const calls: Array<[string, unknown[]]> = []
  const record = (level: string) => (...args: unknown[]) => { calls.push([level, args]) }
  return {
    calls,
    target: { log: record('log'), info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug') }
  }
}

test('records messages with time, level, and formatted values', () => {
  const { target } = fakeConsole()
  const capture = createConsoleCapture(target, new EventTarget())

  target.log('connected', { port: 51234 })
  target.error(new Error('boom'))

  const lines = capture.text().split('\n')
  assert.match(lines[0], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \[log\] connected \{"port":51234\}$/)
  assert.match(capture.text(), /\[error\] Error: boom\n {4}at /)
})

test('still passes every message to the original console', () => {
  const { calls, target } = fakeConsole()
  createConsoleCapture(target, new EventTarget())

  target.warn('careful', 1)

  assert.deepEqual(calls, [['warn', ['careful', 1]]])
})

test('records uncaught errors and rejected promises', () => {
  const { target } = fakeConsole()
  const events = new EventTarget()
  const capture = createConsoleCapture(target, events)

  const error = new Event('error') as Event & { message: string }
  error.message = 'Uncaught TypeError: x is undefined'
  events.dispatchEvent(error)
  const rejection = new Event('unhandledrejection') as Event & { reason: unknown }
  rejection.reason = 'lost connection'
  events.dispatchEvent(rejection)

  assert.match(capture.text(), /\[uncaught\] Uncaught TypeError: x is undefined/)
  assert.match(capture.text(), /\[unhandledrejection\] lost connection/)
})

test('drops the oldest messages above the size limit', () => {
  const { target } = fakeConsole()
  const capture = createConsoleCapture(target, new EventTarget(), 200)

  for (let i = 0; i < 20; i++) {
    target.log(`message ${i}`)
  }

  assert.ok(capture.text().length <= 200, `${capture.text().length} characters`)
  assert.match(capture.text(), /message 19$/)
  assert.doesNotMatch(capture.text(), /message 0\n/)
})

test('formats a cyclic object without throwing', () => {
  const { target } = fakeConsole()
  const capture = createConsoleCapture(target, new EventTarget())
  const cyclic: Record<string, unknown> = { name: 'node' }
  cyclic.self = cyclic

  target.log(cyclic)

  assert.match(capture.text(), /\[log\] \[object Object\]$/)
})
