import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const output = resolve('test-results');
await mkdir(output, { recursive: true });
const accounts = [
  { id: 'account-bank', externalId: 'remote-bank', itemId: 'item-bank', name: 'Conta Principal fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currency: 'BRL', defaultPersonId: null, paymentAccountId: null },
  { id: 'account-reserve', externalId: 'remote-reserve', itemId: 'item-bank', name: 'Conta Reserva fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currency: 'BRL', defaultPersonId: null, paymentAccountId: null },
  { id: 'account-card', externalId: 'remote-card', itemId: 'item-card', name: 'Cartão Verde fictício', type: 'CREDIT', subtype: 'CREDIT_CARD', currency: 'BRL', defaultPersonId: null, paymentAccountId: null },
];
const now = '2026-12-02T15:00:00.000Z';
const state = {
  environment: 'personal', today: '2026-12-02', ownerId: 'owner', preferences: { theme: 'light', timezone: 'America/Sao_Paulo' },
  people: [{ id: 'owner', name: 'Você', aliases: [], archived: false, version: 1 }, { id: 'ana', name: 'Ana', aliases: [], archived: false, version: 1 }, { id: 'bruno', name: 'Bruno', aliases: [], archived: false, version: 1 }],
  groups: [], settlements: [], pending: [], audit: [], accounts,
  bills: [{ id: 'bill-local', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-bill', dueDate: '2027-01-10', closingDate: '2026-12-20', totalAmountCents: 13000, currency: 'BRL', paymentAccountId: null }],
  expenses: [{ id: 'expense-bank', description: 'Despesa da conta fictícia', date: '2026-12-02', amountCents: 9000, payerId: 'owner', groupId: null, accountId: 'account-bank', shares: [{ personId: 'owner', amountCents: 9000 }], category: 'Casa', note: '', method: 'manual', sourceText: '', parserVersion: '', version: 1, cancelled: false, createdAt: now, updatedAt: now }],
  movements: [
    { id: 'movement-bank', itemId: 'item-bank', accountId: 'account-bank', externalId: 'remote-bank-purchase', date: '2026-12-02', description: 'Compra da conta fictícia', amountCents: -4800, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', billId: null, status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
    { id: 'movement-card', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-card-purchase', date: '2026-12-02', description: 'Compra do cartão fictícia', amountCents: 12000, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', billId: 'bill-local', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
    { id: 'movement-card-unbilled', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-card-unbilled', date: '2026-12-06', description: 'Compra sem fatura fictícia', amountCents: 1000, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', billId: null, status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
    { id: 'movement-card-unknown-bill', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-card-unknown-bill', date: '2026-12-07', description: 'Compra com fatura indisponível fictícia', amountCents: 2000, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', billId: 'bill-details-unavailable', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
    { id: 'movement-card-foreign', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-card-foreign', date: '2026-12-08', description: 'Compra internacional fictícia', amountCents: 1000, currency: 'USD', nature: 'DEBIT', sourceType: 'DEBIT', billId: null, status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
    { id: 'movement-refund', itemId: 'item-card', accountId: 'account-card', externalId: 'remote-refund', date: '2026-12-03', description: 'Estorno fictício', amountCents: -2000, currency: 'BRL', nature: 'REFUND', sourceType: 'CREDIT', billId: 'bill-local', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: now },
  ],
  bank: { configured: true, itemIds: ['item-bank', 'item-card'], accountIds: ['remote-bank', 'remote-card'], lastImportAt: null, sourceUpdatedAt: null, lastPeriod: null, message: 'Conexão fictícia para teste offline.' },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, offline: true });
const page = await context.newPage();
const results = [], errors = [], requests = [];
const report = name => { results.push(name); console.log('PASS ' + name); };
page.setDefaultTimeout(15000);
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => { if (/^https?:/i.test(request.url())) requests.push(request.url()); });
await page.addInitScript(({ initial, now }) => {
  const state = structuredClone(initial);
  const calls = { imports: [], accountSettings: [], billSettings: [], expenses: [] };
  window.__financialFixture = { state, calls };
  window.despesas = {
    getSnapshot: async () => structuredClone(state),
    importStatement: async period => {
      if (!period?.dateFrom || !period?.dateTo) throw new Error('Período obrigatório no teste.');
      calls.imports.push(structuredClone(period)); state.bank.lastPeriod = structuredClone(period); state.bank.lastImportAt = now;
      state.bank.message = 'Importação concluída. Revise os movimentos antes de criar despesas.';
    },
    saveAccountSettings: async input => { calls.accountSettings.push(structuredClone(input)); const account = state.accounts.find(a => a.id === input.accountId); Object.assign(account, { defaultPersonId: input.defaultPersonId, paymentAccountId: input.paymentAccountId }); },
    saveBillSettings: async input => { calls.billSettings.push(structuredClone(input)); state.bills.find(b => b.id === input.billId).paymentAccountId = input.paymentAccountId; },
    saveExpense: async input => {
      calls.expenses.push(structuredClone(input));
      const id = 'expense-created-' + calls.expenses.length;
      state.expenses.push({ ...structuredClone(input), id, category: input.category ?? '', note: input.note ?? '', sourceText: input.sourceText ?? '', parserVersion: input.parserVersion ?? '', version: 1, cancelled: false, createdAt: now, updatedAt: now });
      if (input.movementId) Object.assign(state.movements.find(m => m.id === input.movementId), { expenseId: id, status: 'linked' });
      return id;
    },
    savePreferences: async input => { state.preferences = structuredClone(input); },
    configureBank: async input => { Object.assign(state.bank, { itemIds: input.itemIds, accountIds: input.accountIds }); },
  };
}, { initial: state, now });
const dialog = () => page.getByRole('dialog').last();
const navigate = name => page.getByRole('button', { name, exact: true }).click();
try {
  await page.goto(pathToFileURL(resolve('dist/Despesas.html')).href);
  await expect(page.getByRole('heading', { name: 'Resumo', exact: true })).toBeVisible();
  await navigate('Extrato bancário');
  await page.getByRole('button', { name: 'Importar extrato', exact: true }).click();
  await expect(dialog().getByRole('heading', { name: 'Qual período deseja importar?', exact: true })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.__financialFixture.calls.imports), []);
  await dialog().getByRole('button', { name: 'Voltar', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.__financialFixture.calls.imports), []);
  await page.getByRole('button', { name: 'Importar extrato', exact: true }).click();
  await dialog().getByLabel('Data inicial', { exact: true }).fill('2026-11-20');
  await dialog().getByLabel('Data final', { exact: true }).fill('2026-12-10');
  await page.screenshot({ path: join(output, 'import-period-dialog.png') });
  await dialog().getByRole('button', { name: 'Importar período', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.__financialFixture.calls.imports), [{ dateFrom: '2026-11-20', dateTo: '2026-12-10' }]);
  await expect(page.getByText('Exibindo de 20/11/2026 a 10/12/2026', { exact: true })).toBeVisible();
  report('Import asks and confirms an inclusive custom date range before any query; cancellation makes no query');

  await page.getByRole('button', { name: 'Contas bancárias', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Compra da conta fictícia' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cartões de crédito', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Compra da conta fictícia' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toHaveCount(1);
  const cardSummary = page.getByRole('button', { name: 'Filtrar extrato de Cartão Verde fictício', exact: true });
  await expect(cardSummary).toContainText(/R\$\s*150,00/);
  await expect(cardSummary).toContainText('USD 10.00');
  await expect(page.getByRole('row').filter({ hasText: 'Compra internacional fictícia' }).getByRole('button', { name: 'Usar como despesa', exact: true })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Compra com fatura indisponível fictícia' })).toContainText('Fatura com detalhes indisponíveis');
  await expect(page.getByRole('row').filter({ hasText: 'Estorno fictício' }).getByRole('button', { name: 'Usar como despesa', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Faturas dos cartões' })).toContainText('10/01/2027');
  assert.equal(await page.evaluate(() => window.__financialFixture.state.expenses.length), 1);
  report('Checking and card movements are separated by source type; future-due bills remain visible for period purchases without counting another expense');

  await navigate('Preferências');
  await page.getByRole('button', { name: 'Organizar Cartão Verde fictício', exact: true }).click();
  await dialog().getByLabel('Responsável padrão pelas despesas', { exact: true }).selectOption('ana');
  await dialog().getByLabel('Conta de pagamento das faturas', { exact: true }).selectOption('account-bank');
  await dialog().getByRole('button', { name: 'Salvar vínculos', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.__financialFixture.calls.accountSettings), [{ accountId: 'account-card', defaultPersonId: 'ana', paymentAccountId: 'account-bank' }]);
  assert.equal(await page.evaluate(() => window.__financialFixture.calls.imports.length), 1);
  await navigate('Extrato bancário');
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toContainText('Sugestão: Ana');
  await expect(page.getByRole('region', { name: 'Faturas dos cartões' })).toContainText('Conta Principal fictícia');
  report('Account responsibility and card payment-account links are explicit local settings and do not import or confirm expenses');

  const cardRow = page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' });
  await cardRow.getByRole('button', { name: 'Usar como despesa', exact: true }).click();
  await expect(dialog().getByRole('button', { name: 'Valores individuais', exact: true })).toHaveClass(/active/);
  await expect(dialog().getByRole('checkbox', { name: /Ana/ })).toBeChecked();
  await expect(dialog().getByLabel('Quem pagou?', { exact: true })).toHaveValue('owner');
  await expect(dialog().getByLabel('Conta ou cartão', { exact: true })).toHaveCount(0);
  await dialog().getByRole('checkbox', { name: /Bruno/ }).check();
  await dialog().getByLabel('Parcela de Ana', { exact: true }).fill('80,00');
  await dialog().getByLabel('Parcela de Bruno', { exact: true }).fill('40,00');
  await page.screenshot({ path: join(output, 'unequal-imported-expense.png') });
  await dialog().getByRole('button', { name: 'Registrar despesa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const expense = await page.evaluate(() => window.__financialFixture.calls.expenses[0]);
  assert.deepEqual(expense.shares, [{ personId: 'ana', amountCents: 8000 }, { personId: 'bruno', amountCents: 4000 }]);
  assert.equal(expense.accountId, 'account-card'); assert.equal(expense.payerId, 'owner'); assert.equal(expense.amountCents, 12000);
  assert.equal(expense.movementId, 'movement-card'); assert.equal(expense.method, 'imported');
  report('An imported card purchase keeps its source and payer, suggests the mapped person and saves a deliberately unequal 80/40 split');

  await navigate('Despesas');
  await page.getByLabel('Filtrar despesas por conta', { exact: true }).selectOption('account-card');
  await expect(page.getByRole('button', { name: 'Compra do cartão fictícia', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Despesa da conta fictícia', exact: true })).toHaveCount(0);
  await page.getByLabel('Filtrar despesas por conta', { exact: true }).selectOption('');
  await page.getByLabel('Filtrar despesas por tipo de conta', { exact: true }).selectOption('bank');
  await expect(page.getByRole('button', { name: 'Despesa da conta fictícia', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Compra do cartão fictícia', exact: true })).toHaveCount(0);
  report('Confirmed expenses retain their account and can be filtered independently by checking/card type and account');

  await navigate('Extrato bancário');
  await page.getByRole('button', { name: 'Vincular conta', exact: true }).click();
  await dialog().getByLabel('Conta de pagamento desta fatura', { exact: true }).selectOption('account-reserve');
  await dialog().getByRole('button', { name: 'Salvar conta da fatura', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.__financialFixture.calls.billSettings), [{ billId: 'bill-local', paymentAccountId: 'account-reserve' }]);
  await expect(page.getByRole('region', { name: 'Faturas dos cartões' })).toContainText('Conta Reserva fictícia');
  assert.equal(await page.evaluate(() => window.__financialFixture.state.expenses.length), 2);
  await page.getByRole('button', { name: 'Todos', exact: true }).click();
  await page.getByLabel('Filtrar extrato por fatura', { exact: true }).selectOption('none');
  await expect(page.getByRole('row').filter({ hasText: 'Compra sem fatura fictícia' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Compra com fatura indisponível fictícia' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Compra sem fatura fictícia' })).toContainText('Sem fatura informada');
  await expect(page.getByRole('row').filter({ hasText: 'Compra com fatura indisponível fictícia' })).toHaveCount(0);
  await page.getByLabel('Filtrar extrato por fatura', { exact: true }).selectOption('bill-local');
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Compra sem fatura fictícia' })).toHaveCount(0);
  report('Each invoice can override its payment account; unmapped source purchases remain explicitly without a bill and no bill creates duplicate expenses');

  await page.getByLabel('Filtrar extrato por fatura', { exact: true }).selectOption('');
  await page.getByLabel('Período', { exact: true }).selectOption('2027-01');
  await expect(page.getByRole('region', { name: 'Faturas dos cartões' })).toContainText('10/01/2027');
  await page.getByRole('button', { name: 'Ver compras', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Compra do cartão fictícia' })).toHaveCount(1);
  await expect(page.getByText('Exibindo de 02/12/2026 a 03/12/2026', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, 'card-invoices-by-account.png'), fullPage: true });
  await page.setViewportSize({ width: 540, height: 900 });
  await page.screenshot({ path: join(output, 'financial-sources-narrow.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []); assert.deepEqual(requests, []);
  report('A month containing only a bill remains reachable; narrow source/invoice views work offline without overflow or runtime errors');
} finally {
  await context.close(); await browser.close();
  await writeFile(join(output, 'financial-sources-e2e-results.json'), JSON.stringify({ timestamp: new Date().toISOString(), results, errors, networkRequests: requests.length, fixture: 'Synthetic personal accounts, people, card invoice and local API stub only.' }, null, 2));
}
