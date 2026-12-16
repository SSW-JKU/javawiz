import assert from 'node:assert/strict'
import test from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// JW-856: an Array View index row whose array is not at the current step is shown gray in the settings table.

/** An array box as `createArrayBoxesAndVariablePointers` builds it, reduced to the variables that point to it. */
const arrayBox = (...variableNames: string[]) => ({ parentDataStructureGraphNodes: variableNames.map(label => ({ label })) })

test('an index row is without array only when it names an array that is not at the current step', async () => {
  const vite = await createTestServer()
  try {
    const { isIndexLabelSettingWithoutArray, parseIndexLabelSetting } =
      await vite.ssrLoadModule('/src/components/DataStructureVisualizations/TheArrayVisualization/index-processing.ts')
    const withoutArray = (expression: string, arrayBoxes: unknown[]) =>
      isIndexLabelSettingWithoutArray(parseIndexLabelSetting({ expression, isDetected: false }), arrayBoxes)
    const step = [arrayBox('numbers'), arrayBox('grid')]

    assert.equal(withoutArray('arr[i]', step), true, 'names an array that does not exist')
    assert.equal(withoutArray('numbers[i]', step), false, 'its array exists')
    assert.equal(withoutArray('grid[*][j]', step), false, 'two-dimensional, its array exists')
    assert.equal(withoutArray('[i]', step), false, 'wildcard rows apply to every array')
    assert.equal(withoutArray('arr[', step), false, 'invalid rows are already marked red')
    assert.equal(withoutArray('numbers[i]', []), true, 'no arrays yet at this step')
  } finally {
    await vite.close()
  }
})
