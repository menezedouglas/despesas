<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, Landmark, Wallet } from 'lucide-vue-next';
import type { BankAccount, DespesasApi, Snapshot } from '../shared/model';
import { accountKind } from '../domain/banking';
import AppDialog from './AppDialog.vue';
const props = defineProps<{ api: DespesasApi; account: BankAccount; snapshot: Snapshot }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const defaultPersonId = ref(props.account.defaultPersonId ?? '');
const paymentAccountId = ref(props.account.paymentAccountId ?? '');
const busy = ref(false), error = ref('');
const isCard = computed(() => accountKind(props.account) === 'card');
const people = computed(() => props.snapshot.people.filter(person => !person.archived || person.id === props.account.defaultPersonId));
const paymentAccounts = computed(() => props.snapshot.accounts.filter(account => accountKind(account) === 'bank'));
async function save() {
  busy.value = true; error.value = '';
  try { await props.api.saveAccountSettings({ accountId: props.account.id, defaultPersonId: defaultPersonId.value || null, paymentAccountId: isCard.value ? paymentAccountId.value || null : null }); emit('saved'); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : 'Não foi possível salvar os vínculos. Tente novamente.'; }
  finally { busy.value = false; }
}
</script>
<template>
  <AppDialog title="Organizar conta" :subtitle="account.name" :busy="busy" @close="emit('close')">
    <form class="dialog-body" @submit.prevent="save">
      <div class="source-account-callout"><component :is="isCard ? Wallet : Landmark" :size="21" /><div><strong>{{ isCard ? 'Cartão de crédito' : accountKind(account) === 'bank' ? 'Conta bancária' : 'Outra conta' }}</strong><small>{{ account.name }} · {{ account.currency }}</small></div></div>
      <label class="field"><span>Responsável padrão pelas despesas</span><select v-model="defaultPersonId" aria-label="Responsável padrão pelas despesas"><option value="">Definir em cada despesa</option><option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}</option></select><small>A pessoa será sugerida no rateio. Você pode trocar os participantes e os valores antes de confirmar cada despesa.</small></label>
      <label v-if="isCard" class="field"><span>Conta de pagamento das faturas</span><select v-model="paymentAccountId" aria-label="Conta de pagamento das faturas"><option value="">Escolher depois</option><option v-for="account in paymentAccounts" :key="account.id" :value="account.id">{{ account.name }} · {{ account.currency }}</option></select><small>As faturas continuam pertencendo a este cartão. O vínculo apenas identifica a conta usada para pagá-las.</small></label>
      <p class="muted">Esses vínculos ficam neste computador. Eles não iniciam pagamentos nem confirmam despesas automaticamente.</p>
      <p v-if="error" role="alert" class="error-message">{{ error }}</p>
      <footer class="dialog-footer"><button type="button" class="button secondary" :disabled="busy" @click="emit('close')">Voltar</button><button class="button primary" :disabled="busy"><Check :size="17" />{{ busy ? 'Salvando…' : 'Salvar vínculos' }}</button></footer>
    </form>
  </AppDialog>
</template>
