<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { CalendarDays, Download } from 'lucide-vue-next';
import { addCalendarDays, isCalendarDate } from '../domain/dates';
import AppDialog from './AppDialog.vue';
const props = withDefaults(defineProps<{ month: string; today: string; busy?: boolean; apiError?: string }>(), { busy: false, apiError: '' });
const emit = defineEmits<{ close: []; confirm: [period: { dateFrom: string; dateTo: string }] }>();
function monthRange(month: string) {
  const normalized = /^\d{4}-\d{2}$/.test(month) ? month : props.today.slice(0, 7);
  const [year, monthNumber] = normalized.split('-').map(Number);
  return { dateFrom: normalized + '-01', dateTo: normalized + '-' + String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, '0') };
}
const period = reactive(monthRange(props.month));
const error = ref('');
const dayCount = computed(() => isCalendarDate(period.dateFrom) && isCalendarDate(period.dateTo) ? Math.round((Date.parse(period.dateTo + 'T12:00:00Z') - Date.parse(period.dateFrom + 'T12:00:00Z')) / 86400000) + 1 : 0);
function preset(kind: 'selected' | 'current' | 'recent') {
  Object.assign(period, kind === 'recent' ? { dateFrom: addCalendarDays(props.today, -29), dateTo: props.today } : monthRange(kind === 'selected' ? props.month : props.today.slice(0, 7)));
  error.value = '';
}
function submit() {
  error.value = '';
  if (!isCalendarDate(period.dateFrom) || !isCalendarDate(period.dateTo) || period.dateFrom > period.dateTo) { error.value = 'Informe um período válido, com a data inicial anterior ou igual à data final.'; return; }
  emit('confirm', { ...period });
}
</script>
<template>
  <AppDialog title="Qual período deseja importar?" subtitle="Escolha as datas antes de consultar o extrato." :busy="busy" @close="emit('close')">
    <form class="dialog-body" @submit.prevent="submit">
      <div class="callout"><CalendarDays :size="20" /><span>As movimentações das contas selecionadas serão consultadas para o período confirmado. O histórico já importado será preservado.</span></div>
      <div class="period-presets"><button type="button" class="button secondary compact" :disabled="busy" @click="preset('selected')">Mês selecionado</button><button type="button" class="button secondary compact" :disabled="busy" @click="preset('current')">Este mês</button><button type="button" class="button secondary compact" :disabled="busy" @click="preset('recent')">Últimos 30 dias</button></div>
      <div class="form-row"><label class="field"><span>Data inicial</span><input v-model="period.dateFrom" type="date" required autofocus :disabled="busy" :max="period.dateTo || undefined" /></label><label class="field"><span>Data final</span><input v-model="period.dateTo" type="date" required :disabled="busy" :min="period.dateFrom || undefined" /></label></div>
      <p v-if="dayCount > 0" class="muted">{{ dayCount }} dia(s), incluindo as duas datas.</p>
      <p class="muted">A consulta lê o que a Pluggy já disponibilizou. Uma movimentação só vira despesa compartilhada depois da sua revisão e confirmação.</p>
      <p v-if="error || apiError" role="alert" class="error-message">{{ error || apiError }}</p>
      <footer class="dialog-footer"><button class="button secondary" type="button" :disabled="busy" @click="emit('close')">Voltar</button><button class="button primary" type="submit" :disabled="busy"><Download :size="17" />{{ busy ? 'Importando…' : 'Importar período' }}</button></footer>
    </form>
  </AppDialog>
</template>
