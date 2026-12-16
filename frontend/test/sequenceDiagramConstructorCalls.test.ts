import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// Calls made while a constructor runs, in the Sequence Diagram View: they start from a box on the new object's lifeline.
const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/sequenceDiagramConstructorCalls.testSupport.ts')

test('super() in a constructor is a call of the object to itself, named after the superclass', () => {
  support.assertSuperCallIsASelfCall(assert, false)
})

test('the implicit constructor of a subclass of a program class calls Base () the same way', () => {
  support.assertSuperCallIsASelfCall(assert, true)
})

test('calls in a constructor start from the box of the constructor, which ends when it returns', () => {
  support.assertCallsInAConstructorStartFromItsBox(assert, false)
})

test('the box of a constructor whose first call goes to another class also ends only when the constructor returns', () => {
  support.assertCallsInAConstructorStartFromItsBox(assert, true)
})

test('a constructor run by a constructor starts from the outer box, and a constructor without calls gets no box', () => {
  support.assertNestedConstructorStartsFromTheOuterBox(assert)
})
