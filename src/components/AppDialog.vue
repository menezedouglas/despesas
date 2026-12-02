<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { X } from 'lucide-vue-next';
const props = withDefaults(defineProps<{ title: string; subtitle?: string; wide?: boolean; busy?: boolean }>(), { wide: false, busy: false });
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const titleId = useId();
let previousFocus: HTMLElement | null = null;
function close(event?: Event) { event?.preventDefault(); if (!props.busy) emit('close'); }
onMounted(async () => {
  previousFocus = document.activeElement as HTMLElement;
  dialog.value?.showModal();
  await nextTick();
  const target = dialog.value?.querySelector('[autofocus]') ?? dialog.value?.querySelector('input:not([type="checkbox"]),select,textarea') ?? dialog.value?.querySelector('button');
  (target as HTMLElement | null)?.focus();
});
onBeforeUnmount(() => { dialog.value?.close(); if (previousFocus?.isConnected) previousFocus.focus(); });
</script>
<template>
  <dialog ref="dialog" :class="['dialog', { wide }]" :aria-labelledby="titleId" @cancel="close" @click="event => { if (event.target === dialog) close(); }">
    <header class="dialog-header"><div><h2 :id="titleId">{{ title }}</h2><p v-if="subtitle" class="muted">{{ subtitle }}</p></div><button type="button" class="icon-button" aria-label="Fechar diálogo" :disabled="busy" @click="close"><X :size="19" /></button></header>
    <slot />
  </dialog>
</template>
