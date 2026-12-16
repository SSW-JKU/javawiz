import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { log, logError, readSessionLog, startLogSession } from './Log'

// The extension writes its log next to the backend logs, so bug reports can attach it (JW-841).
const SESSION_DATE = new Date(2026, 10, 28, 9, 30)

function temporaryLogDir (): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'javawiz-log-test-'))
}

test('writes a session header and lines with time, level, and workspace', (t) => {
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'error', () => {})
  const dir = temporaryLogDir()

  startLogSession(dir, 'demo-project', 'Visual Studio Code 1.99.0, JavaWiz 2.4.4', SESSION_DATE)
  log('backend started on port 51234')
  logError('backend failed')

  const lines = fs.readFileSync(path.join(dir, 'vscode-extension_20261128.log'), 'utf8').trimEnd().split('\n')
  assert.match(lines[0], /^===== .+ session start: Visual Studio Code 1\.99\.0, JavaWiz 2\.4\.4, demo-project, pid \d+ =====$/)
  assert.match(lines[1], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \[info\] \[demo-project\] backend started on port 51234$/)
  assert.match(lines[2], / \[error\] \[demo-project\] backend failed$/)
})

test('still writes every message to the console', (t) => {
  const logged = t.mock.method(console, 'log', () => {})
  const errors = t.mock.method(console, 'error', () => {})
  startLogSession(temporaryLogDir(), 'demo-project', 'VS Code', SESSION_DATE)

  log('hello')
  logError('oops')

  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [['hello']])
  assert.deepEqual(errors.mock.calls.map(call => call.arguments), [['oops']])
})

test('reads back only the current session from a shared daily file', (t) => {
  t.mock.method(console, 'log', () => {})
  const dir = temporaryLogDir()
  fs.writeFileSync(path.join(dir, 'vscode-extension_20261128.log'), 'line of an earlier window\n')

  startLogSession(dir, 'demo-project', 'VS Code', SESSION_DATE)
  log('current session')

  const text = readSessionLog()
  assert.doesNotMatch(text, /earlier window/)
  assert.match(text, /^===== .* session start: VS Code/)
  assert.match(text, /current session\n$/)
})

test('keeps the start and the end of a long session', (t) => {
  t.mock.method(console, 'log', () => {})
  startLogSession(temporaryLogDir(), 'demo-project', 'VS Code', SESSION_DATE)
  for (let i = 0; i < 50; i++) {
    log(`message ${i}`)
  }

  const text = readSessionLog(100, 100)

  assert.match(text, /session start/)
  assert.match(text, /\[\.\.\. \d+ characters left out \.\.\.\]/)
  assert.match(text, /message 49\n$/)
})

test('never throws when the log file cannot be written', (t) => {
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'error', () => {})
  const notADirectory = path.join(temporaryLogDir(), 'file')
  fs.writeFileSync(notADirectory, '')

  assert.doesNotThrow(() => {
    startLogSession(notADirectory, 'demo-project', 'VS Code', SESSION_DATE)
    log('still fine')
  })
  assert.equal(readSessionLog(), '')
})
