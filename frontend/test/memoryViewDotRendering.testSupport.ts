import { createPinia, setActivePinia } from 'pinia'
import type { LoadedClass, ProcessedHeapArray, ProcessedHeapObject, ProcessedHeapString, StackFrame, StaticVar } from '@/dto/TraceState'
import {
  CHANGED_VAR_COLOR,
  MAIN_HEADER_BG_COLOR,
  MAIN_HEADER_FONT_COLOR,
  NEW_HEAP_ITEM_HEADER_FONT_COLOR,
  TYPE_FONT_COLOR,
  UNCHANGED_VAR_COLOR
} from '@/components/TheHeapVisualization/constants'
import { MemoryViewRenderContext } from '@/components/TheHeapVisualization/MemoryViewRenderContext'
import { HeapVizHeapArray } from '@/components/TheHeapVisualization/Types/HeapVizHeapArray'
import { HeapVizHeapObject } from '@/components/TheHeapVisualization/Types/HeapVizHeapObject'
import { HeapVizHeapString } from '@/components/TheHeapVisualization/Types/HeapVizHeapString'
import { HeapVizLoadedClass } from '@/components/TheHeapVisualization/Types/HeapVizLoadedClass'
import { HeapVizNullVal } from '@/components/TheHeapVisualization/Types/HeapVizNullVal'
import { HeapVizPrimitiveVal } from '@/components/TheHeapVisualization/Types/HeapVizPrimitiveVal'
import { HeapVizReferenceVal } from '@/components/TheHeapVisualization/Types/HeapVizReferenceVal'
import { HeapVizStackFrame } from '@/components/TheHeapVisualization/Types/HeapVizStackFrame'
import { HeapVizVar } from '@/components/TheHeapVisualization/Types/HeapVizVar'
import { renderRootsNode } from '@/components/TheHeapVisualization/RootsNodeRenderer'
import { createHoverField, createHoverHeapObject } from '@/hover/hoverinfo-builder'

export interface MemoryViewDotCase {
  name: string
  actual: string
  expected: string
  graphviz: 'rows' | 'node' | false
}

/** Removes indentation between tags without weakening comparisons of tags, attributes, or values. */
export function normalizeDotHtml (value: string): string {
  return value
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .join('\n')
    .replace(/>\s+</g, '><')
}

const ordinaryClass: LoadedClass = {
  kind: 'LoadedClass',
  class: 'Example',
  staticFields: [],
  isHeapTraversalStop: false,
  isJavaDataStructure: false,
  hasCollectedFields: true
}

const intValue = {
  kind: 'PrimitiveVal' as const,
  primitiveValue: '7',
  vizValue: '7',
  title: undefined
}

const intVariable: StaticVar = {
  kind: 'Var',
  name: 'count',
  type: 'int',
  value: intValue,
  changed: false,
  class: 'Example'
}

/**
 * Handwritten full-row contract shared by primitive-size cases. `identifier` is a local's identifier,
 * such as `local_0_count`, which is also the port of its cell in the roots table.
 */
function expectedMemoryVariableRow (
  identifier: string,
  name: string,
  type: string,
  bytes: number,
  value: string
): string {
  return `<tr>
    <td width="30" align="right" title="id=&quot;${identifier}--bytes&quot;" bgcolor="#ffffff" >
      <b>${bytes}</b>
    </td>
    <td colspan="2" width="30" align="right" title="id=&quot;${identifier}--typeandname&quot;" bgcolor="#ffffff">
      <font color="#007aff">
        <b>&nbsp;${type}</b>
      </font>
      <font color="#000000"><font>${name}</font></font>
    </td>
    <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;${identifier}--pseudo&quot;" port="${identifier}" sides="LTB" bgcolor="#ffffff" width="13"></td>
    <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;${identifier}--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
      <b><font color="#000000" face="Arial">&nbsp;${value}&nbsp;</font></b>
    </td>
  </tr>`
}

/** Handwritten complete heap-node wrapper; subtype bodies remain explicit literals below. */
function expectedHeapNode (identifier: string, type: string, cssClass: string, body: string): string {
  return `${identifier}[label=<<font face="Courier" point-size="9">
    <table border="0" cellborder="1" cellspacing="0"><tr>
      <td align="center" colspan="5" title="id=&quot;${identifier}--header&quot;" bgcolor="#315277" port="heap_object_header">
        <font color="#ffffff"><b>${type}</b></font>
      </td>
    </tr>
    ${body}
    </table>  </font>> , class="${cssClass}"];`
}

/**
 * Handwritten heap-node wrapper of an item that is new in the shown step (JW-753): a red frame, drawn as an outer
 * table so that the inner table can reset the cell borders to black, and light red header text.
 */
function expectedNewHeapNode (identifier: string, type: string, cssClass: string, body: string): string {
  return `${identifier}[label=<<font face="Courier" point-size="9">
    <table border="2" color="#ff0000" cellborder="0" cellspacing="0" cellpadding="0"><tr><td>
    <table border="0" cellborder="1" cellspacing="0" color="#000000"><tr>
      <td align="center" colspan="5" title="id=&quot;${identifier}--header&quot;" bgcolor="#315277" port="heap_object_header">
        <font color="#ff0000"><b>${type}</b></font>
      </td>
    </tr>
    ${body}
    </table>
    </td></tr></table>  </font>> , class="${cssClass}"];`
}

/** Converts a six-digit sRGB hex color to relative luminance for the WCAG contrast ratio. */
function relativeLuminance (color: string): number {
  const channels = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255)
  const [red, green, blue] = channels.map(channel => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4)
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** Measures the rendered text colors against the approved hover backgrounds. */
export function memoryViewContrastFailures (): string[] {
  const pairs: [string, string, number][] = []
  // Highlighted headers keep the dark green with their normal text.
  pairs.push([MAIN_HEADER_FONT_COLOR, '#4e8149', 4.5])
  pairs.push([UNCHANGED_VAR_COLOR, '#4e8149', 4.5])
  // A new item's red title accepts about 2:1 on the blue header and on the darker green of a highlighted new item.
  pairs.push([NEW_HEAP_ITEM_HEADER_FONT_COLOR, '#2e5a2a', 2])
  // Hovered headers use the light orange, so their text turns dark: black, or dark red for a new item.
  pairs.push(['#000000', '#fdd9b5', 4.5])
  pairs.push(['#b00000', '#fdd9b5', 4.5])
  for (const background of ['#fdd9b5', '#e3eee2']) {
    pairs.push([UNCHANGED_VAR_COLOR, background, 4.5])
    pairs.push([TYPE_FONT_COLOR, background, 3])
    pairs.push([CHANGED_VAR_COLOR, background, 3])
  }
  pairs.push([NEW_HEAP_ITEM_HEADER_FONT_COLOR, MAIN_HEADER_BG_COLOR, 2])

  const failures: string[] = []
  for (const [foreground, background, minimum] of pairs) {
    const foregroundLuminance = relativeLuminance(foreground)
    const backgroundLuminance = relativeLuminance(background)
    const ratio = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
      (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
    if (!(ratio >= minimum))
      failures.push(`${foreground} on ${background}: ${ratio.toFixed(3)} < ${minimum}`)
  }
  return failures
}

function expectedRootsNode (stackRows: string): string {
  return `subgraph cluster_roots {
    shape="box";
    style="invis";
    roots[shape="plaintext";
      label=<
        <font face="Courier" point-size="9">
          <table border="0" cellborder="1" cellspacing="0" id="rootsTable">
            <tr><td colspan="5" bgcolor="#315277" height="24" id="staticsHeader"><font face="Arial" point-size="12" color="#ffffff"><b>Statics</b></font></td></tr>
            <tr><td colspan="5" border="0" height="15"></td></tr>
            <tr><td colspan="5" bgcolor="#315277" height="24" id="stackHeader" port="stack_header"><font face="Arial" point-size="12" color="#ffffff"><b>Stack</b></font></td></tr>
            ${stackRows}
          </table></font>
      >
    ]
  }`
}

/** Returns the same memory object before and after a hover-only background-color change. */
export function createHoverStableObjectNodes (): { normal: string, hovered: string } {
  setActivePinia(createPinia())

  const normalContext = new MemoryViewRenderContext()
  normalContext.setShowMemory(true)
  const hoveredContext = new MemoryViewRenderContext()
  hoveredContext.setShowMemory(true)
  hoveredContext.setHighlightSource(() => [{ element: { kind: 'Field', objId: 1, name: 'count', reference: -1 }, reason: 'hovered' }])

  const model: ProcessedHeapObject = {
    kind: 'HeapObject',
    id: 1,
    type: 'Example',
    faked: false,
    loadedClass: ordinaryClass,
    fields: [{ ...intVariable, heapObjectId: 1 }]
  }

  return {
    normal: new HeapVizHeapObject(model, normalContext).renderNode(),
    hovered: new HeapVizHeapObject(model, hoveredContext).renderNode()
  }
}

/**
 * The background and text color of an object header for each hover state: not hovered, hovered, hovered while new,
 * and highlighted (the object is the target of a hovered variable).
 */
export function objectHeaderColors (): Record<string, { background: string | undefined, text: string | undefined }> {
  setActivePinia(createPinia())
  const model: ProcessedHeapObject = {
    kind: 'HeapObject',
    id: 1,
    type: 'Example',
    faked: false,
    loadedClass: ordinaryClass,
    fields: [{ ...intVariable, heapObjectId: 1 }]
  }
  const header = (dot: string) => {
    const match = /<td [^>]*bgcolor="([^"]*)" port="heap_object_header">\s*<font color="([^"]*)">/.exec(dot)
    return { background: match?.[1]?.toLowerCase(), text: match?.[2]?.toLowerCase() }
  }
  const render = (reason: 'hovered' | 'target' | undefined, isNew = false) => {
    const context = new MemoryViewRenderContext()
    if (reason)
      context.setHighlightSource(() => [{ element: { kind: 'HeapObject', objId: 1 }, reason }])
    return header(new HeapVizHeapObject({ ...model, isNew }, context).renderNode())
  }
  return {
    normal: render(undefined),
    hovered: render('hovered'),
    hoveredNew: render('hovered', true),
    highlighted: render('target'),
    highlightedNew: render('target', true)
  }
}

/** Builds deterministic renderer fixtures and their handwritten complete output contracts. */
export function createMemoryViewDotCases (): MemoryViewDotCase[] {
  setActivePinia(createPinia())

  const compactContext = new MemoryViewRenderContext()
  const memoryContext = new MemoryViewRenderContext()
  memoryContext.setShowMemory(true)
  const detailedMemoryContext = new MemoryViewRenderContext()
  detailedMemoryContext.setShowMemory(true)
  detailedMemoryContext.setDataStructureVisibilitySettings({
    showDataStructureDetails: true,
    showDataStructureStatics: false,
    showDataStructureFields: true
  })

  const primitive = new HeapVizPrimitiveVal(intValue, 'primitive_count', 'int', memoryContext)
  const nullValue = new HeapVizNullVal({ kind: 'NullVal' }, 'null_item', memoryContext)
  const reference = new HeapVizReferenceVal({ kind: 'ReferenceVal', reference: 2 }, 'reference_item', memoryContext)
  const memoryVariable = new HeapVizVar(intVariable, { node: 'roots', port: 'local_0_count' }, memoryContext)
  const changedMemoryVariable = new HeapVizVar({ ...intVariable, changed: true }, { node: 'roots', port: 'local_0_count' }, memoryContext)
  const additionalPrimitiveVariables = [
    ['boolean', 'flag', 'true', 1],
    ['byte', 'small', '1', 1],
    ['short', 'shortNumber', '2', 2],
    ['char', 'letter', 'A', 2],
    ['long', 'largeNumber', '9', 8],
    ['double', 'ratio', '1.5', 8]
  ].map(([type, name, value, bytes]) => {
    const identifier = `local_0_${name}`
    const variable = new HeapVizVar({
      ...intVariable,
      name: name as string,
      type: type as string,
      value: {
        kind: 'PrimitiveVal' as const,
        primitiveValue: value as string,
        vizValue: value as string,
        title: undefined
      }
    }, { node: 'roots', port: identifier }, memoryContext)
    return {
      name: `memory ${type} variable row`,
      actual: variable.render(),
      expected: expectedMemoryVariableRow(identifier, name as string, type as string, bytes as number, value as string),
      graphviz: 'rows' as const
    }
  })
  const compactNullVariable = new HeapVizVar({
    kind: 'Var',
    name: 'item',
    type: 'java.lang.Object',
    value: { kind: 'NullVal' },
    changed: false,
    class: 'Example'
  }, { node: 'roots', port: 'local_0_item' }, compactContext)
  const compactChangedNullVariable = new HeapVizVar({
    kind: 'Var',
    name: 'item',
    type: 'java.lang.Object',
    value: { kind: 'NullVal' },
    changed: true,
    class: 'Example'
  }, { node: 'roots', port: 'local_0_item' }, compactContext)

  const stackFrame = new HeapVizStackFrame({
    kind: 'StackFrame',
    line: 1,
    class: 'Example',
    method: 'main',
    signature: '()',
    displaySignature: '()',
    localVariables: [{ ...intVariable, method: 'main()' }],
    conditionValues: [],
    arrayAccessValues: [],
    displayText: 'Example.main()',
    internal: false
  } satisfies StackFrame, 0, memoryContext)
  const emptyStackFrame = new HeapVizStackFrame({
    kind: 'StackFrame',
    line: 1,
    class: 'Example',
    method: 'empty',
    signature: '()',
    displaySignature: '()',
    localVariables: [],
    conditionValues: [],
    arrayAccessValues: [],
    displayText: 'Example.empty()',
    internal: false
  } satisfies StackFrame, 1, memoryContext)
  const mixedStackFrame = new HeapVizStackFrame({
    kind: 'StackFrame',
    line: 1,
    class: 'Example',
    method: 'mixed',
    signature: '()',
    displaySignature: '()',
    localVariables: [
      { ...intVariable, method: 'mixed()' },
      {
        ...intVariable,
        name: 'flag',
        type: 'boolean',
        method: 'mixed()',
        value: { kind: 'PrimitiveVal', primitiveValue: 'true', vizValue: 'true', title: undefined }
      }
    ],
    conditionValues: [],
    arrayAccessValues: [],
    displayText: 'Example.mixed()',
    internal: false
  } satisfies StackFrame, 2, memoryContext)

  const loadedClass = new HeapVizLoadedClass({
    ...ordinaryClass,
    staticFields: [intVariable]
  }, memoryContext)

  const objectModel: ProcessedHeapObject = {
    kind: 'HeapObject',
    id: 1,
    type: 'Example',
    faked: false,
    loadedClass: ordinaryClass,
    fields: [intVariable]
  }
  const memoryObject = new HeapVizHeapObject(objectModel, memoryContext)
  const emptyObject = new HeapVizHeapObject({ ...objectModel, id: 2, fields: [] }, memoryContext)

  const primitiveArrayModel: ProcessedHeapArray = {
    kind: 'HeapArray',
    id: 3,
    type: 'int[]',
    faked: false,
    loadedClass: undefined,
    elements: [{
      kind: 'HeapArrayElementVar',
      arrayId: 3,
      index: 0,
      type: 'int',
      value: intValue,
      changed: false
    }]
  }
  const primitiveArray = new HeapVizHeapArray(primitiveArrayModel, memoryContext)
  const referenceArray = new HeapVizHeapArray({
    kind: 'HeapArray',
    id: 4,
    type: 'java.lang.Object[]',
    faked: false,
    loadedClass: undefined,
    elements: [{
      kind: 'HeapArrayElementVar',
      arrayId: 4,
      index: 0,
      type: 'java.lang.Object',
      value: { kind: 'ReferenceVal', reference: 1 },
      changed: false
    }]
  }, memoryContext)
  const emptyArray = new HeapVizHeapArray({ ...primitiveArrayModel, id: 5, elements: [] }, memoryContext)
  const multiPrimitiveArray = new HeapVizHeapArray({
    ...primitiveArrayModel,
    id: 9,
    elements: [
      { ...primitiveArrayModel.elements[0], arrayId: 9, index: 0 },
      {
        ...primitiveArrayModel.elements[0],
        arrayId: 9,
        index: 1,
        value: { ...intValue, primitiveValue: '8', vizValue: '8' }
      }
    ]
  }, memoryContext)
  const multiReferenceArray = new HeapVizHeapArray({
    kind: 'HeapArray',
    id: 10,
    type: 'java.lang.Object[]',
    faked: false,
    loadedClass: undefined,
    elements: [1, 2].map((reference, index) => ({
      kind: 'HeapArrayElementVar' as const,
      arrayId: 10,
      index,
      type: 'java.lang.Object',
      value: { kind: 'ReferenceVal' as const, reference },
      changed: false
    }))
  }, memoryContext)
  // Arrays whose second element changed in the last step; only that element may be highlighted.
  const changedPrimitiveArray = new HeapVizHeapArray({
    ...primitiveArrayModel,
    id: 15,
    elements: [
      { ...primitiveArrayModel.elements[0], arrayId: 15, index: 0 },
      {
        ...primitiveArrayModel.elements[0],
        arrayId: 15,
        index: 1,
        value: { ...intValue, primitiveValue: '8', vizValue: '8' },
        changed: true
      }
    ]
  }, memoryContext)
  const changedReferenceArray = new HeapVizHeapArray({
    kind: 'HeapArray',
    id: 16,
    type: 'java.lang.Object[]',
    faked: false,
    loadedClass: undefined,
    elements: [1, 2].map((reference, index) => ({
      kind: 'HeapArrayElementVar' as const,
      arrayId: 16,
      index,
      type: 'java.lang.Object',
      value: { kind: 'ReferenceVal' as const, reference },
      changed: index === 1
    }))
  }, memoryContext)
  const fourBooleanArray = new HeapVizHeapArray({
    kind: 'HeapArray',
    id: 12,
    type: 'boolean[]',
    faked: false,
    loadedClass: undefined,
    elements: Array.from({ length: 4 }, (_, index) => ({
      kind: 'HeapArrayElementVar' as const,
      arrayId: 12,
      index,
      type: 'boolean',
      value: { kind: 'PrimitiveVal' as const, primitiveValue: 'true', vizValue: 'true', title: undefined },
      changed: false
    }))
  }, memoryContext)

  const stringModel: ProcessedHeapString = {
    kind: 'HeapString',
    id: 6,
    type: 'java.lang.String',
    faked: false,
    loadedClass: undefined,
    string: 'Tony',
    vizString: 'Tony',
    charArr: {
      kind: 'Var',
      name: 'value',
      type: 'byte[]',
      value: { kind: 'ReferenceVal', reference: 7 },
      changed: false,
      class: 'java.lang.String'
    }
  }
  const heapString = new HeapVizHeapString(stringModel, memoryContext)
  const changedHeapString = new HeapVizHeapString({ ...stringModel, id: 14, charArr: { ...stringModel.charArr, changed: true } }, memoryContext)
  const longHeapString = new HeapVizHeapString({ ...stringModel, id: 13, string: 'Main Street 7', vizString: 'Main Street 7' }, memoryContext)
  const detailedHeapString = new HeapVizHeapString({ ...stringModel, id: 11 }, detailedMemoryContext)
  const hoveredStringContext = new MemoryViewRenderContext()
  hoveredStringContext.setShowMemory(true)
  hoveredStringContext.setHighlightSource(() => [
    { element: createHoverHeapObject(17), reason: 'hovered' },
    { element: createHoverField(17, 'value', -1), reason: 'member' }
  ])
  const hoveredHeapString = new HeapVizHeapString({ ...stringModel, id: 17 }, hoveredStringContext)
  const compactEmptyNode = new HeapVizHeapObject({ ...objectModel, id: 8, fields: [] }, compactContext)
  // JW-753: an object that did not exist in the state shown before.
  const compactNewEmptyNode = new HeapVizHeapObject({ ...objectModel, id: 18, fields: [], isNew: true }, compactContext)

  const rootsNode = (stackAfterExecution: HeapVizStackFrame[]): string => {
    return renderRootsNode({ loadedClassesAfterExecution: [], stackAfterExecution })
  }

  const cases: MemoryViewDotCase[] = [
    {
      name: 'primitive int value',
      actual: primitive.render(),
      expected: '<font color="#000000" face="Arial">&nbsp;7&nbsp;</font>',
      graphviz: false
    },
    {
      name: 'null value',
      actual: nullValue.render(),
      expected: '<i>null</i>',
      graphviz: false
    },
    {
      name: 'expanded reference value',
      actual: reference.render(),
      expected: '',
      graphviz: false
    },
    {
      name: 'memory primitive variable row',
      actual: memoryVariable.render(),
      expected: `<tr>
        <td width="30" align="right" title="id=&quot;local_0_count--bytes&quot;" bgcolor="#ffffff" >
          <b>4</b>
        </td>
        <td colspan="2" width="30" align="right" title="id=&quot;local_0_count--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;int</b>
          </font>
          <font color="#000000"><font>count</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--pseudo&quot;" port="local_0_count" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></b>
        </td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory changed primitive variable row',
      actual: changedMemoryVariable.render(),
      expected: `<tr>
        <td width="30" align="right" title="id=&quot;local_0_count--bytes&quot;" bgcolor="#ffffff" >
          <b>4</b>
        </td>
        <td colspan="2" width="30" align="right" title="id=&quot;local_0_count--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;int</b>
          </font>
          <font color="#ff0000"><b>count</b></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--pseudo&quot;" port="local_0_count" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><font color="#ff0000" face="Arial">&nbsp;7&nbsp;</font></b>
        </td>
      </tr>`,
      graphviz: 'rows'
    },
    ...additionalPrimitiveVariables,
    {
      name: 'compact null variable row',
      actual: compactNullVariable.render(),
      expected: `<tr>
        <td colspan="3" width="30" align="right" title="id=&quot;local_0_item--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;Object</b>
          </font>
          <font color="#000000"><font>item</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;local_0_item--pseudo&quot;" port="local_0_item" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;local_0_item--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><i>null</i></b>
        </td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'compact changed null variable row',
      actual: compactChangedNullVariable.render(),
      expected: `<tr>
        <td colspan="3" width="30" align="right" title="id=&quot;local_0_item--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;Object</b>
          </font>
          <font color="#ff0000"><b>item</b></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;local_0_item--pseudo&quot;" port="local_0_item" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;local_0_item--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><i>null</i></b>
        </td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory stack frame with primitive local',
      actual: stackFrame.render(),
      expected: `<tr>
        <td bgcolor="#c8d8e8" colspan="5" title="id=&quot;stackframe_0--method&quot;">
          <font face="Arial">
            <b>Example.main()</b>
          </font>
        </td>
      </tr>
      <tr>
        <td width="30" align="right" title="id=&quot;local_0_count--bytes&quot;" bgcolor="#ffffff" >
          <b>4</b>
        </td>
        <td colspan="2" width="30" align="right" title="id=&quot;local_0_count--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;int</b>
          </font>
          <font color="#000000"><font>count</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--pseudo&quot;" port="local_0_count" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;local_0_count--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></b>
        </td>
      </tr>
      <tr><td sides="BL" align="right"><font><b align="right">8</b></font></td><td sides="BR" colspan="4"></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory empty stack frame',
      actual: emptyStackFrame.render(),
      expected: `<tr>
        <td bgcolor="#c8d8e8" colspan="5" title="id=&quot;stackframe_1--method&quot;">
          <font face="Arial"><b>Example.empty()</b></font>
        </td>
      </tr>
      <tr><td sides="BL" align="right"><font><b align="right">0</b></font></td><td sides="BR" colspan="4"></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory stack frame with mixed locals',
      actual: mixedStackFrame.render(),
      expected: `<tr>
        <td bgcolor="#c8d8e8" colspan="5" title="id=&quot;stackframe_2--method&quot;">
          <font face="Arial"><b>Example.mixed()</b></font>
        </td>
      </tr>
      ${expectedMemoryVariableRow('local_2_count', 'count', 'int', 4, '7')}
      ${expectedMemoryVariableRow('local_2_flag', 'flag', 'boolean', 1, 'true')}
      <tr><td sides="BL" align="right"><font><b align="right">8</b></font></td><td sides="BR" colspan="4"></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory loaded class with static primitive',
      actual: loadedClass.render(),
      expected: `<tr><td bgcolor="#c8d8e8" colspan="5" title="id=&quot;class_Example--header&quot;"><font face="Arial"><b>Example </b></font></td></tr>
      <tr>
        <td width="30" align="right" title="id=&quot;static_Example_count--bytes&quot;" bgcolor="#ffffff" >
          <b>4</b>
        </td>
        <td colspan="2" width="30" align="right" title="id=&quot;static_Example_count--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;int</b>
          </font>
          <font color="#000000"><font>count</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;static_Example_count--pseudo&quot;" port="static_Example_count" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;static_Example_count--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></b>
        </td>
      </tr>
      <tr><td align="right"><font><b align="right">28</b></font></td><td colspan="4"></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory object with primitive field',
      actual: memoryObject.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td>
        <td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right" title="id=&quot;obj_1-count--bytes&quot;" bgcolor="#ffffff" >
          <b>4</b>
        </td>
        <td colspan="2" width="30" align="right" title="id=&quot;obj_1-count--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff">
            <b>&nbsp;int</b>
          </font>
          <font color="#000000"><font>count</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_1-count--pseudo&quot;" port="count" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_1-count--value&quot;" sides="RTB" bgcolor="#ffffff" width="13">
          <b><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></b>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>20</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>24</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory empty object',
      actual: emptyObject.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td>
        <td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right"><b>16</b>&nbsp;(+0)</td>
        <td colspan="4" width="30" align="right"><b>16</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory primitive array',
      actual: primitiveArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr>
      <tr>
        <td colspan="5" border="0" cellpadding="0" cellspacing="0">
          <table border="0" cellborder="1" cellspacing="0">
            <tr><td width="30" title="id=&quot;obj_3-0--index&quot;" bgcolor="#ffffff"><font color="#000000">[0]</font></td></tr>
            <tr><td width="30" title="id=&quot;obj_3-0--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></font></td></tr>
            <tr><td width="30" align="right" title="id=&quot;obj_3-0--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>4</b></font></td></tr>
          </table>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>24</b>&nbsp;(+0)</td>
        <td colspan="4" width="30" align="right"><b>24</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory reference array',
      actual: referenceArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr><tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr><tr>
        <td width="30" align="right" title="id=&quot;obj_4-0--bytes&quot;" bgcolor="#ffffff"><b>8</b></td>
        <td colspan="2" width="30" title="id=&quot;obj_4-0--index&quot;" bgcolor="#c8d8e8">
          <font color="#000000">
            <font>[0]</font>
          </font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_4-0--pseudo&quot;" port="0" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_4-0--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr>
        <td width="30" align="right"><b>28</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>32</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory primitive array with two elements',
      actual: multiPrimitiveArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr><tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr>
      <tr>
        <td colspan="5" border="0" cellpadding="0" cellspacing="0">
          <table border="0" cellborder="1" cellspacing="0">
            <tr>
              <td width="30" title="id=&quot;obj_9-0--index&quot;" bgcolor="#ffffff"><font color="#000000">[0]</font></td>
              <td width="30" title="id=&quot;obj_9-1--index&quot;" bgcolor="#ffffff"><font color="#000000">[1]</font></td>
            </tr>
            <tr>
              <td width="30" title="id=&quot;obj_9-0--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></font></td>
              <td width="30" title="id=&quot;obj_9-1--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;8&nbsp;</font></font></td>
            </tr>
            <tr>
              <td width="30" align="right" title="id=&quot;obj_9-0--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>4</b></font></td>
              <td width="30" align="right" title="id=&quot;obj_9-1--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>4</b></font></td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>28</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>32</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory reference array with two elements',
      actual: multiReferenceArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr><tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr><tr>
        <td width="30" align="right" title="id=&quot;obj_10-0--bytes&quot;" bgcolor="#ffffff"><b>8</b></td>
        <td colspan="2" width="30" title="id=&quot;obj_10-0--index&quot;" bgcolor="#c8d8e8"><font color="#000000"><font>[0]</font></font></td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_10-0--pseudo&quot;" port="0" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_10-0--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr>
        <td width="30" align="right" title="id=&quot;obj_10-1--bytes&quot;" bgcolor="#ffffff"><b>8</b></td>
        <td colspan="2" width="30" title="id=&quot;obj_10-1--index&quot;" bgcolor="#c8d8e8"><font color="#000000"><font>[1]</font></font></td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_10-1--pseudo&quot;" port="1" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_10-1--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr>
        <td width="30" align="right"><b>36</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>40</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory primitive array with a changed element',
      actual: changedPrimitiveArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr><tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr>
      <tr>
        <td colspan="5" border="0" cellpadding="0" cellspacing="0">
          <table border="0" cellborder="1" cellspacing="0">
            <tr>
              <td width="30" title="id=&quot;obj_15-0--index&quot;" bgcolor="#ffffff"><font color="#000000">[0]</font></td>
              <td width="30" title="id=&quot;obj_15-1--index&quot;" bgcolor="#ffffff"><font color="#ff0000">[1]</font></td>
            </tr>
            <tr>
              <td width="30" title="id=&quot;obj_15-0--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;7&nbsp;</font></font></td>
              <td width="30" title="id=&quot;obj_15-1--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#ff0000" face="Arial">&nbsp;8&nbsp;</font></font></td>
            </tr>
            <tr>
              <td width="30" align="right" title="id=&quot;obj_15-0--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>4</b></font></td>
              <td width="30" align="right" title="id=&quot;obj_15-1--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>4</b></font></td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>28</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>32</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory reference array with a changed element',
      actual: changedReferenceArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr><tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr><tr>
        <td width="30" align="right" title="id=&quot;obj_16-0--bytes&quot;" bgcolor="#ffffff"><b>8</b></td>
        <td colspan="2" width="30" title="id=&quot;obj_16-0--index&quot;" bgcolor="#c8d8e8"><font color="#000000"><font>[0]</font></font></td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_16-0--pseudo&quot;" port="0" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_16-0--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr>
        <td width="30" align="right" title="id=&quot;obj_16-1--bytes&quot;" bgcolor="#ffffff"><b>8</b></td>
        <td colspan="2" width="30" title="id=&quot;obj_16-1--index&quot;" bgcolor="#c8d8e8"><font color="#ff0000"><b>[1]</b></font></td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_16-1--pseudo&quot;" port="1" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_16-1--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr>
        <td width="30" align="right"><b>36</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>40</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory empty array',
      actual: emptyArray.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td>
      </tr>
      <tr>
        <td width="30" align="right"><b>20</b>&nbsp;(+4)</td>
        <td colspan="4" width="30" align="right"><b>24</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory array with four booleans',
      actual: fourBooleanArray.render(),
      expected: `<tr><td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td></tr>
      <tr><td width="30" align="right"><b>4</b></td><td colspan="4" width="30">Length</td></tr>
      <tr><td colspan="5" border="0" cellpadding="0" cellspacing="0"><table border="0" cellborder="1" cellspacing="0">
        <tr>
          <td width="30" title="id=&quot;obj_12-0--index&quot;" bgcolor="#ffffff"><font color="#000000">[0]</font></td>
          <td width="30" title="id=&quot;obj_12-1--index&quot;" bgcolor="#ffffff"><font color="#000000">[1]</font></td>
          <td width="30" title="id=&quot;obj_12-2--index&quot;" bgcolor="#ffffff"><font color="#000000">[2]</font></td>
          <td width="30" title="id=&quot;obj_12-3--index&quot;" bgcolor="#ffffff"><font color="#000000">[3]</font></td>
        </tr><tr>
          <td width="30" title="id=&quot;obj_12-0--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;true&nbsp;</font></font></td>
          <td width="30" title="id=&quot;obj_12-1--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;true&nbsp;</font></font></td>
          <td width="30" title="id=&quot;obj_12-2--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;true&nbsp;</font></font></td>
          <td width="30" title="id=&quot;obj_12-3--value&quot; data-tooltip=&quot;HeapVizHeapArray&quot;" pointer-events="none" bgcolor="#ffffff"><font color="#ffffff"><font color="#000000" face="Arial">&nbsp;true&nbsp;</font></font></td>
        </tr><tr>
          <td width="30" align="right" title="id=&quot;obj_12-0--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>1</b></font></td><td width="30" align="right" title="id=&quot;obj_12-1--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>1</b></font></td>
          <td width="30" align="right" title="id=&quot;obj_12-2--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>1</b></font></td><td width="30" align="right" title="id=&quot;obj_12-3--bytes&quot;" bgcolor="#ffffff"><font color="#000000"><b>1</b></font></td>
        </tr>
      </table></td></tr>
      <tr><td width="30" align="right"><b>24</b>&nbsp;(+0)</td><td colspan="4" width="30" align="right"><b>24</b></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory compact string body',
      actual: heapString.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td>
        <td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right" bgcolor="#ffffff">32</td>
        <td width="30" colspan="4" title="id=&quot;obj_6--value&quot;" bgcolor="#ffffff">
          <font color="#000000" face="Arial">
            <font>"Tony"</font>
          </font>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>48</b>&nbsp;(+0)</td>
        <td colspan="4" width="30" align="right"><b>48</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory compact changed string',
      actual: changedHeapString.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td>
        <td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right" bgcolor="#ffffff">32</td>
        <td width="30" colspan="4" title="id=&quot;obj_14--value&quot;" bgcolor="#ffffff">
          <font color="#ff0000" face="Arial">
            <b>"Tony"</b>
          </font>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>48</b>&nbsp;(+0)</td>
        <td colspan="4" width="30" align="right"><b>48</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory compact hovered string',
      actual: hoveredHeapString.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td>
        <td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right" bgcolor="#ffffff">32</td>
        <td width="30" colspan="4" title="id=&quot;obj_17--value&quot;" bgcolor="#e3eee2">
          <font color="#000000" face="Arial">
            <font>"Tony"</font>
          </font>
        </td>
      </tr>
      <tr>
        <td width="30" align="right"><b>48</b>&nbsp;(+0)</td>
        <td colspan="4" width="30" align="right"><b>48</b></td>
      </tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory compact long string',
      actual: longHeapString.render(),
      expected: `<tr><td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td></tr>
      <tr><td width="30" align="right" bgcolor="#ffffff">48</td><td width="30" colspan="4" title="id=&quot;obj_13--value&quot;" bgcolor="#ffffff">
        <font color="#000000" face="Arial"><font>"Main Street 7"</font></font>
      </td></tr>
      <tr><td width="30" align="right"><b>64</b>&nbsp;(+0)</td><td colspan="4" width="30" align="right"><b>64</b></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'memory detailed string',
      actual: detailedHeapString.render(),
      expected: `<tr>
        <td width="30" align="right"><b>16</b></td><td colspan="4" width="30">Header</td>
      </tr>
      <tr>
        <td width="30" align="right" title="id=&quot;obj_11-value--bytes&quot;" bgcolor="#ffffff" ><b>8</b></td>
        <td colspan="2" width="30" align="right" title="id=&quot;obj_11-value--typeandname&quot;" bgcolor="#ffffff">
          <font color="#007aff"><b>&nbsp;byte[]</b></font><font color="#000000"><font>value</font></font>
        </td>
        <td align="right" cellpadding="0" cellspacing="0" title="id=&quot;obj_11-value--pseudo&quot;" port="value" sides="LTB" bgcolor="#ffffff" width="13"></td>
        <td align="left" cellpadding="0" cellspacing="0" title="id=&quot;obj_11-value--value&quot;" sides="RTB" bgcolor="#ffffff" width="13"></td>
      </tr>
      <tr><td width="30" align="right"><b>24</b>&nbsp;(+0)</td><td colspan="4" width="30" align="right"><b>24</b></td></tr>`,
      graphviz: 'rows'
    },
    {
      name: 'complete roots table without stack frames',
      actual: rootsNode([]),
      expected: expectedRootsNode(''),
      graphviz: false
    },
    {
      name: 'complete roots table with empty stack frame',
      actual: rootsNode([emptyStackFrame]),
      expected: expectedRootsNode(`<tr><td bgcolor="#c8d8e8" colspan="5" title="id=&quot;stackframe_1--method&quot;"><font face="Arial"><b>Example.empty()</b></font></td></tr>
        <tr><td sides="BL" align="right"><font><b align="right">0</b></font></td><td sides="BR" colspan="4"></td></tr>`),
      graphviz: false
    },
    {
      name: 'complete roots table with mixed stack frame',
      actual: rootsNode([mixedStackFrame]),
      expected: expectedRootsNode(`<tr><td bgcolor="#c8d8e8" colspan="5" title="id=&quot;stackframe_2--method&quot;"><font face="Arial"><b>Example.mixed()</b></font></td></tr>
        ${expectedMemoryVariableRow('local_2_count', 'count', 'int', 4, '7')}
        ${expectedMemoryVariableRow('local_2_flag', 'flag', 'boolean', 1, 'true')}
        <tr><td sides="BL" align="right"><font><b align="right">8</b></font></td><td sides="BR" colspan="4"></td></tr>`),
      graphviz: false
    },
    {
      name: 'complete compact empty-object node',
      actual: compactEmptyNode.renderNode(),
      expected: `obj_8[label=<<font face="Courier" point-size="9">
        <table border="0" cellborder="1" cellspacing="0"><tr>
          <td align="center" colspan="5" title="id=&quot;obj_8--header&quot;" bgcolor="#315277" port="heap_object_header">
            <font color="#ffffff"><b>Example</b></font>
          </td>
        </tr>
        </table>  </font>> , class="heapvizheapobject"];`,
      graphviz: 'node'
    },
    {
      name: 'complete compact new empty-object node',
      actual: compactNewEmptyNode.renderNode(),
      expected: expectedNewHeapNode('obj_18', 'Example', 'heapvizheapobject', ''),
      graphviz: 'node'
    }
  ]

  const completeHeapNodes = new Map<string, [HeapVizHeapObject | HeapVizHeapArray | HeapVizHeapString, string, string, string]>([
    ['memory object with primitive field', [memoryObject, 'obj_1', 'Example', 'heapvizheapobject']],
    ['memory empty object', [emptyObject, 'obj_2', 'Example', 'heapvizheapobject']],
    ['memory primitive array', [primitiveArray, 'obj_3', 'int[]', 'heapvizheaparray']],
    ['memory reference array', [referenceArray, 'obj_4', 'Object[]', 'heapvizheaparray']],
    ['memory primitive array with two elements', [multiPrimitiveArray, 'obj_9', 'int[]', 'heapvizheaparray']],
    ['memory reference array with two elements', [multiReferenceArray, 'obj_10', 'Object[]', 'heapvizheaparray']],
    ['memory primitive array with a changed element', [changedPrimitiveArray, 'obj_15', 'int[]', 'heapvizheaparray']],
    ['memory reference array with a changed element', [changedReferenceArray, 'obj_16', 'Object[]', 'heapvizheaparray']],
    ['memory empty array', [emptyArray, 'obj_5', 'int[]', 'heapvizheaparray']],
    ['memory array with four booleans', [fourBooleanArray, 'obj_12', 'boolean[]', 'heapvizheaparray']],
    ['memory compact string body', [heapString, 'obj_6', 'String', 'heapvizheapstring']],
    ['memory compact changed string', [changedHeapString, 'obj_14', 'String', 'heapvizheapstring']],
    ['memory compact long string', [longHeapString, 'obj_13', 'String', 'heapvizheapstring']],
    ['memory detailed string', [detailedHeapString, 'obj_11', 'String', 'heapvizheapstring']]
  ])

  // JW-753: new heap items keep their body rows in every mode; only the wrapper and the header color change.
  // Each entry reuses the expected body of an existing case, with the item id replaced.
  const newPrimitiveArray = new HeapVizHeapArray({
    ...primitiveArrayModel,
    id: 19,
    elements: primitiveArrayModel.elements.map(element => ({ ...element, arrayId: 19 })),
    isNew: true
  }, memoryContext)
  const newDetailedHeapString = new HeapVizHeapString({ ...stringModel, id: 20, isNew: true }, detailedMemoryContext)
  const newHeapNodes: [string, string, HeapVizHeapArray | HeapVizHeapString, string, string, string, string][] = [
    ['complete memory new primitive array node', 'memory primitive array', newPrimitiveArray, 'obj_3', 'obj_19', 'int[]', 'heapvizheaparray'],
    ['complete detailed new string node', 'memory detailed string', newDetailedHeapString, 'obj_11', 'obj_20', 'String', 'heapvizheapstring']
  ]
  for (const [name, bodyCaseName, item, bodyIdentifier, identifier, type, cssClass] of newHeapNodes) {
    const body = cases.find(dotCase => dotCase.name === bodyCaseName)!.expected.replaceAll(bodyIdentifier, identifier)
    cases.push({
      name,
      actual: item.renderNode(),
      expected: expectedNewHeapNode(identifier, type, cssClass, body),
      graphviz: 'node'
    })
  }

  for (const dotCase of cases) {
    const node = completeHeapNodes.get(dotCase.name)
    if (!node)
      continue
    const [item, identifier, type, cssClass] = node
    dotCase.actual = item.renderNode()
    dotCase.expected = expectedHeapNode(identifier, type, cssClass, dotCase.expected)
    dotCase.graphviz = 'node'
  }

  return cases
}
