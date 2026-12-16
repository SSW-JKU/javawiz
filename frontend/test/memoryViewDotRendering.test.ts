import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestServer } from './viteTestServer.ts'

const vite = await createTestServer()
after(async () => await vite.close())

const support = await vite.ssrLoadModule('/test/memoryViewDotRendering.testSupport.ts')
const { runDot } = await vite.ssrLoadModule('/test/graphviz.testSupport.ts')
const cases = support.createMemoryViewDotCases()

for (const dotCase of cases) {
  test(`Memory View renders exact DOT HTML for ${dotCase.name}`, () => {
    assert.equal(support.normalizeDotHtml(dotCase.actual), support.normalizeDotHtml(dotCase.expected))

    if (dotCase.graphviz === false)
      return

    const statement = dotCase.graphviz === 'node'
      ? dotCase.actual
      : `sample [label=<<table>${dotCase.actual}</table>>]`
    const graphviz = runDot(`digraph { node [shape="plaintext"] ${statement} }`, 'svg')
    assert.equal(graphviz.status, 0, graphviz.stderr)
    assert.match(graphviz.stdout, /<svg/)
  })
}

test('Memory View hover backgrounds keep header and cell text readable', () => {
  assert.deepEqual(support.memoryViewContrastFailures(), [])
})

test('Memory View keeps byte text at the same horizontal positions on hover', () => {
  const nodes = support.createHoverStableObjectNodes()
  assert.notEqual(nodes.normal, nodes.hovered, 'the hover fixture must change a rendered color')
  for (const node of [nodes.normal, nodes.hovered]) {
    assert.match(node, /<td width="30" align="right"><b>20<\/b>&nbsp;\(\+4\)<\/td>/)
  }

  const renderSvg = (node: string): string => {
    const graphviz = runDot(`digraph { node [shape="plaintext"] ${node} }`, 'svg')
    assert.equal(graphviz.status, 0, graphviz.stderr)
    return graphviz.stdout
  }
  const byteTextPositions = (svg: string): string[] => Array.from(svg.matchAll(/<text[^>]* x="([^"]+)"[^>]*>([^<]*)<\/text>/g))
    .filter(([, , value]) => /\d/.test(value))
    .map(([, x, value]) => `${value.trim()}@${x}`)
  // Graphviz shifts shorter values right; equal-length values share one x-coordinate in a numeric column.
  const firstColumnBytePosition = (svg: string, value: string): string | undefined => Array.from(svg.matchAll(/<text[^>]* x="([^"]+)"[^>]*>([^<]*)<\/text>/g))
    .find(([, , text]) => text === value)?.[1]

  const normalSvg = renderSvg(nodes.normal)
  const hoveredSvg = renderSvg(nodes.hovered)
  assert.match(normalSvg, />\u00a0\(\+4\)<\/text>/)
  assert.match(hoveredSvg, />\u00a0\(\+4\)<\/text>/)
  for (const svg of [normalSvg, hoveredSvg]) {
    const rightEdge = firstColumnBytePosition(svg, '16')
    assert.ok(rightEdge, 'expected a right-aligned Header byte value')
    const singleDigitPosition = firstColumnBytePosition(svg, '4')
    assert.ok(singleDigitPosition, 'expected a right-aligned field byte value')
    assert.ok(Number(singleDigitPosition) > Number(rightEdge))
  }
  const normalPositions = byteTextPositions(normalSvg)
  const hoveredPositions = byteTextPositions(hoveredSvg)
  assert.ok(normalPositions.length >= 5, `expected byte labels in SVG, got ${normalPositions.join(', ')}`)
  assert.deepEqual(hoveredPositions, normalPositions)
})

test('Memory View draws no filler text in the cells around a reference dot', () => {
  // The expanded reference field `value` of a string, and the two reference elements of an Object[].
  const referenceCells = new Map([
    ['memory detailed string', ['obj_11-value']],
    ['memory reference array with two elements', ['obj_10-0', 'obj_10-1']]
  ])
  for (const [caseName, cellIdentifiers] of referenceCells) {
    const dotCase = cases.find((candidate: { name: string }) => candidate.name === caseName)
    assert.ok(dotCase, `missing DOT case ${caseName}`)
    const statement = dotCase.graphviz === 'node' ? dotCase.actual : `sample [label=<<table>${dotCase.actual}</table>>]`
    // Like HeapVizChart.getNodes, drop line indentation so that Graphviz does not draw it as text.
    const graphviz = runDot(`digraph { node [shape="plaintext"] ${statement.replaceAll(/^\s+/gm, '')} }`, 'svg')
    assert.equal(graphviz.status, 0, graphviz.stderr)

    for (const identifier of cellIdentifiers) {
      for (const suffix of ['pseudo', 'value']) {
        // Graphviz writes '-' in titles as '&#45;'.
        const title = `id=&quot;${identifier}--${suffix}&quot;`.replaceAll('-', '&#45;')
        const cell = graphviz.stdout.match(new RegExp(`<a xlink:title="${title}">([\\s\\S]*?)</a>`))?.[1]
        assert.ok(cell, `missing SVG cell ${identifier}--${suffix} in ${caseName}`)
        assert.doesNotMatch(cell, /<text/, `${identifier}--${suffix} in ${caseName} contains text`)
        // Both cells were 16 pt wide with the former white "xx" text, so the reference dot must stay in place.
        // The width attribute takes whole points (13 instead of 12.8), which may add up to 0.2 pt.
        const xs = cell.match(/<polygon[^>]* points="([^"]+)"/)?.[1].split(' ').map(point => Number(point.split(',')[0]))
        assert.ok(xs, `missing background of ${identifier}--${suffix}`)
        const width = Math.max(...xs) - Math.min(...xs)
        assert.ok(Math.abs(width - 16) <= 0.2, `${identifier}--${suffix} in ${caseName} is ${width} pt wide instead of 16 pt`)
      }
    }
  }
})

test('Memory View object headers use the light orange with dark text when hovered and keep the dark green when highlighted', () => {
  assert.deepEqual(support.objectHeaderColors(), {
    normal: { background: '#315277', text: '#ffffff' },
    hovered: { background: '#fdd9b5', text: '#000000' },
    hoveredNew: { background: '#fdd9b5', text: '#b00000' },
    highlighted: { background: '#4e8149', text: '#ffffff' },
    highlightedNew: { background: '#2e5a2a', text: '#ff0000' }
  })
})
