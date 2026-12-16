<template>
  <div>
    <div class="settings" min-width="400px">
      <p class="settings-header">
        Methods
      </p>
      <input
        id="method-auto-inline"
        v-model="flowchart.autoInline"
        type="checkbox"
        name="method-auto-inline"
        style="margin: 4px;">
      <label for="method-auto-inline" class="no-break">Auto inline methods</label>

      <p class="settings-header">
        Statements
      </p>
      <input
        id="stmt-use-width-limit"
        v-model="flowchart.useWidthLimit"
        type="checkbox"
        name="stmt-use-width-limit"
        style="margin: 4px;">
      <label for="stmt-use-width-limit" class="no-break">Use width limit</label>
      <div v-if="flowchart.useWidthLimit">
        <input id="stmt-width-limit" v-model="flowchart.widthLimit" type="number">
        <label for="stmt-width-limit" />
      </div>

      <p class="settings-header">
        Focus
      </p>
      <p class="no-break">
        <input
          id="stmt-follow-active"
          v-model="flowchart.followActive"
          type="checkbox"
          name="stmt-follow-active"
          style="margin: 4px;">
        <label for="stmt-follow-active" class="no-break">Follow active Statement</label>
      </p>

      <p class="settings-header">
        Values
      </p>
      <input
        id="show-values"
        v-model="flowchart.showValues"
        type="checkbox"
        name="show-values"
        style="margin: 4px;">
      <label for="show-values" class="no-break">Show variable values</label>

      <p class="settings-header">
        If statement
      </p>

      <div style="display: inline; justify-content: space-evenly;">
        <div class="if-statement-selection" :class="{active: !flowchart.trueCaseLeft}" @click="flowchart.trueCaseLeft = false">
          <div style="display: flex;">
            <div class="if-condition-left" />
            <div class="if-condition" />
            <div class="if-condition-right" />
          </div>
          <div style="display: flex; gap: 4px;">
            <div class="boolean">
              false
            </div>
            <div class="boolean">
              true
            </div>
          </div>
        </div>
        <div class="if-statement-selection" :class="{active: flowchart.trueCaseLeft}" @click="flowchart.trueCaseLeft = true">
          <div style="display: flex;">
            <div class="if-condition-left" />
            <div class="if-condition" />
            <div class="if-condition-right" />
          </div>
          <div style="display: flex; gap: 4px;">
            <div class="boolean">
              true
            </div>
            <div class="boolean">
              false
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSettingsStore } from '@/store/SettingsStore'

const emit = defineEmits<{
  /** A setting changed; the Flowchart View draws itself again. */
  'update': []
}>()

// The controls change the saved settings directly; the Flowchart View and its layout code read them from there.
const { flowchart } = storeToRefs(useSettingsStore())
watch(flowchart, () => emit('update'), { deep: true })
</script>

<style scoped>

.if-statement-selection {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    padding: 8px;
}

.if-statement-selection.active{
    border: 2px dashed black;
    border-radius: 4px;
}

.if-statement-selection:hover{
    box-shadow: var(--jw-soft-shadow) 0px 8px 24px;
}

.if-statement-selection .boolean{
    border: 1px solid var(--jw-action-blue);
    color: var(--jw-action-blue);
    border-radius: 3px;
    height: 64px;
    width: 64px;
    display: flex;
    justify-content: center;
    align-items: center;
}

.settings-header {
  font-weight: bold;
  font-size:small;
}
.if-condition{
    height: 20px;
    width: 20px;
    rotate: 45deg;
    border: 2px solid black;
}
.if-condition-left {
    border-left: 2px solid black;
    border-top: 2px solid black;
    height: 10px;
    width: 10px;
    margin-top: 10px;
}
.if-condition-right {
    border-right: 2px solid black;
    border-top: 2px solid black;
    height: 10px;
    width: 10px;
    margin-top: 10px;
}
</style>
