import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const output = resolve('test-results');
await mkdir(output, { recursive: true });
const accounts = [
  { id: 'local-alpha', externalId: 'account-alpha', itemId: 'item-alpha', name: 'Conta Alfa fictícia', type: 'BANK', currency: 'BRL' },
  { id: 'local-beta', externalId: 'account-beta', itemId: 'item-beta', name: 'Cartão Beta fictício', type: 'CREDIT', currency: 'BRL' },
  { id: 'local-gamma', externalId: 'account-gamma', itemId: 'item-gamma', name: 'Conta Gama fictícia', type: 'BANK', currency: 'USD' },
  { id: 'local-delta', externalId: 'account-delta', itemId: 'item-delta', name: 'Conta Delta fictícia', type: 'BANK', currency: 'BRL' },
  { id: 'local-old', externalId: 'account-old', itemId: 'item-old', name: 'Conta antiga fictícia', type: 'BANK', currency: 'BRL' },
];
const initial = {
  environment: 'personal', today: '2026-12-02', ownerId: 'person-owner',
  preferences: { theme: 'light', timezone: 'America/Sao_Paulo' },
  people: [{ id: 'person-owner', name: 'Você', aliases: [], archived: false, version: 1 }],
  groups: [], expenses: [], settlements: [], pending: [], accounts: [], movements: [], audit: [],
  bank: { configured: true, itemIds: ['item-alpha', 'item-beta', 'item-gamma', 'item-delta'], accountIds: [], lastImportAt: null, sourceUpdatedAt: null, message: 'Conexão fictícia para teste local.' },
};
const discoveryMessage = 'Contas encontradas. Selecione as contas nas preferências e importe novamente.';
const failureMessage = 'Uma página falhou. As contas já consultadas foram preservadas.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1365, height: 1100 }, offline: true });
const results = [], errors = [], network = [];
const report = name => { results.push(name); console.log(`PASS ${name}`); };

async function openFixture({ discovered = true, configured = true, failImport = false, selected = [] } = {}) {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:/i.test(request.url())) network.push(request.url()); });
  await page.addInitScript(({ initial, accounts, discovered, configured, failImport, selected, discoveryMessage, failureMessage }) => {
    const state = structuredClone(initial);
    state.accounts = discovered ? structuredClone(accounts) : [];
    state.bank.configured = configured;
    state.bank.accountIds = [...selected];
    const calls = { imports: 0, configurations: [] };
    window.__accountFixture = { state, calls };
    window.despesas = {
      getSnapshot: async () => structuredClone(state),
      savePreferences: async value => { state.preferences = structuredClone(value); },
      configureBank: async value => { calls.configurations.push(structuredClone(value)); state.bank.itemIds = [...value.itemIds]; state.bank.accountIds = [...value.accountIds]; },
      importStatement: async () => {
        calls.imports++;
        state.accounts = structuredClone(failImport ? [accounts[0], accounts[4]] : accounts);
        state.bank.message = failImport ? failureMessage : discoveryMessage;
        if (failImport) throw new Error(failureMessage);
      },
    };
  }, { initial, accounts, discovered, configured, failImport, selected, discoveryMessage, failureMessage });
  await page.goto(pathToFileURL(resolve('dist/Despesas.html')).href);
  await expect(page.getByRole('heading', { name: 'Resumo', exact: true })).toBeVisible();
  return page;
}

try {
  const page = await openFixture();
  await page.getByRole('button', { name: 'Extrato bancário', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Selecionar contas', exact: true })).toHaveClass(/primary/);
  await page.getByRole('button', { name: 'Selecionar contas', exact: true }).click();
  const checkboxes = page.locator('.account-picker').getByRole('checkbox');
  await expect(checkboxes).toHaveCount(4);
  await expect(page.locator('.account-picker').getByText('Conta antiga fictícia', { exact: true })).toHaveCount(0);
  assert.equal(await checkboxes.evaluateAll(elements => elements.filter(element => element.checked).length), 0);
  await expect(page.getByRole('checkbox', { name: 'Cartão Beta fictício · Cartão de crédito · BRL', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Conta Gama fictícia · Conta bancária · USD', exact: true })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.__accountFixture.calls), { imports: 0, configurations: [] });
  report('Only accounts from the four configured items are listed, with localized type/currency and no automatic selection');

  await page.getByRole('checkbox', { name: /^Conta Alfa fictícia/ }).check();
  await page.getByRole('checkbox', { name: /^Conta Gama fictícia/ }).check();
  await expect(page.getByText('2 selecionada(s)', { exact: true })).toBeVisible();
  await page.getByText('Configuração manual de identificadores', { exact: true }).click();
  const rawSelection = page.getByLabel(/Contas selecionadas · accountId/);
  assert.deepEqual((await rawSelection.inputValue()).split('\n'), ['account-alpha', 'account-gamma']);
  await rawSelection.fill('account-alpha\naccount-gamma\naccount-alpha');
  await page.getByRole('checkbox', { name: /^Cartão Beta fictício/ }).check();
  await page.getByRole('checkbox', { name: /^Cartão Beta fictício/ }).uncheck();
  assert.deepEqual((await rawSelection.inputValue()).split('\n'), ['account-alpha', 'account-gamma']);
  assert.deepEqual(await page.evaluate(() => window.__accountFixture.calls), { imports: 0, configurations: [] });
  await page.getByRole('button', { name: 'Salvar conexões', exact: true }).click();
  await expect(page.getByText('Conexões atualizadas. Nenhuma consulta bancária foi realizada.', { exact: true })).toBeVisible();
  const configuration = await page.evaluate(() => window.__accountFixture.calls.configurations[0]);
  assert.deepEqual(configuration, { itemIds: initial.bank.itemIds, accountIds: ['account-alpha', 'account-gamma'] });
  assert.equal(await page.evaluate(() => window.__accountFixture.calls.imports), 0);
  await expect(page.getByRole('checkbox', { name: /^Conta Alfa fictícia/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Conta Gama fictícia/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Cartão Beta fictício/ })).not.toBeChecked();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(output, 'account-picker-personal-fixture.png'), fullPage: true });
  report('Partial selection preserves both chosen accounts, deduplicates remote IDs and saves locally without importing');
  await page.close();

  const preserved = await openFixture({ selected: ['account-alpha', 'account-unknown'] });
  await preserved.getByRole('button', { name: 'Preferências', exact: true }).click();
  await expect(preserved.getByRole('checkbox', { name: /^Conta Alfa fictícia/ })).toBeChecked();
  await expect(preserved.locator('.account-selection-warning')).toContainText('1 identificador');
  await preserved.getByRole('checkbox', { name: /^Conta Gama fictícia/ }).check();
  await preserved.getByRole('button', { name: 'Salvar conexões', exact: true }).click();
  await expect(preserved.getByText('Conexões atualizadas. Nenhuma consulta bancária foi realizada.', { exact: true })).toBeVisible();
  assert.deepEqual(await preserved.evaluate(() => window.__accountFixture.calls.configurations[0].accountIds), ['account-alpha', 'account-unknown', 'account-gamma']);
  await preserved.getByRole('button', { name: 'Remover IDs fora da lista', exact: true }).click();
  await expect(preserved.locator('.account-selection-warning')).toHaveCount(0);
  await preserved.getByRole('button', { name: 'Salvar conexões', exact: true }).click();
  await expect.poll(() => preserved.evaluate(() => window.__accountFixture.calls.configurations.length)).toBe(2);
  assert.deepEqual(await preserved.evaluate(() => window.__accountFixture.calls.configurations[1].accountIds), ['account-alpha', 'account-gamma']);
  report('Existing selections and manually entered IDs survive checkbox changes; unlisted IDs receive review guidance');
  await preserved.close();

  const unconfigured = await openFixture({ configured: false });
  await unconfigured.getByRole('button', { name: 'Extrato bancário', exact: true }).click();
  await expect(unconfigured.getByRole('button', { name: 'Importar extrato', exact: true })).toBeDisabled();
  await unconfigured.getByRole('button', { name: 'Selecionar contas', exact: true }).click();
  await expect(unconfigured.locator('.account-picker').getByRole('checkbox')).toHaveCount(4);
  report('Account selection remains reachable even while the credentials are unavailable');
  await unconfigured.close();

  const discovery = await openFixture({ discovered: false });
  await discovery.getByRole('button', { name: 'Preferências', exact: true }).click();
  await expect(discovery.getByText('Nenhuma conta consultada nestas conexões', { exact: true })).toBeVisible();
  await discovery.getByRole('button', { name: 'Ir para o extrato', exact: true }).click();
  await discovery.getByRole('button', { name: 'Importar extrato', exact: true }).click();
  await discovery.getByRole('dialog').getByRole('button', { name: 'Importar período', exact: true }).click();
  await expect(discovery.locator('.toast')).toHaveText(new RegExp(discoveryMessage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(discovery.getByText('Extrato importado. Revise os movimentos antes de criar despesas.', { exact: true })).toHaveCount(0);
  await expect(discovery.getByRole('button', { name: 'Selecionar contas', exact: true })).toHaveClass(/primary/);
  await discovery.getByRole('button', { name: 'Selecionar contas', exact: true }).click();
  await expect(discovery.locator('.account-picker').getByRole('checkbox')).toHaveCount(4);
  assert.equal(await discovery.locator('.account-picker input:checked').count(), 0);
  assert.equal(await discovery.evaluate(() => window.__accountFixture.calls.imports), 1);
  report('Account-only discovery shows its actual selection-required message and leaves every account unchecked');
  await discovery.close();

  const partial = await openFixture({ discovered: false, failImport: true });
  await partial.getByRole('button', { name: 'Extrato bancário', exact: true }).click();
  await partial.getByRole('button', { name: 'Importar extrato', exact: true }).click();
  await partial.getByRole('dialog').getByRole('button', { name: 'Importar período', exact: true }).click();
  await expect(partial.locator('.toast')).toContainText(failureMessage);
  await expect(partial.getByRole('dialog').getByRole('alert')).toContainText(failureMessage);
  await expect(partial.getByRole('dialog').getByLabel('Data inicial', { exact: true })).toHaveValue('2026-12-01');
  await partial.getByRole('dialog').getByRole('button', { name: 'Voltar', exact: true }).click();
  await partial.getByRole('button', { name: 'Selecionar contas', exact: true }).click();
  await expect(partial.locator('.account-picker').getByRole('checkbox')).toHaveCount(1);
  await expect(partial.getByRole('checkbox', { name: /^Conta Alfa fictícia/ })).not.toBeChecked();
  await expect(partial.locator('.account-picker').getByText('Conta antiga fictícia', { exact: true })).toHaveCount(0);
  report('An import failure refreshes the preserved partial discovery without displaying an import-success message');
  await partial.close();

  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  report('All fixtures stay offline and produce no renderer errors');
} finally {
  await context.close();
  await browser.close();
  await writeFile(join(output, 'account-selection-e2e-results.json'), JSON.stringify({ timestamp: new Date().toISOString(), results, errors, networkRequests: network.length, fixture: 'Synthetic personal snapshots and a local API stub; no credentials or real bank data.' }, null, 2));
}
