import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinanceService } from '../src/application/service';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import { calculatePositions, splitEqual } from '../src/domain';
import { PluggyClient } from '../src/bank/client';
import { accountIdentity, movementIdentity, type BankTransport } from '../src/bank/types';
import type { BankAccount, BankMovement, ExpenseInput } from '../src/shared/model';

const databases: LocalDatabase[] = [];
const now = () => new Date('2026-12-02T15:00:00.000Z');
afterEach(() => { vi.restoreAllMocks(); for (const database of databases.splice(0)) database.close(); });

async function setup() {
  const database = await openDatabase(); databases.push(database);
  const repository = new FinanceRepository(database);
  const service = new FinanceService(repository, { environment: 'personal', now });
  return { database, repository, service, owner: repository.ownerId()! };
}
async function populated() {
  const fixture = await setup();
  const ana = await fixture.service.savePerson({ name: 'Ana', aliases: ['Aninha'], archived: false });
  const bruno = await fixture.service.savePerson({ name: 'Bruno', aliases: [], archived: false });
  const group = await fixture.service.saveGroup({ name: 'Jantar', memberIds: [fixture.owner, ana, bruno], archived: false });
  return { ...fixture, ana, bruno, group };
}
function input(owner: string, overrides: Partial<ExpenseInput> = {}): ExpenseInput {
  return { key: crypto.randomUUID(), description: 'Jantar', date: '2026-12-02', amountCents: 12000, payerId: owner, groupId: null, shares: [{ personId: owner, amountCents: 12000 }], method: 'manual', ...overrides };
}
const account: BankAccount = { id: accountIdentity('item-one', 'account-one'), itemId: 'item-one', externalId: 'account-one', name: 'Conta fictícia', type: 'BANK', currency: 'BRL' };
function movement(externalId = 'transaction-one', overrides: Partial<BankMovement> = {}): BankMovement {
  return { id: movementIdentity('item-one', 'account-one', externalId), itemId: 'item-one', accountId: account.id, externalId, date: '2026-12-02', description: 'Restaurante fictício', amountCents: -12000, currency: 'BRL', nature: 'DEBIT', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: '2026-12-02T12:00:00.000Z', ...overrides };
}

describe('financial application transactions', () => {
  it('initializes owner and profile together, gates a fresh profile, and unlocks entry with another person', async () => {
    const { repository, service, owner } = await setup();
    expect(repository.people()).toMatchObject([{ id: owner, name: 'Você' }]);
    expect(repository.preferences()).toEqual({ theme: 'system', timezone: 'America/Sao_Paulo' });
    await expect(service.saveExpense(input(owner))).rejects.toThrow(/pessoa|grupo/);
    const ana = await service.savePerson({ name: 'Ana', aliases: [], archived: false });
    await service.saveExpense(input(owner, { shares: [{ personId: ana, amountCents: 12000 }] }));
    expect((await service.getSnapshot()).pending).toEqual([{ fromId: ana, toId: owner, groupId: null, amountCents: 12000 }]);
  });

  it('accepts an empty group but requires its payer and participants to be resolved before writing', async () => {
    const { repository, service, owner } = await setup();
    const group = await service.saveGroup({ name: 'Viagem', memberIds: [], archived: false });
    expect((await service.interpretDescription({ text: 'Paguei 25 no mercado ontem', groupId: group, revision: 1 })).payerId.value).toBeNull();
    await expect(service.saveExpense(input(owner, { groupId: group }))).rejects.toThrow(/grupo/);
    expect(repository.expenses()).toEqual([]);
    await service.saveGroup({ id: group, expectedVersion: 1, name: 'Viagem', memberIds: [owner], archived: false });
    await service.saveExpense(input(owner, { groupId: group }));
    expect(repository.expenses()).toHaveLength(1);
  });

  it('keeps the full 120 expense while an external 25 payment reduces only the correct debt', async () => {
    const { service, owner, ana, bruno, group } = await populated();
    await service.saveExpense(input(owner, { groupId: group, shares: splitEqual(12000, [owner, ana, bruno]) }));
    await service.recordSettlement({ key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: group, amountCents: 2500, date: '2026-12-02' });
    const snapshot = await service.getSnapshot();
    expect(snapshot.expenses.reduce((sum, expense) => sum + expense.amountCents, 0)).toBe(12000);
    expect(snapshot.pending.find(pair => pair.fromId === ana)?.amountCents).toBe(1500);
    expect(snapshot.pending.find(pair => pair.fromId === bruno)?.amountCents).toBe(4000);
    expect(Object.values(calculatePositions(snapshot.expenses, snapshot.settlements)).reduce((sum, amount) => sum + amount, 0)).toBe(0);
  });

  it('preserves settlements and audits when an expense edit or cancellation creates an amount to return', async () => {
    const { service, repository, owner, ana, bruno, group } = await populated();
    const original = input(owner, { groupId: group, shares: splitEqual(12000, [owner, ana, bruno]) });
    const expenseId = await service.saveExpense(original);
    const settlementId = await service.recordSettlement({ key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: group, amountCents: 2500, date: '2026-12-02' });
    await service.saveExpense({ ...original, key: crypto.randomUUID(), id: expenseId, expectedVersion: 1, amountCents: 3000, shares: splitEqual(3000, [owner, ana, bruno]) });
    expect((await service.getSnapshot()).pending).toContainEqual({ fromId: owner, toId: ana, groupId: group, amountCents: 1500 });
    await service.cancelExpense({ key: crypto.randomUUID(), id: expenseId, expectedVersion: 2 });
    expect((await service.getSnapshot()).pending).toEqual([{ fromId: owner, toId: ana, groupId: group, amountCents: 2500 }]);
    expect(repository.settlements()[0]).toMatchObject({ id: settlementId, cancelled: false });
    const audit = repository.audit().filter(entry => entry.entityId === expenseId);
    expect(audit.map(entry => entry.action).sort()).toEqual(['cancel', 'create', 'update']);
    expect(JSON.parse(audit.find(entry => entry.action === 'update')!.data).before.amountCents).toBe(12000);
    await service.cancelSettlement({ key: crypto.randomUUID(), id: settlementId, expectedVersion: 1 });
    expect((await service.getSnapshot()).pending).toEqual([]);
    expect(repository.settlements()[0]).toMatchObject({ cancelled: true, version: 2 });
  });

  it('keeps reciprocal obligations in different groups independent even when positions net to zero', async () => {
    const { service, owner, ana, group } = await populated();
    const second = await service.saveGroup({ name: 'Casa', memberIds: [owner, ana], archived: false });
    await service.saveExpense(input(owner, { groupId: group, shares: [{ personId: ana, amountCents: 12000 }] }));
    await service.saveExpense(input(ana, { groupId: second, shares: [{ personId: owner, amountCents: 12000 }] }));
    const snapshot = await service.getSnapshot();
    expect(snapshot.pending).toHaveLength(2);
    expect(calculatePositions(snapshot.expenses, snapshot.settlements)[owner]).toBe(0);
    await expect(service.recordSettlement({ key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: null, amountCents: 1, date: '2026-12-02' })).rejects.toThrow(/pendência/);
  });

  it('archives people and ends memberships without changing existing shares or hiding pending settlements', async () => {
    const { service, repository, owner, ana, bruno, group } = await populated();
    await service.saveExpense(input(owner, { groupId: group, shares: splitEqual(12000, [owner, ana, bruno]) }));
    await service.saveGroup({ id: group, expectedVersion: 1, name: 'Jantar', memberIds: [owner, bruno], archived: false });
    await service.savePerson({ id: ana, expectedVersion: 1, name: 'Ana', aliases: ['Aninha'], archived: true });
    expect(repository.expenses()[0].shares.find(share => share.personId === ana)?.amountCents).toBe(4000);
    expect(repository.database.all('SELECT active FROM memberships WHERE group_id=? AND person_id=?', [group, ana])[0]?.active).toBe(0);
    await expect(service.saveExpense(input(owner, { groupId: group, shares: [{ personId: ana, amountCents: 12000 }] }))).rejects.toThrow(/pessoas ativas|grupo/);
    await service.recordSettlement({ key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: group, amountCents: 4000, date: '2026-12-02' });
    expect((await service.getSnapshot()).people.find(person => person.id === ana)?.archived).toBe(true);
    expect((await service.getSnapshot()).pending.some(pair => pair.fromId === ana)).toBe(false);
    await service.savePerson({ id: ana, expectedVersion: 2, name: 'Ana Silva', aliases: ['Ana'], archived: false });
    await service.saveGroup({ id: group, expectedVersion: 2, name: 'Jantar de sexta', memberIds: [owner, ana, bruno], archived: true });
    await expect(service.saveExpense(input(owner, { groupId: group }))).rejects.toThrow(/grupo ativo/);
    await service.saveGroup({ id: group, expectedVersion: 3, name: 'Jantar de sexta', memberIds: [owner, ana, bruno], archived: false });
    expect(repository.groups()[0].version).toBe(4);
  });

  it('returns an identical idempotent result before checking an already changed balance and rejects key reuse', async () => {
    const { service, repository, owner, ana } = await populated();
    const expense = input(owner, { shares: [{ personId: ana, amountCents: 12000 }] });
    const expenseId = await service.saveExpense(expense);
    expect(await service.saveExpense(expense)).toBe(expenseId);
    const payment = { key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: null, amountCents: 12000, date: '2026-12-02' };
    const settlementId = await service.recordSettlement(payment);
    expect(await service.recordSettlement(payment)).toBe(settlementId);
    expect(repository.expenses()).toHaveLength(1);
    expect(repository.settlements()).toHaveLength(1);
    expect(repository.audit().filter(entry => entry.entityType === 'settlement')).toHaveLength(1);
    await expect(service.recordSettlement({ ...payment, amountCents: 1 })).rejects.toThrow(/outros dados/);
    await expect(service.saveExpense({ ...expense, description: 'Outro gasto' })).rejects.toThrow(/outros dados/);
    await expect(service.cancelExpense({ key: expense.key, id: expenseId, expectedVersion: 1 })).rejects.toThrow(/outros dados/);
    expect(repository.expenses()[0].cancelled).toBe(false);
  });

  it('serializes competing settlements so two confirmations cannot exceed the pair balance', async () => {
    const { service, repository, owner, ana } = await populated();
    await service.saveExpense(input(owner, { amountCents: 4000, shares: [{ personId: ana, amountCents: 4000 }] }));
    const payment = { fromId: ana, toId: owner, groupId: null, amountCents: 3000, date: '2026-12-02' };
    const outcomes = await Promise.allSettled([service.recordSettlement({ ...payment, key: crypto.randomUUID() }), service.recordSettlement({ ...payment, key: crypto.randomUUID() })]);
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(repository.settlements()).toHaveLength(1);
    expect((await service.getSnapshot()).pending[0].amountCents).toBe(1000);
  });

  it('rolls back the entire expense and idempotency key if a later share insertion fails', async () => {
    const { service, repository, database, owner, ana, bruno } = await populated();
    const auditCount = repository.audit().length;
    const run = database.run.bind(database);
    let count = 0;
    const failure = vi.spyOn(database, 'run').mockImplementation((sql, params) => {
      if (sql.startsWith('INSERT INTO shares') && ++count === 2) throw new Error('Injected share failure');
      run(sql, params);
    });
    const expense = input(owner, { shares: splitEqual(12000, [owner, ana, bruno]) });
    await expect(service.saveExpense(expense)).rejects.toThrow('Injected share failure');
    failure.mockRestore();
    expect(repository.expenses()).toEqual([]);
    expect(database.all('SELECT * FROM shares')).toEqual([]);
    expect(repository.getIdempotency(expense.key)).toBeNull();
    expect(repository.audit()).toHaveLength(auditCount);
    await service.saveExpense(expense);
    expect(repository.expenses()).toHaveLength(1);
  });

  it('rolls back expense, shares and movement linkage when the link or audit write fails', async () => {
    const { service, repository, owner, ana } = await populated();
    const imported = movement();
    repository.transaction(() => { repository.putAccount(account); repository.putMovement(imported); });
    const expense = input(owner, { method: 'imported', movementId: imported.id, shares: [{ personId: ana, amountCents: 12000 }] });
    const linkFailure = vi.spyOn(repository, 'linkMovement').mockImplementation(() => { throw new Error('Injected link failure'); });
    await expect(service.saveExpense(expense)).rejects.toThrow('Injected link failure');
    linkFailure.mockRestore();
    expect(repository.expenses()).toHaveLength(0);
    expect(repository.movements()[0]).toMatchObject({ status: 'review', expenseId: null });
    const auditFailure = vi.spyOn(repository, 'addAudit').mockImplementation(() => { throw new Error('Injected audit failure'); });
    await expect(service.saveExpense(expense)).rejects.toThrow('Injected audit failure');
    auditFailure.mockRestore();
    expect(repository.expenses()).toHaveLength(0);
    expect(repository.movements()[0]).toMatchObject({ status: 'review', expenseId: null });
    await service.saveExpense(expense);
    expect(repository.movements()[0].status).toBe('linked');
  });

  it('rejects a stale edit and identifiers or unsupported fields outside the current profile', async () => {
    const { service, repository, owner, ana } = await populated();
    const original = input(owner, { shares: [{ personId: ana, amountCents: 12000 }] });
    const id = await service.saveExpense(original);
    await service.saveExpense({ ...original, id, expectedVersion: 1, key: crypto.randomUUID(), description: 'Jantar corrigido' });
    await expect(service.saveExpense({ ...original, id, expectedVersion: 1, key: crypto.randomUUID() })).rejects.toThrow(/outra janela/);
    expect(repository.expenses()[0].description).toBe('Jantar corrigido');
    await expect(service.saveExpense(input('other-profile-person'))).rejects.toThrow(/pessoas ativas/);
    await expect(service.saveExpense(input(owner, { groupId: 'other-profile-group' }))).rejects.toThrow(/grupo ativo/);
    await expect(service.saveExpense({ ...input(owner), path: 'private.sqlite' } as ExpenseInput)).rejects.toThrow();
    await expect(service.saveExpense(input(owner, { amountCents: Number.MAX_SAFE_INTEGER + 1 }))).rejects.toThrow();
  });
});

describe('bank review persistence and resumable imports', () => {
  it('edits a linked expense without relinking or overwriting the bank source and preserves the link on cancellation', async () => {
    const { service, repository, owner, ana } = await populated();
    const bankMovement = movement();
    repository.transaction(() => { repository.putAccount(account); repository.putMovement(bankMovement); });
    const imported = input(owner, { method: 'imported', movementId: bankMovement.id, shares: [{ personId: ana, amountCents: 12000 }] });
    const expenseId = await service.saveExpense(imported);
    const { movementId: _movementId, ...edit } = imported;
    await service.saveExpense({ ...edit, key: crypto.randomUUID(), id: expenseId, expectedVersion: 1, description: 'Divisão corrigida localmente', amountCents: 10000, shares: [{ personId: ana, amountCents: 10000 }] });
    expect(repository.movements()).toMatchObject([{ id: bankMovement.id, amountCents: -12000, expenseId, status: 'linked' }]);
    expect(repository.expenses()[0]).toMatchObject({ id: expenseId, amountCents: 10000, method: 'imported', version: 2 });
    expect(repository.database.all('SELECT * FROM movement_links')).toHaveLength(1);
    await service.cancelExpense({ key: crypto.randomUUID(), id: expenseId, expectedVersion: 2 });
    expect(repository.movements()[0]).toMatchObject({ expenseId, status: 'linked', amountCents: -12000 });
    expect(repository.expenses()[0].cancelled).toBe(true);
    await expect(service.saveExpense(input(owner, { method: 'imported', movementId: bankMovement.id }))).rejects.toThrow(/revisado/);
  });

  it('upserts by origin identity, preserves review/link state and flags changes without altering confirmed expenses', async () => {
    const { service, repository, owner, ana } = await populated();
    const first = movement(); const second = movement('transaction-two');
    repository.transaction(() => { repository.putAccount(account); repository.putMovement(first); repository.putMovement(second); repository.putMovement(first); });
    expect(repository.movements()).toHaveLength(2);
    expect(repository.expenses()).toHaveLength(0);
    await service.reviewMovement({ key: crypto.randomUUID(), id: second.id, action: 'ignore' });
    const request = input(owner, { method: 'imported', movementId: first.id, shares: [{ personId: ana, amountCents: 12000 }] });
    const expenseId = await service.saveExpense(request);
    expect(await service.saveExpense(request)).toBe(expenseId);
    repository.transaction(() => { repository.putMovement({ ...first, amountCents: -13000, description: 'Descrição atualizada' }); repository.putMovement(second); });
    expect(repository.movements().find(item => item.id === first.id)).toMatchObject({ status: 'linked', expenseId, changed: true, amountCents: -13000 });
    expect(repository.movements().find(item => item.id === second.id)).toMatchObject({ status: 'ignored', expenseId: null });
    expect(repository.expenses()[0].amountCents).toBe(12000);
    expect(repository.expenses()).toHaveLength(1);
    await expect(service.saveExpense(input(owner, { movementId: first.id }))).rejects.toThrow(/revisado/);
  });

  it('never converts a credit or foreign-currency transaction by taking its absolute value', async () => {
    const { service, repository, owner } = await populated();
    const credit = movement('credit', { amountCents: 12000, nature: 'CREDIT' });
    const foreign = movement('foreign', { currency: 'USD' });
    repository.transaction(() => { repository.putAccount(account); repository.putMovement(credit); repository.putMovement(foreign); });
    for (const imported of [credit, foreign]) await expect(service.saveExpense(input(owner, { method: 'imported', movementId: imported.id }))).rejects.toThrow(/débito/);
    expect(repository.expenses()).toEqual([]);
  });

  it('retries a failed second page through the real client and commits completion only after all pages', async () => {
    const { repository, owner } = await populated();
    let failSecondPage = true;
    const transaction = (id: string) => ({ id, accountId: 'account-one', description: 'Compra fictícia', amount: -120, date: '2026-12-02T00:00:00.000Z', currencyCode: 'BRL', type: 'DEBIT' });
    const transport: BankTransport = async request => {
      const url = new URL(request.url);
      if (url.pathname === '/auth') return { status: 200, body: { apiKey: 'fixture-key' } };
      if (url.pathname === '/items/item-one') return { status: 200, body: { id: 'item-one', status: 'UPDATED', lastUpdatedAt: '2026-12-02T12:00:00.000Z' } };
      if (url.pathname === '/accounts') return { status: 200, body: { results: [{ id: 'account-one', itemId: 'item-one', name: 'Conta fictícia', type: 'BANK', currencyCode: 'BRL' }] } };
      if (url.pathname === '/v2/transactions' && !url.searchParams.has('after')) return { status: 200, body: { results: [transaction('transaction-one')], next: '?accountId=account-one&after=page-two' } };
      if (url.pathname === '/v2/transactions' && failSecondPage) return { status: 500, body: {} };
      if (url.pathname === '/v2/transactions') return { status: 200, body: { results: [transaction('transaction-two')], next: null } };
      throw new Error('Unexpected route');
    };
    const bank = new PluggyClient({ clientId: 'fixture-client', clientSecret: 'fixture-secret', now, transport });
    const service = new FinanceService(repository, { environment: 'personal', now, bank, bankConfigured: true, itemIds: ['item-one'], accountIds: ['account-one'] });
    await expect(service.importStatement({dateFrom: '2026-01-01',dateTo: '2026-12-31'})).rejects.toThrow(/consulta/);
    expect(repository.movements()).toHaveLength(1);
    expect((await service.getSnapshot()).bank.lastImportAt).toBeNull();
    await service.saveExpense(input(owner));
    failSecondPage = false;
    await service.importStatement({dateFrom: '2026-01-01',dateTo: '2026-12-31'});
    await service.importStatement({dateFrom: '2026-01-01',dateTo: '2026-12-31'});
    const snapshot = await service.getSnapshot();
    expect(snapshot.movements).toHaveLength(2);
    expect(snapshot.expenses).toHaveLength(1);
    expect(snapshot.bank.lastImportAt).toBe(now().toISOString());
    expect(snapshot.bank.sourceUpdatedAt).toBe('2026-12-02T12:00:00.000Z');
    expect(snapshot.movements.every(item => item.date === '2026-12-02')).toBe(true);
  });

  it('allows a manual write while a bank page is waiting and preserves it if the remote page subsequently fails', async () => {
    const { repository, owner } = await populated();
    let reached!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { reached = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const transport: BankTransport = async request => {
      const url = new URL(request.url);
      if (url.pathname === '/auth') return { status: 200, body: { apiKey: 'fixture-key' } };
      if (url.pathname === '/items/item-one') return { status: 200, body: { id: 'item-one', status: 'UPDATED' } };
      if (url.pathname === '/accounts') return { status: 200, body: { results: [{ id: 'account-one', itemId: 'item-one', name: 'Conta fictícia', type: 'BANK', currencyCode: 'BRL' }] } };
      if (!url.searchParams.has('after')) return { status: 200, body: { results: [{ id: 'transaction-one', accountId: 'account-one', description: 'Compra fictícia', amount: -120, date: '2026-12-02T00:00:00.000Z', currencyCode: 'BRL', type: 'DEBIT' }], next: '?accountId=account-one&after=page-two' } };
      reached(); await gate; return { status: 500, body: {} };
    };
    const bank = new PluggyClient({ clientId: 'fixture-client', clientSecret: 'fixture-secret', now, transport });
    const service = new FinanceService(repository, { environment: 'personal', now, bank, itemIds: ['item-one'], accountIds: ['account-one'] });
    const importing = service.importStatement({dateFrom: '2026-01-01',dateTo: '2026-12-31'});
    const failure = expect(importing).rejects.toThrow(/consulta/);
    await waiting;
    const expenseId = await service.saveExpense(input(owner, { description: 'Gasto manual durante a consulta' }));
    expect(repository.expenses()[0].id).toBe(expenseId);
    release(); await failure;
    expect(repository.expenses()[0].id).toBe(expenseId);
    expect(repository.movements()).toHaveLength(1);
    expect((await service.getSnapshot()).bank.lastImportAt).toBeNull();
  });
});
