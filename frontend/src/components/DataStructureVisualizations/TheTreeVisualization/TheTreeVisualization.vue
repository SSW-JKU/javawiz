<template>
  <div :id="HTML.ids.parentDiv" :style="cssVariables">
    <div v-if="visualizationMessage" :id="HTML.ids.fieldNotFound" class="pane-default-text" style="color: red">
      {{ visualizationMessage }}
    </div>
    <svg
      :id="HTML.ids.treeSvg"
      width="100%"
      height="100%"
      viewBox="0 0 820 10000"
      preserveAspectRatio="xMidYMin slice">
      <SvgDefinitions />
      <g :id="HTML.ids.tree">
        <g :id="HTML.ids.treeNodes" />
        <g :id="HTML.ids.childPointers" />
        <g :id="HTML.ids.nodePointers" />
      </g>
    </svg>
    <VizSetting
      :zoom-in="() => viewZoom.zoomIn()"
      :zoom-out="() => viewZoom.zoomOut()"
      :zoom-reset="() => viewZoom.reset()"
      :viz-id="visualizationStore.BINARYTREE.id">
      <ClassCheckboxGroup
        id-prefix="tree-wrapper-class"
        :classes="compiledClasses"
        label="Tree classes:"
        :model-value="selectedTreeClassNames"
        @update:model-value="updateTreeClassNames" />
      <ClassCheckboxGroup
        id-prefix="tree-node-class"
        :classes="compiledClasses"
        label="Node classes:"
        :model-value="selectedNodeClassNames"
        @update:model-value="updateNodeClassNames" />
      Name of left child: <br>
      <input v-model="leftName" class="text-input" placeholder="Enter name of left child ..."> <br>
      Name of right child: <br>
      <input v-model="rightName" class="text-input" placeholder="Enter name of right child ..."> <br>
      Name of value field: <br>
      <input v-model="valueName" class="text-input" placeholder="Enter name of value field ..."> <br>

      <p class="no-break">
        <small><b>General settings:</b></small> <br>
        Name of parent variable:
      </p>
      <input v-model="parentName" class="text-input" placeholder="Enter name of parent variable ..."> <br>
    </VizSetting>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, toRef, watch } from 'vue'
import { BaseType, select, Selection } from 'd3-selection'
import { yCoordinatesByTreeRowAndDepth, setYCoordinatesByTreeRowAndDepth, treeRowWidths, setTreeRowWidths } from './state'
import VizSetting from '@/components/VizSetting.vue'
import ClassCheckboxGroup from '../ClassCheckboxGroup.vue'
import SvgDefinitions from '@/helpers/SvgDefinitions.vue'
import { HTML, LAYOUT } from './constants'
import { drawTreeNodeBoxes, drawChildFieldPointers, drawVariablePointers } from './drawing'
import { processChildren, createTreeNodeBoxesAndChildFieldPointers, createVariablePointers } from './preprocessing'
import { CSS, SVG } from '../constants'
import { getDataStructureGraph, removeChildren } from '../utils'
import { reconcileClassSelections } from '../classSelection'
import { findMissingFieldsByClass, formatMissingFields, getNodesOfTypes } from '../preprocessing-utils'
import { calcTreeWidth } from './layout'
import { conventionHighlightRule } from '@/hover/conventionHighlightRule'
import { useHighlights } from '@/hover/hoverState'
import { useVisualizationStore } from '@/store/VisualizationStore'
import { useGeneralStore } from '@/store/GeneralStore'
import { useSettingsStore } from '@/store/SettingsStore'
import { getCoordinatesOfChange } from './node-utils'
import { ViewZoom } from '@/helpers/zooming'

const visualizationStore = useVisualizationStore()

// The field-name inputs change the saved settings through these refs.
const treeSettings = useSettingsStore().tree
const leftName = toRef(treeSettings, 'leftName')
const rightName = toRef(treeSettings, 'rightName')
const valueName = toRef(treeSettings, 'valueName')
const parentName = toRef(treeSettings, 'parentName')
const viewZoom = new ViewZoom(`#${HTML.ids.tree}`)
const svg = shallowRef(select(`#${HTML.ids.treeSvg}`))

const generalStore = useGeneralStore()
const compiledClasses = generalStore.debugger.getCompiledClasses()
const stateIndex = computed(() => generalStore.currentTraceData?.stateIndex ?? 0)
const traceState = computed(() => generalStore.currentTraceData!.processedTraceState)
const selectedTreeClassNames = ref<string[]>([])
const selectedNodeClassNames = ref<string[]>([])
const selectedTreeClassNameSet = computed<ReadonlySet<string>>(() => new Set(selectedTreeClassNames.value))
const selectedNodeClassNameSet = computed<ReadonlySet<string>>(() => new Set(selectedNodeClassNames.value))
const fieldValidationMessage = ref('')
const visualizationMessage = computed(() => {
  if (selectedTreeClassNames.value.length === 0 || selectedNodeClassNames.value.length === 0) {
    return 'Select at least one tree class and one node class in settings.'
  }
  return fieldValidationMessage.value
})
let isMounted = false
const cssVariables = {
  '--cell-font-size': CSS.cell.fontSize + 'px',
  '--cell-name-font-family': CSS.cell.name.fontFamily,
  '--cell-name-font-weight': CSS.cell.name.fontWeight,
  '--cell-value-font-family': CSS.cell.value.fontFamily,
  '--cell-value-font-weight': CSS.cell.value.fontWeight,
  '--pointer-font-size': CSS.pointer.fontSize + 'px',
  '--pointer-parent-font-size': CSS.pointer.parent.fontSize + 'px',
  '--pointer-parent-font-style': CSS.pointer.parent.fontStyle,
  '--pointer-parent-font-family': CSS.pointer.parent.fontFamily,
  '--pointer-name-font-family': CSS.pointer.name.fontFamily
}
function redraw () {
  const { rootDataStructureGraphNode, heapContentDataStructureGraphNodes } = getDataStructureGraph(traceState.value)

  // get the tree node objects of the selected classes
  const trees = getNodesOfTypes(heapContentDataStructureGraphNodes, selectedTreeClassNameSet.value)

  // explore tree and create the tree node boxes and child field pointers
  setYCoordinatesByTreeRowAndDepth([])
  setTreeRowWidths([calcTreeWidth(0)])
  const { treeNodeBoxes, childFieldPointers, variableDataStructureGraphNodes } = createTreeNodeBoxesAndChildFieldPointers(
    rootDataStructureGraphNode, trees, yCoordinatesByTreeRowAndDepth, treeRowWidths, {
      nodeClassNames: selectedNodeClassNameSet.value,
      valueName: valueName.value,
      leftName: leftName.value,
      rightName: rightName.value
    })

  const missingFields = findMissingFieldsByClass(
    treeNodeBoxes.flatMap(treeNodeBox => treeNodeBox.dataStructureGraphNode ? [treeNodeBox.dataStructureGraphNode] : []),
    [leftName.value, rightName.value, valueName.value]
  )
  fieldValidationMessage.value = formatMissingFields(missingFields)
  if (fieldValidationMessage.value) {
    deleteViz()
    return
  }

  processChildren(treeNodeBoxes, {
    leftName: leftName.value,
    rightName: rightName.value
  })

  // create data-structure for node pointers
  const variableToTreeNodePointers = createVariablePointers(treeNodeBoxes, variableDataStructureGraphNodes, trees, {
    parentName: parentName.value,
    nodeClassNames: selectedNodeClassNameSet.value
  })

  // visualize everything
  const _svg = svg.value as Selection<BaseType, unknown, HTMLElement, unknown>
  drawTreeNodeBoxes(_svg, treeNodeBoxes, {
    leftName: leftName.value,
    rightName: rightName.value
  }, highlights.value)
  drawChildFieldPointers(_svg, childFieldPointers, highlights.value)
  drawVariablePointers(_svg, variableToTreeNodePointers, highlights.value)

  // get changed pointers and their coordinate
  const { x, y } = getCoordinatesOfChange(variableToTreeNodePointers, childFieldPointers)

  // move the view, so x and y are visible
  viewZoom.followChange(x, y, { width: SVG.cellWidth, height: 2 * SVG.cellHeight })
}

/** Applies a manual wrapper-class selection, saves it as the user's choice, and redraws the mounted visualization. */
function updateTreeClassNames (classNames: string[]) {
  selectedTreeClassNames.value = classNames
  treeSettings.treeClassNames = [...classNames]
  if (isMounted) {
    redraw()
  }
}

/** Applies a manual node-class selection, saves it as the user's choice, and redraws the mounted visualization. */
function updateNodeClassNames (classNames: string[]) {
  selectedNodeClassNames.value = classNames
  treeSettings.nodeClassNames = [...classNames]
  if (isMounted) {
    redraw()
  }
}

/** What this view colors because of the current hover; it follows the hovered elements and the trace state. */
const highlights = useHighlights(conventionHighlightRule)
watch(highlights, () => {
  if (isMounted)
    redraw()
})
function deleteViz () {
  removeChildren(`#${HTML.ids.treeNodes}`)
  removeChildren(`#${HTML.ids.childPointers}`)
  removeChildren(`#${HTML.ids.nodePointers}`)
}

watch(stateIndex, () => redraw())

watch(compiledClasses, (classes) => {
  // Start from the classes the user ticked, also in an earlier session: those the program has stay selected, and
  // detection chooses when it has none of them. Detected classes are not saved, so a hand-picked class still
  // applies when the user comes back to its program. Runs only when the compiled classes change (and when the view
  // is shown), so a group the user cleared stays empty until the next compilation.
  selectedTreeClassNames.value = reconcileClassSelections(treeSettings.treeClassNames, classes, 'tree')
  selectedNodeClassNames.value = reconcileClassSelections(treeSettings.nodeClassNames, classes, 'node')

  if (isMounted) {
    redraw()
  }
}, { immediate: true })

watch([leftName, rightName, valueName, parentName], () => redraw())

onMounted(() => {
  isMounted = true
  // selection was empty when component was created, since template was not inserted yet
  svg.value = select(`#${HTML.ids.treeSvg}`)
  viewZoom.attach(svg.value.node() as SVGSVGElement)

  viewZoom.observeViewport(document.getElementById(HTML.ids.parentDiv)!, () => LAYOUT.svgWidth)
  // delete old visualization
  deleteViz()
  redraw()
  // TODO: find out why second redraw is needed (tree is not drawn otherwise)
  redraw()
})

onUnmounted(() => {
  isMounted = false
  viewZoom.detach()
})
</script>

<style scoped>
  :deep(text) {
    font-size: x-small;
    text-anchor: middle;
    alignment-baseline:  middle;
  }

  :deep(line), :deep(rect) {
    stroke: black;
    fill: none;
    stroke-linecap: round;
  }

  :deep(.pointer-text div) {
    text-align: right;
    font-size: var(--pointer-font-size);
    direction: rtl;
  }

  :deep(.text-group div) {
    text-align: center;
    font-size: var(--cell-font-size);
  }

  :deep(.text-group div), :deep(.pointer-text div) {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :deep(.changed line), :deep(.changed) {
    color: red;
    stroke: red;
    fill: red;
    font-weight: normal;
  }

  :deep(.changed text) {
    stroke: none;
  }

  :deep(.changed rect) {
    stroke: red;
  }

  :deep(.pointer-name) {
    font-family: var(--pointer-name-font-family);
  }

  :deep(.field-text) {
    font-family: var(--cell-name-font-family);
    font-weight: var(--cell-name-font-weight);
  }

  :deep(.value-text) {
    font-family: var(--cell-value-font-family);
    font-weight: var(--cell-value-font-weight);
  }

  #tree-div {
    position: relative;
    height: 100%;
  }

  #tree-field-not-found {
    transform: translateX(35px);
  }

  #tree-svg {
    min-width: 100%;
    position: absolute;
  }

  .text-input {
    width: 100%;
  }

  :deep(.highlighted), :deep(.highlighted-ref rect) {
    fill: var(--jw-highlight-background);
  }

  :deep(rect.hovered), :deep(.hovered-ref rect) {
    fill: var(--jw-hovered-background);
  }

  :deep(.highlighted-pointer), :deep(.highlighted-pointer line) {
    stroke: var(--jw-highlight-edge);
    color: var(--jw-highlight-edge);
  }

  /* The pointer of a hovered variable or field stays orange, also when it is highlighted for another reason. */
  :deep(.hovered-pointer), :deep(.hovered-pointer line) {
    stroke: var(--jw-hovered-edge);
    color: var(--jw-hovered-edge);
  }
</style>
