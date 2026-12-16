import type { strict as StrictAssert } from 'node:assert'
import type { Arrow, Box, LifeLine } from '@/components/TheSequenceDiagram/types'
import type { HoverInfo } from '@/hover/types'
import {
  createHoverClass,
  createHoverHeapObject,
  createHoverLocal,
  createHoverMethodCall
} from '@/hover/hoverinfo-builder'
import {
  getArrowHoverInfos,
  getBoxHoverInfos,
  isHighlightedArrow,
  isHighlightedBox,
  isHighlightedLifeLine,
  isHighlightedRefArrow,
  isHoveredArrow,
  isHoveredBox,
  isHoveredLifeLine
} from '@/components/TheSequenceDiagram/hover'

// A small diagram: `main` on the static lifeline `Example` calls `sum()` on node 10 (entered in state 3, depth 1).
// Inside that call, `sum()` calls `size()` on the same node (time 4). The `sum()` call returns at time 6.

function lifeLine (index: number, className: string, heapObjectId?: number): LifeLine {
  return {
    start: 1, label: className, heapObjectId, index, className, programEnd: false,
    currState: 'expanded', prevState: 'expanded', isDrawn: true, wasDrawn: true, changed: false
  }
}

const exampleLifeLine = lifeLine(0, 'Example')
const nodeLifeLine = lifeLine(1, 'Node', 10)

const sumCall = createHoverMethodCall('Node', 'sum', 1, 3)
const sizeCall = createHoverMethodCall('Node', 'size', 2, 4)
const node10 = createHoverHeapObject(10)

function arrow (kind: Arrow['kind'], time: number, methodCallId: number, from: LifeLine, to: LifeLine, fromBoxIndex: number, call: HoverInfo): Arrow {
  return {
    from, to, fromBoxIndex, toBoxIndex: fromBoxIndex + 1, label: kind === 'Return' ? 'return' : 'int sum ()', time, kind,
    methodCallId, fromDepth: 0, toDepth: 0, direction: 'Right', isHidden: false, changed: false, line: 6,
    call: call as any, receiver: node10
  } as Arrow
}

const callArrow = arrow('Call', 3, 1, exampleLifeLine, nodeLifeLine, 0, sumCall)
const innerArrow = arrow('Call', 4, 2, nodeLifeLine, nodeLifeLine, 1, sizeCall)
const returnArrow = arrow('Return', 6, 1, nodeLifeLine, exampleLifeLine, 1, sumCall)

const sumBox = {
  lifeLine: nodeLifeLine, index: 1, start: 3, end: 6, methodCallId: 1, callArrow, returnArrow, depth: 1,
  isDrawn: true, wasDrawn: true, currState: 'expanded', prevState: 'expanded', stepOver: false, changed: false,
  call: sumCall, receiver: node10
} as Box
/** A box drawn for an object found in a field: it stands for no method call. */
const fieldObjectBox = {
  lifeLine: nodeLifeLine, index: 2, start: 2, end: 2, methodCallId: 0, depth: 0,
  isDrawn: true, wasDrawn: true, currState: 'expanded', prevState: 'expanded', stepOver: false, changed: false
} as Box
const boxes = [sumBox, fieldObjectBox]

type Color = 'hovered' | 'highlighted' | 'none'

/** The color the drawing gives an element: hovered first, then highlighted, using the view's matchers. */
function colorOf (element: 'box' | 'callArrow' | 'innerArrow' | 'returnArrow' | 'nodeLifeLine' | 'exampleLifeLine',
  hovered: HoverInfo[], highlighted: HoverInfo[]): Color {
  switch (element) {
    case 'box':
      return isHoveredBox(hovered, sumBox) ? 'hovered' : isHighlightedBox(highlighted, sumBox) ? 'highlighted' : 'none'
    case 'callArrow':
    case 'innerArrow':
    case 'returnArrow': {
      const a = element === 'callArrow' ? callArrow : element === 'innerArrow' ? innerArrow : returnArrow
      if (isHoveredArrow(hovered, a))
        return 'hovered'
      return isHighlightedArrow(highlighted, a) || isHighlightedRefArrow(highlighted, a, boxes, 7) ? 'highlighted' : 'none'
    }
    case 'nodeLifeLine':
    case 'exampleLifeLine': {
      const l = element === 'nodeLifeLine' ? nodeLifeLine : exampleLifeLine
      return isHoveredLifeLine(hovered, l) ? 'hovered' : isHighlightedLifeLine(highlighted, l) ? 'highlighted' : 'none'
    }
  }
}

interface ColorCase {
  readonly description: string
  readonly hovered: HoverInfo[]
  /** Every highlight of the view, the hovered elements included, as `highlightedElements` gives them. */
  readonly highlighted: HoverInfo[]
  readonly expected: Record<Parameters<typeof colorOf>[0], Color>
}

const cases: ColorCase[] = [
  {
    description: 'the sum() call and its receiver hovered in the Sequence Diagram View (box, call arrow, or return arrow)',
    hovered: [sumCall, node10],
    highlighted: [sumCall, node10],
    expected: { box: 'hovered', callArrow: 'hovered', returnArrow: 'hovered', innerArrow: 'highlighted', nodeLifeLine: 'hovered', exampleLifeLine: 'none' }
  },
  {
    description: 'the sum() call hovered alone, as a Memory View frame header sends it',
    hovered: [sumCall],
    highlighted: [sumCall],
    expected: { box: 'hovered', callArrow: 'hovered', returnArrow: 'hovered', innerArrow: 'highlighted', nodeLifeLine: 'none', exampleLifeLine: 'none' }
  },
  {
    description: 'another call of sum() at the same depth (another entry state index) marks nothing of this call',
    hovered: [createHoverMethodCall('Node', 'sum', 1, 9)],
    highlighted: [createHoverMethodCall('Node', 'sum', 1, 9)],
    expected: { box: 'none', callArrow: 'none', returnArrow: 'none', innerArrow: 'none', nodeLifeLine: 'none', exampleLifeLine: 'none' }
  },
  {
    description: 'a variable pointing to node 10 hovered elsewhere: the lifeline is only highlighted',
    hovered: [createHoverLocal('Example', 'main', 'head', 10)],
    highlighted: [createHoverLocal('Example', 'main', 'head', 10), node10],
    expected: { box: 'none', callArrow: 'none', returnArrow: 'none', innerArrow: 'none', nodeLifeLine: 'highlighted', exampleLifeLine: 'none' }
  },
  {
    description: 'the class of a static lifeline hovered elsewhere: that lifeline is hovered',
    hovered: [createHoverClass('Example')],
    highlighted: [createHoverClass('Example')],
    expected: { box: 'none', callArrow: 'none', returnArrow: 'none', innerArrow: 'none', nodeLifeLine: 'none', exampleLifeLine: 'hovered' }
  }
]

/** Every part of a hovered call is orange, the arrows inside its box are green, and other calls stay unmarked. */
export function runSequenceDiagramColorAssertions (assert: typeof StrictAssert): void {
  const failures: string[] = []
  for (const c of cases) {
    for (const element of Object.keys(c.expected) as (keyof ColorCase['expected'])[]) {
      const actual = colorOf(element, c.hovered, c.highlighted)
      if (actual !== c.expected[element])
        failures.push(`${c.description}: ${element} expected ${c.expected[element]}, got ${actual}`)
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'))
}

/** The hovered elements each part sends: the call and its receiver, or the lifeline's object for a box without a call. */
export function runSequenceDiagramSenderAssertions (assert: typeof StrictAssert): void {
  assert.deepEqual(getBoxHoverInfos(sumBox), [sumCall, node10], 'box')
  assert.deepEqual(getArrowHoverInfos(callArrow), [sumCall, node10], 'call arrow')
  assert.deepEqual(getArrowHoverInfos(returnArrow), [sumCall, node10], 'return arrow')
  assert.deepEqual(getBoxHoverInfos(fieldObjectBox), [node10], 'a box without a call sends its lifeline object')
}
