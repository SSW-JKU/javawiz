import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// Constructor arrows of the Sequence Diagram View: their labels, their timing, and the lifelines they create.
const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/sequenceDiagramConstructors.testSupport.ts')

test('constructor arrows name the constructed class, also for a nested class', () => {
  support.assertConstructorArrowsNameTheConstructedClass(assert)
})

test('a constructor arrow comes right before the header of the new lifeline, and the next arrow after it', () => {
  support.assertConstructorArrowsPointAtTheNewHeader(assert)
})

test('the lifeline of an object that no variable refers to yet has no name', () => {
  support.assertUnnamedObjectsHaveAnEmptyLabel(assert)
})
