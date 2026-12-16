import { REGEX } from './constants'
import { ArrayBox, ParsedIndexLabelSetting, IndexLabelSetting } from './types'

// checks if the string of a settings index has the correct format
export function checkIndexString (index: string) {
  const match = index.match(REGEX.index)
  if (!match) {
    return undefined
  }
  if ((!match[2] || match[2] === REGEX.arrayWildcard) && !match[3]) {
    return undefined
  }
  return match
}

// parses the expression of an index label setting into the array name and the index variable names
export function parseIndexLabelSetting (indexLabelSetting: IndexLabelSetting): ParsedIndexLabelSetting {
  const match = checkIndexString(indexLabelSetting.expression)
  if (match) {
    const arrayName = match[1] ?? REGEX.arrayWildcard
    const variableNames: string[] = []
    if (match[2]) {
      variableNames.push(match[2])
    }
    if (match[3]) {
      if (variableNames.length === 0) {
        variableNames.push(REGEX.arrayWildcard)
      }
      variableNames.push(match[3])
    }
    return { ...indexLabelSetting, arrayName, variableNames, isValid: true }
  }
  return { ...indexLabelSetting, isValid: false }
}

/**
 * Whether an index row names an array that is not at the current step, for example `arr[i]` while the program's
 * array is called `numbers`. Such a row draws nothing, so the settings table shows it gray. An array counts as
 * present when a variable of that name points to it, the same test `createIndexLabels` uses to place labels.
 * Wildcard rows (`[i]`, every array), invalid rows (already marked red), and detected rows return `false`.
 *
 *   isIndexLabelSettingWithoutArray(parse('arr[i]'), boxesOfNumbers)       // true
 *   isIndexLabelSettingWithoutArray(parse('numbers[i]'), boxesOfNumbers)   // false
 */
export function isIndexLabelSettingWithoutArray (
  setting: ParsedIndexLabelSetting,
  arrayBoxes: readonly Pick<ArrayBox, 'parentDataStructureGraphNodes'>[]
): boolean {
  if (!setting.isValid || setting.isDetected || setting.arrayName === REGEX.arrayWildcard) {
    return false
  }
  return !arrayBoxes.some(arrayBox => arrayBox.parentDataStructureGraphNodes?.some(parent => parent.label === setting.arrayName))
}

// builds the index label expression shown for an array access, e.g. `arr[i]`
export function formatIndexLabelExpression (arrayName: string, variableName: string, index: number) {
  if (index === 0) {
    return `${arrayName}[${variableName}]`
  } else {
    return `${arrayName}[*][${variableName}]`
  }
}

// checks if the settings index covers the test index
export function checkIndexCoverage (
  settingsIndex: { arrayName: string, variableNames: string[] },
  testIndex: { arrayName: string, variableNames: string[] }
) {
  if (!(settingsIndex.arrayName === testIndex.arrayName || settingsIndex.arrayName === REGEX.arrayWildcard || testIndex.arrayName === REGEX.arrayWildcard)) {
    // return false if array names are not equal, when none of them is REGEX.arrayWildcard
    return false
  }
  if ((settingsIndex.variableNames[0] === REGEX.arrayWildcard || testIndex.variableNames[0] === REGEX.arrayWildcard) &&
    settingsIndex.variableNames.length !== testIndex.variableNames.length) {
    // return false in cases of testing coverage with arr[*][j] and arr[i]
    return false
  }
  for (let i = 0; i < settingsIndex.variableNames.length && i < testIndex.variableNames.length; i++) {
    if (!(settingsIndex.variableNames[i] === testIndex.variableNames[i] || settingsIndex.variableNames[i] === '*' || testIndex.variableNames[i] === '*')) {
      return false
    }
  }
  return true
}
