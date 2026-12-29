<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { Copy, Minus, ReceiptText, Square, X } from 'lucide-vue-next';
import { APP_NAME, type DesktopWindowApi } from '../shared/model';

const controls: DesktopWindowApi | undefined = window.despesasWindow;
const maximized = ref(false), pending = ref(false), error = ref('');
const titlebarTarget = ref<HTMLElement>(document.body);
let observer: MutationObserver | undefined;
let stopListening: (() => void) | undefined;
let stateRevision = 0;
let dialogSequence = 0;
const dialogOrder = new WeakMap<HTMLDialogElement, number>();

function receiveState(state: { maximized: boolean }) {
  stateRevision++;
  maximized.value = state.maximized;
}

// A modal dialog makes the rest of the document inert. Keep the window controls
// inside the active modal's top layer while retaining their viewport position.
function findTitlebarTarget(records: MutationRecord[] = []) {
  for (const record of records) {
    if (record.type === 'attributes' && record.target instanceof HTMLDialogElement && record.target.matches(':modal')) {
      dialogOrder.set(record.target, ++dialogSequence);
    }
  }
  const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal'));
  const focused = document.activeElement?.closest<HTMLDialogElement>('dialog:modal');
  const latest = dialogs.reduce<HTMLDialogElement | undefined>((current, candidate) => !current || (dialogOrder.get(candidate) ?? 0) > (dialogOrder.get(current) ?? 0) ? candidate : current, undefined);
  titlebarTarget.value = focused ?? latest ?? document.body;
}
const onFocusChange = () => findTitlebarTarget();

async function control(action: 'minimize' | 'toggleMaximize' | 'close') {
  if (!controls || pending.value) return;
  pending.value = true;
  error.value = '';
  try {
    if (action === 'toggleMaximize') {
      const revision = stateRevision;
      const state = await controls.toggleMaximize();
      if (revision === stateRevision) receiveState(state);
    } else await controls[action]();
  } catch {
    error.value = 'Não foi possível controlar a janela. Tente novamente.';
  } finally {
    pending.value = false;
  }
}

onMounted(async () => {
  if (!controls) return;
  observer = new MutationObserver(findTitlebarTarget);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  document.addEventListener('focusin', onFocusChange);
  findTitlebarTarget();
  try {
    stopListening = controls.onStateChange(receiveState);
    const revision = stateRevision;
    const state = await controls.getState();
    if (revision === stateRevision) receiveState(state);
  } catch {
    error.value = 'Não foi possível verificar a janela. Os controles continuam disponíveis.';
  }
});

onUnmounted(() => {
  observer?.disconnect();
  document.removeEventListener('focusin', onFocusChange);
  try { stopListening?.(); } catch { /* A closing window can already have disposed its bridge. */ }
});
</script>

<template>
  <Teleport v-if="controls" :to="titlebarTarget">
    <header class="desktop-titlebar" aria-label="Barra da janela">
      <div class="desktop-titlebar-brand" aria-hidden="true"><ReceiptText :size="14" :stroke-width="1.7" /><span>{{ APP_NAME }}</span></div>
      <span v-if="error" class="desktop-titlebar-error" role="status" :title="error">{{ error }}</span>
      <div class="desktop-window-controls" role="group" aria-label="Controles da janela">
        <button type="button" class="desktop-window-button" aria-label="Minimizar janela" title="Minimizar janela" :disabled="pending" @click="control('minimize')"><Minus :size="15" :stroke-width="1.5" /></button>
        <button type="button" class="desktop-window-button" :aria-label="maximized ? 'Restaurar janela' : 'Maximizar janela'" :title="maximized ? 'Restaurar janela' : 'Maximizar janela'" :disabled="pending" @click="control('toggleMaximize')"><component :is="maximized ? Copy : Square" :size="13" :stroke-width="1.5" /></button>
        <button type="button" class="desktop-window-button desktop-window-close" aria-label="Fechar janela" title="Fechar janela" :disabled="pending" @click="control('close')"><X :size="16" :stroke-width="1.5" /></button>
      </div>
    </header>
  </Teleport>
</template>
