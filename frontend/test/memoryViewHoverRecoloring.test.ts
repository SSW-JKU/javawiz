import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

// The Memory View recolors the drawn SVG for a hover without a new Graphviz layout.
// It copies each cell's background and, for header cells, the text color from the DOT of the new hover state.
const vite = await createTestServer()
after(async () => await vite.close())

const { hoverStylesFromDot, applyHoverStyles } = await vite.ssrLoadModule('/src/components/TheHeapVisualization/HoverRecoloring.ts')

/** A minimal stand-in for an SVG shape: only the attributes the recoloring reads and writes. */
function shape (tag: string, attributes: Record<string, string>) {
  return {
    tag,
    attributes: { ...attributes },
    getAttribute (name: string) { return this.attributes[name] ?? null },
    setAttribute (name: string, value: string) { this.attributes[name] = value }
  }
}

/** A minimal stand-in for the SVG group of one cell: a filled background polygon, its border, and its text. */
function cellGroup () {
  const shapes = [
    shape('polygon', { fill: '#315277', stroke: 'transparent' }),
    shape('polygon', { fill: 'none', stroke: 'black' }),
    shape('text', { fill: '#ffffff' })
  ]
  return {
    shapes,
    querySelectorAll (selector: string) {
      const tags = selector.split(',').map(part => part.trim())
      return shapes.filter(s => tags.includes(s.tag))
    }
  }
}

const headerDot = (background: string, text: string) =>
  `obj_1[label=<<table><tr><td align="center" colspan="5" title="id=&quot;obj_1--header&quot;" bgcolor="${background}" port="heap_object_header">
     <font color="${text}"><b>Example</b></font></td></tr></table>>];`

test('a header cell gets its hovered background and text color, and both are restored afterwards', () => {
  const group = cellGroup()
  const elements = new Map([['obj_1--header', group]])
  const normal = hoverStylesFromDot(headerDot('#315277', '#ffffff'))
  const hovered = hoverStylesFromDot(headerDot('#fdd9b5', '#000000'))

  applyHoverStyles(elements, normal, hovered)
  assert.equal(group.shapes[0].getAttribute('fill'), '#fdd9b5', 'the background polygon is light orange')
  assert.equal(group.shapes[1].getAttribute('fill'), 'none', 'the border stays unfilled')
  assert.equal(group.shapes[2].getAttribute('fill'), '#000000', 'the header text turns black')

  applyHoverStyles(elements, hovered, normal)
  assert.equal(group.shapes[0].getAttribute('fill'), '#315277', 'the background is restored')
  assert.equal(group.shapes[2].getAttribute('fill'), '#ffffff', 'the header text is restored')
})
