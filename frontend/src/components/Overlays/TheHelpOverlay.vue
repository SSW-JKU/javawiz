<template>
  <Overlay :show="overlayStore.showHelp" title="Guide" @close-dialog="hide">
    <p class="help-title">
      Controls
    </p>
    Please note that shortcuts only work if the JavaWiz panel is focused (= you clicked somewhere on the panel).
    <ul>
      <li>
        Left arrow <kbd>←</kbd>: Go back a single step.
      </li>
      <li>
        Right arrow <kbd>→</kbd>: "Step Over" current statement.
      </li>
      <li>
        Down arrow <kbd>↓</kbd>: "Step Into". In comparison to "Step Over", "Step Into" enters methods written by the user, while "Step Over" executes the
        whole method at once.
      </li>
      <li>
        Up arrow <kbd>↑</kbd>: "Step Out" of current method. Continues the program until the current method is left.
      </li>
    </ul>

    <div class="divider" />

    <p class="help-title">
      Tools
    </p>
    The selection buttons in the panels reveal JavaWiz's ten visualization views:
    Flowchart View, Memory View, Tabular View, Array View, List View, Tree View, Sequence Diagram View,
    Input View, Stream View, and Event History View.<br>
    The Event History View lists calls and assignments across the complete execution trace. It can filter or search
    those entries and jump directly to matching program states.<br>
    <!-- TODO Add screenshot here -->
    To close a tool, press ❌.<br>
    Some tools are customizable. Change their settings by pressing ⚙.<br>
    Settings for all of JavaWiz, such as what hovering highlights, open with the Settings button in the top bar.

    <div class="divider" />

    <p class="help-title">
      Status view
    </p>
    The status view is revealed after the program starts.<br>
    <span class="state-text-help">
      <img class="state-icon" src="../../assets/icons/status/live.svg" alt="Live icon">
      Live
    </span>
    means that the program is currently running.<br>
    Moving backwards you switch into
    <span class="state-text-help">
      <img class="state-icon" src="../../assets/icons/status/replay.svg" alt="Replay icon">
      Replay
    </span>
    mode where you can re-visit all steps taken by the program.
    <div class="divider" />
  </Overlay>
</template>

<script setup lang="ts">
import Overlay from '@/components/Overlays/Overlay.vue'
import { useOverlayStore } from '@/store/OverlayStore'

/**
 * Overlay containing descriptions of the JavaWiz functionality.
 * Hidden/shown via a flag in the store
 */
const overlayStore= useOverlayStore()

function hide () {
  overlayStore.showHelp = false
}
</script>

<style scoped>

.state-text-help {
  color: black;
  font-size: 0.8rem;
  font-weight: bold;
}

.help-title {
  font-weight: bold;
  font-size: 1rem;
  margin-top: 10px;
  margin-bottom: 5px;
}

kbd {
  color: black;
  padding: 1px 2px 0;
  border-radius: 3px;
  border: 1px solid black;
  background-color: white;
}
</style>
