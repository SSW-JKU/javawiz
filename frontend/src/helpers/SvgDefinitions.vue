<template>
  <defs>
    <marker
      id="arrow"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="7"
      orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" />
    </marker>
    <marker
      id="arrowRed"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="7"
      orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="red" />
    </marker>
    <marker
      id="arrowHovered"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="7"
      orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" :fill="colors.hoveredEdge" />
    </marker>
    <marker
      id="arrowHighlighted"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="7"
      orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" :fill="colors.highlightEdge" />
    </marker>
    <polygon id="triangle" points="-3,-6 0,0 3,-6" style="stroke: none" />
    <marker
      id="dot"
      viewBox="0 0 9 9"
      refX="4.5"
      refY="4.5"
      markerWidth="4.5"
      markerHeight="4.5"
      orient="auto-start-reverse">
      <circle cx="4.5" cy="4.5" r="4.5" fill="black" />
    </marker>
    <marker
      id="dotRed"
      viewBox="0 0 9 9"
      refX="4.5"
      refY="4.5"
      markerWidth="4.5"
      markerHeight="4.5"
      orient="auto-start-reverse">
      <circle cx="4.5" cy="4.5" r="4.5" fill="red" />
    </marker>
    <marker
      id="arrowThin"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="9"
      orient="auto-start-reverse"
      stroke="black">
      <path d="M 0 0 L 10 5 L 0 10" fill-opacity="0" />
    </marker>
    <marker
      id="arrowThinHovered"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="9"
      orient="auto-start-reverse"
      :stroke="colors.hoveredEdge">
      <path d="M 0 0 L 10 5 L 0 10" fill-opacity="0" />
    </marker>
    <marker
      id="arrowThinHighlighted"
      viewBox="0 0 10 10"
      refX="9.5"
      refY="5"
      markerWidth="9"
      markerHeight="9"
      orient="auto-start-reverse"
      :stroke="colors.highlightEdge">
      <path d="M 0 0 L 10 5 L 0 10" fill-opacity="0" />
    </marker>
    <marker
      id="dotHovered"
      viewBox="0 0 9 9"
      refX="4.5"
      refY="4.5"
      markerWidth="4.5"
      markerHeight="4.5"
      orient="auto-start-reverse">
      <circle cx="4.5" cy="4.5" r="4.5" :fill="colors.hoveredEdge" />
    </marker>
    <marker
      id="dotHighlighted"
      viewBox="0 0 9 9"
      refX="4.5"
      refY="4.5"
      markerWidth="4.5"
      markerHeight="4.5"
      orient="auto-start-reverse">
      <circle cx="4.5" cy="4.5" r="4.5" :fill="colors.highlightEdge" />
    </marker>
  </defs>
</template>

<script setup lang="ts">
import { colors } from '@/helpers/colors'
</script>
