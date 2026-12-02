<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { AlertCircle, ArrowLeft, Check, ChevronDown, Landmark, Plus, ReceiptText, Sparkles, Wallet } from 'lucide-vue-next';
import type { BankMovement, DespesasApi, Expense, ParsedDraft, Snapshot } from '../shared/model';
import { parseBrlCents, splitEqual } from '../domain/money';
import { accountKind } from '../domain/banking';
import AppDialog from './AppDialog.vue';
const props = defineProps<{ api: DespesasApi; snapshot: Snapshot; expense?: Expense; parsed?: ParsedDraft; movement?: BankMovement; initialGroupId?: string | null }>();
const emit = defineEmits<{ close: []; saved: []; addPerson: []; editGroup: [groupId: string] }>();
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100);
function formatAmount(value: number | null | undefined) { return value ? (value / 100).toFixed(2).replace('.', ',') : ''; }
function cents(value: string): number { if (/^0(?:,0{1,2})?$/.test(value.trim())) return 0; try { return parseBrlCents(value); } catch { return -1; } }
const linkedSource = props.movement ?? props.snapshot.movements.find(movement => movement.expenseId === props.expense?.id);
const initialAccount = props.snapshot.accounts.find(account => account.id === (linkedSource?.accountId ?? props.expense?.accountId));
const defaultPerson = props.snapshot.people.find(person => person.id === initialAccount?.defaultPersonId && !person.archived);
const draft = reactive({
  description: props.expense?.description ?? props.parsed?.description.value ?? props.movement?.description ?? '',
  date: props.expense?.date ?? props.parsed?.date.value ?? props.movement?.date ?? props.snapshot.today,
  amount: formatAmount(props.expense?.amountCents ?? props.parsed?.amountCents.value ?? (props.movement ? Math.abs(props.movement.amountCents) : null)),
  payerId: props.expense?.payerId ?? props.parsed?.payerId.value ?? (props.movement ? props.snapshot.ownerId : ''),
  groupId: props.expense?.groupId ?? props.initialGroupId ?? '',
  accountId: linkedSource?.accountId ?? props.expense?.accountId ?? '',
  participantIds: props.expense?.shares.map(s => s.personId) ?? props.parsed?.participantIds.value ?? (defaultPerson ? [defaultPerson.id] : []) as string[],
  splitMode: props.expense || props.movement ? 'individual' : 'equal',
  individual: Object.fromEntries((props.expense?.shares ?? []).map(s => [s.personId, formatAmount(s.amountCents)])) as Record<string, string>,
  category: props.expense?.category ?? '', note: props.expense?.note ?? ''
});
const compact = ref(!!props.parsed?.ready);
const sourceAccount = computed(() => props.snapshot.accounts.find(account => account.id === draft.accountId));
const sourceBill = computed(() => props.snapshot.bills?.find(bill => bill.id === linkedSource?.billId));
const busy = ref(false), error = ref(''), showOptional = ref(false);
const formElement = ref<HTMLFormElement>();
const key = ref(crypto.randomUUID());
watch(draft, () => { key.value = crypto.randomUUID(); error.value = ''; }, { deep: true });
const eligible = computed(() => {
  const group = props.snapshot.groups.find(g => g.id === draft.groupId);
  return props.snapshot.people.filter(p => (!p.archived && (!group || group.memberIds.includes(p.id))) || (props.expense && (p.id === props.expense.payerId || props.expense.shares.some(s => s.personId === p.id))));
});
watch(() => draft.groupId, () => {
  const ids = new Set(eligible.value.map(p => p.id));
  draft.participantIds = draft.participantIds.filter(id => ids.has(id));
  if (!ids.has(draft.payerId)) draft.payerId = '';
});
watch(() => draft.accountId, () => {
  if (draft.participantIds.length) return;
  const person = eligible.value.find(person => person.id === sourceAccount.value?.defaultPersonId && !person.archived);
  if (person) draft.participantIds = [person.id];
});
const totalCents = computed(() => cents(draft.amount));
const shares = computed(() => {
  if (!draft.participantIds.length || totalCents.value <= 0) return [];
  try { return draft.participantIds.length === 1 || draft.splitMode === 'equal' ? splitEqual(totalCents.value, draft.participantIds) : draft.participantIds.map(personId => ({ personId, amountCents: draft.individual[personId]?.trim() ? cents(draft.individual[personId]) : 0 })); } catch { return []; }
});
const allocated = computed(() => shares.value.reduce((sum, s) => sum + s.amountCents, 0));
const remaining = computed(() => totalCents.value - allocated.value);
const splitBalanceLabel = computed(() => remaining.value > 0 ? `Faltam ${money(remaining.value)}` : remaining.value < 0 ? `Excedem ${money(-remaining.value)}` : `${draft.participantIds.length} participante(s) · ${money(allocated.value)}`);
const isAutomatic = computed(() => !!props.parsed && !props.expense);
const missing = computed(() => !draft.description.trim() ? 'description' : totalCents.value <= 0 ? 'amount' : !draft.date ? 'date' : !draft.payerId ? 'payer' : !draft.participantIds.length ? 'participants' : '');
const name = (id: string) => props.snapshot.people.find(p => p.id === id)?.name ?? id;
watch(() => eligible.value.map(p => p.id).join('|'), () => { const ids = new Set(eligible.value.map(p => p.id)); draft.participantIds = draft.participantIds.filter(id => ids.has(id)); if (!ids.has(draft.payerId)) draft.payerId = ''; });
function selectAll() { draft.participantIds = draft.participantIds.length === eligible.value.length ? [] : eligible.value.map(p => p.id); }
async function focusPending() { await nextTick(); const selector = missing.value ? `[data-field="${missing.value}"] input,[data-field="${missing.value}"] select` : 'input'; (formElement.value?.querySelector(selector) as HTMLElement | null)?.focus(); }
async function edit() { compact.value = false; await focusPending(); }
onMounted(async () => { if (!compact.value) await focusPending(); });
async function submit() {
  error.value = '';
  if (missing.value) { await edit(); error.value = 'Complete os campos destacados antes de registrar.'; return; }
  if (shares.value.some(share => share.amountCents < 0)) { error.value = 'Informe valores individuais válidos para as pessoas selecionadas.'; return; }
  if (remaining.value !== 0) { error.value = 'A soma das parcelas precisa ser igual ao total da despesa.'; return; }
  busy.value = true;
  try {
    await props.api.saveExpense({ key: key.value, ...(props.expense ? { id: props.expense.id, expectedVersion: props.expense.version } : {}), description: draft.description.trim(), date: draft.date, amountCents: totalCents.value, payerId: draft.payerId, groupId: draft.groupId || null, accountId: draft.accountId || null, shares: shares.value, category: draft.category, note: draft.note, method: props.expense?.method ?? (props.movement ? 'imported' : props.parsed ? 'interpreted' : 'manual'), sourceText: props.expense?.sourceText ?? props.parsed?.text ?? '', parserVersion: props.expense?.parserVersion ?? props.parsed?.parserVersion ?? '', ...(props.movement ? { movementId: props.movement.id } : {}) });
    emit('saved');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : 'Não foi possível salvar. Seu rascunho continua aqui.'; }
  finally { busy.value = false; }
}
</script>
<template>
  <AppDialog :title="expense ? 'Editar despesa' : compact ? 'Confira a despesa' : 'Nova despesa'" :subtitle="expense ? 'As alterações ficam no histórico.' : 'Um gasto já pago, com as responsabilidades bem definidas.'" :busy="busy" wide @close="emit('close')">
    <form ref="formElement" @submit.prevent="submit" class="dialog-body" :inert="busy">
      <div v-if="parsed" class="source-phrase"><Sparkles :size="17" /><span>{{ parsed.text }}</span></div>
      <div v-if="parsed?.questions.length && !compact" class="callout"><AlertCircle :size="17" /><div><strong>Vamos completar os detalhes</strong><p v-for="question in parsed.questions" :key="question">{{ question }}</p></div></div>
      <div v-if="movement" class="callout"><ReceiptText :size="17" /><span>Movimento de {{ money(movement.amountCents) }}. Confirme as pessoas e informe a parte de cada uma. A divisão igual é opcional.</span></div>
      <div v-if="sourceAccount" class="source-account-callout"><component :is="accountKind(sourceAccount) === 'card' ? Wallet : Landmark" :size="21" /><div><strong>{{ sourceAccount.name }}</strong><small>{{ accountKind(sourceAccount) === 'card' ? 'Cartão de crédito' : 'Conta bancária' }} · {{ sourceAccount.currency }}<template v-if="sourceBill"> · Fatura com vencimento em {{ new Date(sourceBill.dueDate + 'T12:00:00').toLocaleDateString('pt-BR') }}</template></small><small v-if="defaultPerson && !expense">Responsável sugerido: {{ defaultPerson.name }}. Confira a parte de cada pessoa.</small></div></div>
      <div v-if="compact" class="review-summary">
        <div class="review-icon"><ReceiptText :size="28" /></div><h3>{{ draft.description }}</h3><strong class="review-total">{{ money(totalCents) }}</strong>
        <dl><div><dt>Data</dt><dd>{{ new Date(draft.date + 'T12:00:00').toLocaleDateString('pt-BR') }}</dd></div><div><dt>Quem pagou</dt><dd>{{ name(draft.payerId) }}</dd></div><div><dt>Contexto</dt><dd>{{ snapshot.groups.find(g => g.id === draft.groupId)?.name ?? 'Entre pessoas' }}</dd></div></dl>
        <div class="review-shares"><div v-for="share in shares" :key="share.personId"><span>{{ name(share.personId) }}</span><strong>{{ money(share.amountCents) }}</strong></div></div>
        <button class="text-button" type="button" @click="edit"><ArrowLeft :size="15" /> Ajustar os detalhes</button>
      </div>
      <template v-else>
        <label class="field" data-field="description" :class="{ pending: !draft.description }"><span>Descrição <small>obrigatório</small></span><input v-model="draft.description" maxlength="200" placeholder="Ex.: Jantar de sexta" required autofocus /></label>
        <div class="form-row"><label class="field" data-field="amount" :class="{ pending: totalCents <= 0 }"><span>Valor total <small>R$</small></span><input v-model="draft.amount" inputmode="decimal" placeholder="0,00" required pattern="[0-9.]+(,[0-9]{1,2})?" /></label><label class="field" data-field="date"><span>Data do gasto</span><input v-model="draft.date" type="date" required /></label></div>
        <label v-if="!linkedSource && !isAutomatic" class="field"><span>Conta ou cartão <small>opcional</small></span><select v-model="draft.accountId" aria-label="Conta ou cartão"><option value="">Sem conta informada</option><option v-for="account in snapshot.accounts" :key="account.id" :value="account.id">{{ account.name }} · {{ accountKind(account) === 'card' ? 'Cartão de crédito' : 'Conta bancária' }}</option></select></label>
        <div class="form-row"><label class="field"><span>Grupo ou contexto</span><select v-model="draft.groupId" aria-label="Grupo ou contexto"><option value="">Entre pessoas</option><option v-for="group in snapshot.groups.filter(g => !g.archived || g.id === expense?.groupId)" :key="group.id" :value="group.id">{{ group.name }}</option></select></label><label class="field" data-field="payer" :class="{ pending: !draft.payerId }"><span>Quem pagou?</span><select v-model="draft.payerId" aria-label="Quem pagou?" required><option value="" disabled>Escolha uma pessoa</option><option v-for="person in eligible" :key="person.id" :value="person.id">{{ person.name }}</option></select><small v-if="parsed?.payerId.status === 'suggested'">Sugestão da frase: confirme quem pagou.</small></label></div>
        <section class="split-section" data-field="participants"><div class="section-heading"><div><h3>Quem é responsável?</h3><p class="muted">O pagador também pode participar da divisão.</p></div><button class="text-button" type="button" @click="selectAll">{{ draft.participantIds.length === eligible.length && eligible.length ? 'Desmarcar' : 'Selecionar todos' }}</button></div>
          <div class="segmented"><button type="button" :class="{ active: draft.splitMode === 'equal' }" @click="draft.splitMode = 'equal'">Dividir igualmente</button><button type="button" :class="{ active: draft.splitMode === 'individual' }" @click="draft.splitMode = 'individual'">Valores individuais</button></div>
          <div v-if="!eligible.length" class="empty-small">{{ draft.groupId ? 'Este grupo ainda não tem membros. Edite o grupo ou escolha outro contexto.' : 'Cadastre uma pessoa para começar.' }}<button v-if="draft.groupId" type="button" class="text-button" @click="emit('editGroup', draft.groupId)">Editar membros do grupo</button></div>
          <div v-for="person in eligible" :key="person.id" class="split-person"><label><input v-model="draft.participantIds" type="checkbox" :value="person.id" /><span class="avatar small">{{ person.name.slice(0, 1) }}</span><span>{{ person.name }} <small v-if="person.archived">(arquivada)</small></span></label><input v-if="draft.splitMode === 'individual' && draft.participantIds.length > 1 && draft.participantIds.includes(person.id)" v-model="draft.individual[person.id]" class="individual-amount" inputmode="decimal" :aria-label="`Parcela de ${person.name}`" placeholder="0,00" /><strong v-else-if="draft.participantIds.includes(person.id)" class="amount">{{ money(shares.find(s => s.personId === person.id)?.amountCents ?? 0) }}</strong><span v-else class="muted">—</span></div>
          <div class="split-footer"><button type="button" class="text-button" @click="emit('addPerson')"><Plus :size="15" /> Cadastrar pessoa</button><button v-if="draft.groupId && eligible.length" type="button" class="text-button" @click="emit('editGroup', draft.groupId)">Editar membros</button><span v-if="draft.participantIds.length" :class="remaining ? 'negative' : 'muted'">{{ splitBalanceLabel }}</span></div>
        </section>
        <template v-if="!isAutomatic"><button class="text-button optional-toggle" type="button" :aria-expanded="showOptional" @click="showOptional = !showOptional"><ChevronDown :size="15" /> Categoria e observação <span class="muted">opcional</span></button><div v-if="showOptional" class="optional-fields"><label class="field"><span>Categoria</span><select v-model="draft.category" aria-label="Categoria"><option value="">Sem categoria</option><option>Alimentação</option><option>Mercado</option><option>Casa</option><option>Transporte</option><option>Lazer</option><option>Viagem</option><option>Outros</option></select></label><label class="field"><span>Observação</span><textarea v-model="draft.note" rows="2" maxlength="1000" placeholder="Algum detalhe que vale guardar?" /></label></div></template>
      </template>
      <p v-if="error" role="alert" class="error-message"><AlertCircle :size="17" />{{ error }}</p>
      <footer class="dialog-footer"><button class="button secondary" type="button" :disabled="busy" @click="emit('close')">Voltar</button><button class="button primary" type="submit" :disabled="busy"><Check :size="17" />{{ busy ? 'Salvando…' : expense ? 'Salvar alterações' : 'Registrar despesa' }}</button></footer>
    </form>
  </AppDialog>
</template>
