<template>
  <!-- The browser closes a modal dialog on Escape by itself. Reporting that close keeps the store flag that
       controls this overlay in sync, so the overlay's button opens it again with one click. -->
  <dialog ref="dialog" @close="() => emit('closeDialog')">
    <div class="header">
      <img class="wizard-img" src="../../assets/icons/wizard.svg" alt="Image of Wizard">
      <span class="title">{{ title }}</span>
      <button class="close-button" @click="() => emit('closeDialog')">
        <span>&times;</span>
      </button>
    </div>
    <div class="divider" />
    <div class="content">
      <slot />
    </div>
  </dialog>
</template>

<script setup lang = "ts">
import { onMounted, ref, watch } from 'vue'

const props= defineProps<{ show: boolean, title: string }>()
const emit = defineEmits<{ closeDialog: [] }>()

const dialog = ref<InstanceType<typeof HTMLDialogElement> | null>(null)

/** Synchronizes the native dialog with the reactive visibility prop. */
function syncDialogVisibility () {
  if (props.show) {
    dialog.value?.showModal()
  } else {
    dialog.value?.close()
  }
}

watch(() => props.show, syncDialogVisibility)
onMounted(syncDialogVisibility)
</script>

<style scoped>

dialog {
  font-size: 0.9rem;
}

.header {
  padding-left: 50px;
  padding-right: 50px;
  padding-top: 20px;
  display: flex;
  gap: 10px;
  align-items: center;
}

.title {
  font-family: "Unica One", "cursive";
  font-size: 2.5rem;
  text-transform: uppercase;
}

.content {
  overflow: auto;
  max-height: 80vh;
  margin-top: 4px;
  padding: 0px 25px;
}

.wizard-img {
  width: 50px;
  height: 50px;
  margin-right: auto;
}

.close-button {
  background-color: transparent;
  border: none;
  font-size: 2rem;
  margin-left: auto;
  transition: 0.2s;
}

.close-button:hover {
  transform: scale(1.25);
}

</style>
