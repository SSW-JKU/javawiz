<template>
  <Overlay :show="overlayStore.showSettings" title="Settings" @close-dialog="() => overlayStore.closeSettings()">
    <p class="settings-title">
      Hover Settings
    </p>
    Choose what JavaWiz highlights when you point at something. These settings apply to every view.
    <!-- Hover settings add their controls here, bound to fields of settingsStore.hover. -->
    <fieldset class="setting">
      <legend>Which things should highlight referenced objects?</legend>
      <!-- Several checkboxes bound to one array: Vue adds a checkbox's value to the array when it is checked and removes it when unchecked. -->
      <label>
        <input v-model="settingsStore.hover.referenceHighlightSources" type="checkbox" value="variables">
        Variables and Fields
      </label>
      <label>
        <input v-model="settingsStore.hover.referenceHighlightSources" type="checkbox" value="objects">
        Objects
      </label>
      <label>
        <input v-model="settingsStore.hover.referenceHighlightSources" type="checkbox" value="methods">
        Methods
      </label>
      <label>
        <input v-model="settingsStore.hover.referenceHighlightSources" type="checkbox" value="classes">
        Static Classes
      </label>
    </fieldset>
    <fieldset class="setting">
      <legend>Which referenced objects should be highlighted?</legend>
      <label>
        <input v-model="settingsStore.hover.referencedObjectScope" type="radio" value="direct">
        Directly Pointed
      </label>
      <label>
        <input v-model="settingsStore.hover.referencedObjectScope" type="radio" value="transitive">
        Transitive
      </label>
    </fieldset>
    <fieldset class="setting">
      <legend>What should be highlighted?</legend>
      <label>
        <input v-model="settingsStore.hover.referencedObjectExtent" type="radio" value="header">
        Header
      </label>
      <label>
        <input v-model="settingsStore.hover.referencedObjectExtent" type="radio" value="fullObject">
        Full Object
      </label>
    </fieldset>
  </Overlay>
</template>

<script setup lang="ts">
import Overlay from '@/components/Overlays/Overlay.vue'
import { useOverlayStore } from '@/store/OverlayStore'
import { useSettingsStore } from '@/store/SettingsStore'

/**
 * Overlay with the settings that apply to all of JavaWiz, opened with the Settings button in the top bar.
 * The values live in the settings store, which saves them; this overlay only shows the controls.
 */
const overlayStore = useOverlayStore()
const settingsStore = useSettingsStore()
</script>

<style scoped>
.settings-title {
  font-weight: bold;
  font-size: 1rem;
  margin-top: 10px;
  margin-bottom: 5px;
}

.setting {
  border: none;
  margin: 10px 0 0;
  padding: 0;
}

.setting legend {
  font-weight: bold;
  padding: 0;
  margin-bottom: 4px;
}

.setting label {
  display: block;
  margin-left: 16px;
}
</style>
