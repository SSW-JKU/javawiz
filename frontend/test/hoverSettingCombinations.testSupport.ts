import type { strict as StrictAssert } from 'node:assert'
import type { HighlightInfo, HighlightReason, HoverInfo } from '@/hover/types'
import {
  createHoverArrayCell,
  createHoverClass,
  createHoverField,
  createHoverHeapObject,
  createHoverLocal,
  createHoverMethodCall,
  createHoverStatic,
  createHoverThisVar
} from '@/hover/hoverinfo-builder'
import { highlightsByConvention } from '@/hover/conventionHighlightRule'
import type { HoverSettings, ReferenceHighlightSource, ReferencedObjectExtent, ReferencedObjectScope } from '@/store/SettingsStore'
import { createProcessedState } from './memoryViewHoverTargets.testSupport'

// Checks every combination of the three hover settings against every kind of hovered element:
// 16 choices of "Which things should highlight referenced objects?" × Directly Pointed / Transitive × Header / Full Object.
//
// The expected highlights are assembled from facts about the fixture that are written down by hand below (what each
// element highlights itself, what it points to, what each object contains and reaches), following the convention:
// 1. a hovered element always highlights its own parts and referrers;
// 2. if its kind is checked, the objects it (or its parts) point to are highlighted with reason `target`;
// 3. with Full Object, those objects also highlight their contents, with the same reason;
// 4. with Transitive, every object reachable from those targets is highlighted with reason `reachable` (again with its
//    contents under Full Object), together with the reference rows on the way.
//
// Fixture (`createProcessedState`): node 10 (`value`, `next` → 11), node 11 (`value`, `next` null), array 20 → [10, 11],
// String 22 (`value` → byte array 23), byte array 23 (one primitive). Statics `A.count`, `A.head` → 10. Frame 0 `main`:
// `nodes` → 20, `text` → 22, `i`. Frame 1 `Node.visit` (entered in state 3): `this` → 10, `depth`, `n` → 11.

const ALL_SOURCES: readonly ReferenceHighlightSource[] = ['variables', 'objects', 'methods', 'classes']
const SCOPES: readonly ReferencedObjectScope[] = ['direct', 'transitive']
const EXTENTS: readonly ReferencedObjectExtent[] = ['header', 'fullObject']

/** The contents of each object, as `heapContents` names them. A String's content never counts as a reference. */
const CONTENTS: ReadonlyMap<number, readonly HoverInfo[]> = new Map([
  [10, [createHoverField(10, 'value', -1), createHoverField(10, 'next', 11)]],
  [11, [createHoverField(11, 'value', -1), createHoverField(11, 'next', -1)]],
  [20, [createHoverArrayCell(20, 0, 10), createHoverArrayCell(20, 1, 11)]],
  [22, [createHoverField(22, 'value', -1)]],
  [23, [createHoverArrayCell(23, 0, -1)]]
])

/** The rows of each object that point to another object: the way a Transitive highlight follows. */
const REFERENCE_ROWS: ReadonlyMap<number, readonly HoverInfo[]> = new Map([
  [10, [createHoverField(10, 'next', 11)]],
  [11, []],
  [20, [createHoverArrayCell(20, 0, 10), createHoverArrayCell(20, 1, 11)]],
  [22, [createHoverField(22, 'value', 23)]],
  [23, []]
])

/** The objects reachable from each object, itself included. */
const REACHABLE: ReadonlyMap<number, readonly number[]> = new Map([
  [10, [10, 11]],
  [11, [11]],
  [20, [20, 10, 11]],
  [22, [22, 23]],
  [23, [23]]
])

interface HoveredCase {
  readonly description: string
  readonly hovered: HoverInfo
  /** The choice of the setting that decides for this element, or undefined when none does. */
  readonly source: ReferenceHighlightSource | undefined
  /** What the element highlights whatever the settings. */
  readonly own: readonly HighlightInfo[]
  /** The objects the element points to, itself or through its parts. */
  readonly targets: readonly number[]
}

function highlight (element: HoverInfo, reason: HighlightReason): HighlightInfo {
  return { element, reason }
}

const visitCall = createHoverMethodCall('Node', 'visit', 1, 3)

const HOVERED: readonly HoveredCase[] = [
  { description: 'reference local n', hovered: createHoverLocal('Node', 'visit', 'n', 11, 1), source: 'variables', own: [], targets: [11] },
  { description: 'reference local nodes', hovered: createHoverLocal('Example', 'main', 'nodes', 20, 0), source: 'variables', own: [], targets: [20] },
  { description: 'String local text', hovered: createHoverLocal('Example', 'main', 'text', 22, 0), source: 'variables', own: [], targets: [22] },
  { description: 'primitive local i', hovered: createHoverLocal('Example', 'main', 'i', -1, 0), source: 'variables', own: [], targets: [] },
  { description: 'this of visit', hovered: createHoverThisVar(1, 'this', 10), source: 'variables', own: [], targets: [10] },
  { description: 'static A.head', hovered: createHoverStatic('A', 'head', 10), source: 'variables', own: [], targets: [10] },
  { description: 'field 10.next', hovered: createHoverField(10, 'next', 11), source: 'variables', own: [], targets: [11] },
  { description: 'array cell 20[0]', hovered: createHoverArrayCell(20, 0, 10), source: 'variables', own: [], targets: [10] },
  {
    description: 'object 10',
    hovered: createHoverHeapObject(10),
    source: 'objects',
    own: [
      highlight(createHoverField(10, 'value', -1), 'member'),
      highlight(createHoverField(10, 'next', 11), 'member'),
      highlight(createHoverStatic('A', 'head', 10), 'referrer'),
      highlight(createHoverThisVar(1, 'this', 10), 'referrer'),
      highlight(createHoverArrayCell(20, 0, 10), 'referrer')
    ],
    targets: [11]
  },
  {
    description: 'array 20',
    hovered: createHoverHeapObject(20),
    source: 'objects',
    own: [
      highlight(createHoverArrayCell(20, 0, 10), 'member'),
      highlight(createHoverArrayCell(20, 1, 11), 'member'),
      highlight(createHoverLocal('Example', 'main', 'nodes', 20, 0), 'referrer')
    ],
    targets: [10, 11]
  },
  {
    description: 'String 22 (its content is no reference, so Objects adds nothing)',
    hovered: createHoverHeapObject(22),
    source: 'objects',
    own: [
      highlight(createHoverField(22, 'value', -1), 'member'),
      highlight(createHoverLocal('Example', 'main', 'text', 22, 0), 'referrer')
    ],
    targets: []
  },
  {
    description: 'method call visit',
    hovered: visitCall,
    source: 'methods',
    own: [
      highlight(createHoverThisVar(1, 'this', 10), 'member'),
      highlight(createHoverLocal('Node', 'visit', 'depth', -1, 1), 'member'),
      highlight(createHoverLocal('Node', 'visit', 'n', 11, 1), 'member')
    ],
    targets: [10, 11]
  },
  {
    description: 'class A',
    hovered: createHoverClass('A'),
    source: 'classes',
    own: [
      highlight(createHoverStatic('A', 'count', -1), 'member'),
      highlight(createHoverStatic('A', 'head', 10), 'member')
    ],
    targets: [10]
  },
  {
    description: 'Tabular View row (no choice applies)',
    hovered: { kind: 'Line', lineNr: 5, localUri: 'file:///HoverExample.java', stateIndex: 3 },
    source: undefined,
    own: [],
    targets: []
  }
]

/** Every subset of the four choices, from none to all. */
function allSourceChoices (): ReferenceHighlightSource[][] {
  return Array.from({ length: 1 << ALL_SOURCES.length }, (_, bits) => ALL_SOURCES.filter((_, index) => (bits & (1 << index)) !== 0))
}

/** An object's highlights for `reason`: its header, and under Full Object its contents. */
function objectHighlights (objId: number, reason: HighlightReason, extent: ReferencedObjectExtent): HighlightInfo[] {
  const contents = extent === 'fullObject' ? CONTENTS.get(objId)! : []
  return [createHoverHeapObject(objId), ...contents].map(element => highlight(element, reason))
}

/** The highlights the convention promises for one hovered element under the given settings. */
function expectedHighlights (hoveredCase: HoveredCase, settings: HoverSettings): HighlightInfo[] {
  const expected = [...hoveredCase.own]
  const checked = hoveredCase.source !== undefined && settings.referenceHighlightSources.includes(hoveredCase.source)
  if (!checked)
    return expected
  for (const target of hoveredCase.targets)
    expected.push(...objectHighlights(target, 'target', settings.referencedObjectExtent))
  if (settings.referencedObjectScope === 'transitive') {
    const reached = new Set(hoveredCase.targets.flatMap(target => REACHABLE.get(target)!))
    for (const objId of reached) {
      if (!hoveredCase.targets.includes(objId))
        expected.push(...objectHighlights(objId, 'reachable', settings.referencedObjectExtent))
      expected.push(...REFERENCE_ROWS.get(objId)!.map(row => highlight(row, 'reachable')))
    }
  }
  return expected
}

/** A highlight as text with sorted keys, so equal highlights compare equal whatever order their keys were written in. */
function canonical (highlight: HighlightInfo): string {
  return `${highlight.reason}:${JSON.stringify(highlight.element, Object.keys(highlight.element).sort())}`
}

function sortedSet (highlights: readonly HighlightInfo[]): string[] {
  return [...new Set(highlights.map(canonical))].sort()
}

/**
 * Checks `highlightsByConvention` for every combination of the hover settings and every hovered element of the fixture,
 * and for the Sequence Diagram View pair of a method call and its receiver, which must highlight the union of both.
 * Returns the number of combinations checked.
 */
export function runHoverSettingCombinationAssertions (assert: typeof StrictAssert): number {
  const state = createProcessedState()
  const failures: string[] = []
  let checks = 0
  const check = (description: string, hovered: HoverInfo[], settings: HoverSettings, expected: HighlightInfo[]) => {
    checks++
    const actual = sortedSet(highlightsByConvention(hovered, state, settings))
    const wanted = sortedSet(expected)
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      const missing = wanted.filter(entry => !actual.includes(entry))
      const extra = actual.filter(entry => !wanted.includes(entry))
      failures.push(`${description}\n  missing ${missing.join(', ') || '-'}\n  extra   ${extra.join(', ') || '-'}`)
    }
  }
  const object10 = HOVERED.find(hoveredCase => hoveredCase.description === 'object 10')!
  const callCase = HOVERED.find(hoveredCase => hoveredCase.hovered === visitCall)!
  for (const sources of allSourceChoices()) {
    for (const scope of SCOPES) {
      for (const extent of EXTENTS) {
        const settings: HoverSettings = { referenceHighlightSources: sources, referencedObjectScope: scope, referencedObjectExtent: extent }
        const label = `[${sources.join(', ')}] ${scope} ${extent}`
        for (const hoveredCase of HOVERED)
          check(`${label}: ${hoveredCase.description}`, [hoveredCase.hovered], settings, expectedHighlights(hoveredCase, settings))
        check(`${label}: Sequence Diagram View call on object 10`, [visitCall, object10.hovered], settings,
          [...expectedHighlights(callCase, settings), ...expectedHighlights(object10, settings)])
      }
    }
  }
  assert.deepEqual(failures, [], `${failures.length} of ${checks} combinations differ:\n${failures.join('\n')}`)
  assert.equal(checks, 16 * 2 * 2 * (HOVERED.length + 1), 'every combination was checked')
  return checks
}
