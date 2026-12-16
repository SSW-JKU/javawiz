import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { watch } from 'vue'
import { createTestServer } from './viteTestServer.ts'

const vite = await createTestServer()
after(async () => await vite.close())

const { HoverSynchronizer } = await vite.ssrLoadModule('/src/hover/HoverSynchronizer.ts')

test('HoverSynchronizer holds every hovered element and updates once per hover change', () => {
  const updates: unknown[] = []
  // `flush: 'sync'` reports each change immediately, so the test can count updates without waiting.
  const stop = watch(() => HoverSynchronizer.hovered(), hovered => updates.push(hovered), { flush: 'sync' })
  try {
    assert.deepEqual(HoverSynchronizer.hovered(), [], 'nothing is hovered at the start')

    const line = { kind: 'Line', lineNr: 6, localUri: 'file:///A.java' }
    const local = { kind: 'Local', class: 'A', method: 'main', name: 'n', reference: 10 }
    HoverSynchronizer.hover([line, local])
    assert.equal(updates.length, 1, 'the first hover updates the state immediately')
    assert.deepEqual(HoverSynchronizer.hovered(), [line, local], 'every hovered element is kept, in the order sent')

    HoverSynchronizer.hover([{ ...line }, { ...local }])
    assert.equal(updates.length, 1, 'an identical hover does not update the state again')

    HoverSynchronizer.hover([local])
    assert.equal(updates.length, 2, 'a different hover updates the state immediately')
    assert.deepEqual(HoverSynchronizer.hovered(), [local])

    HoverSynchronizer.clear()
    assert.equal(updates.length, 3, 'clearing the hover updates the state')
    assert.deepEqual(HoverSynchronizer.hovered(), [], 'clearing leaves no hovered element')
    HoverSynchronizer.clear()
    assert.equal(updates.length, 3, 'clearing twice updates the state once')

    HoverSynchronizer.hover([local])
    HoverSynchronizer.hover([])
    assert.equal(updates.length, 5, 'hovering nothing is the same as clearing')
    assert.deepEqual(HoverSynchronizer.hovered(), [])
  } finally {
    stop()
    HoverSynchronizer.clear()
  }
})
