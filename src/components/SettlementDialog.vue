<script setup lang="ts">
import { ref, watch } from 'vue';
import { ArrowRight, Check } from 'lucide-vue-next';
import type { DespesasApi, PairBalance, Snapshot } from '../shared/model';
import AppDialog from './AppDialog.vue';
import { parseBrlCents } from '../domain/money';
const props = defineProps<{ api: DespesasApi; pair: PairBalance; snapshot: Snapshot }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const amount = ref((props.pair.amountCents / 100).toFixed(2).replace('.', ',')), date = ref(props.snapshot.today), key = ref(crypto.randomUUID()), busy = ref(false), error = ref('');
watch([amount, date], () => { key.value = crypto.randomUUID(); error.value = ''; });
const name = (id: string) => props.snapshot.people.find(p => p.id === id)?.name ?? id;
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100);
async function save() { busy.value = true; error.value = ''; try { await props.api.recordSettlement({ key: key.value, fromId: props.pair.fromId, toId: props.pair.toId, groupId: props.pair.groupId, amountCents: parseBrlCents(amount.value), date: date.value }); emit('saved'); } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Não foi possível salvar o acerto.'; } finally { busy.value = false; } }
</script>
<template><AppDialog title="Registrar acerto" subtitle="Registre um pagamento que já aconteceu fora do Despesas." :busy="busy" @close="emit('close')"><form class="dialog-body" @submit.prevent="save"><div class="settlement-direction"><strong>{{ name(pair.fromId) }}</strong><ArrowRight :size="20" /><strong>{{ name(pair.toId) }}</strong></div><p class="muted">{{ snapshot.groups.find(g => g.id === pair.groupId)?.name ?? 'Entre pessoas' }} · pendência de {{ money(pair.amountCents) }}</p><div class="form-row"><label class="field"><span>Valor do acerto <small>R$</small></span><input v-model="amount" inputmode="decimal" required pattern="[0-9.]+(,[0-9]{1,2})?" /></label><label class="field"><span>Data do pagamento</span><input v-model="date" type="date" required /></label></div><p class="muted">Um acerto reduz a pendência e não aumenta o total de gastos. Pagamentos parciais são permitidos.</p><p v-if="error" role="alert" class="error-message">{{ error }}</p><footer class="dialog-footer"><button class="button secondary" type="button" :disabled="busy" @click="emit('close')">Voltar</button><button class="button primary" :disabled="busy"><Check :size="17" />{{ busy ? 'Salvando…' : 'Confirmar acerto' }}</button></footer></form></AppDialog></template>
