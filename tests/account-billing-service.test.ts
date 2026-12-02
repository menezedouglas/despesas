import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinanceService } from '../src/application/service';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import type { BankAdapter, BankPageHandler } from '../src/bank/types';
import type { BankAccount, BankBill, BankMovement, ExpenseInput, ImportPeriod } from '../src/shared/model';

const databases: LocalDatabase[] = [];
const period: ImportPeriod = { dateFrom: '2026-12-01', dateTo: '2026-12-31' };
const now = () => new Date('2026-12-02T15:00:00.000Z');
afterEach(() => { vi.restoreAllMocks(); for (const database of databases.splice(0)) database.close(); });

const checking: BankAccount = { id: 'local-checking', itemId: 'synthetic-item', externalId: 'checking-source', name: 'Conta corrente fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currency: 'BRL' };
const secondChecking: BankAccount = { ...checking, id: 'local-second-checking', externalId: 'second-checking-source', name: 'Outra conta fictícia' };
const card: BankAccount = { id: 'local-card', itemId: 'synthetic-item', externalId: 'card-source', name: 'Cartão fictício', type: 'CREDIT', subtype: 'CREDIT_CARD', currency: 'BRL' };
const secondCard: BankAccount = { ...card, id: 'local-second-card', externalId: 'second-card-source', name: 'Outro cartão fictício' };
const bill: BankBill = { id: 'local-card-bill', itemId: card.itemId, accountId: card.id, externalId: 'bill-source', dueDate: '2027-01-10', closingDate: '2027-01-02', totalAmountCents: 12000, currency: 'BRL' };
const purchase: BankMovement = { id: 'local-card-purchase', itemId: card.itemId, accountId: card.id, externalId: 'purchase-source', date: '2026-12-02', description: 'Jantar fictício no cartão', amountCents: 12000, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', billId: bill.id, status: 'review', expenseId: null, changed: false, sourceUpdatedAt: null };

async function setup() {
  const database = await openDatabase(); databases.push(database);
  const repository = new FinanceRepository(database);
  const bank: BankAdapter = {
    async importItems(_itemIds: string[], _accountIds: string[], onPage: BankPageHandler) {
      const page = { accounts: [{ ...checking }, { ...secondChecking }, { ...card }, { ...secondCard }], movements: [{ ...purchase }], bills: [{ ...bill }] };
      await onPage(page);
      return { sourceUpdatedAt: null, selectionRequired: false };
    },
  };
  const service = new FinanceService(repository, { environment: 'personal', now, bank, bankConfigured: true, itemIds: [card.itemId], accountIds: [card.externalId] });
  const ana = await service.savePerson({ name: 'Ana fictícia', aliases: [], archived: false });
  const bruno = await service.savePerson({ name: 'Bruno fictício', aliases: [], archived: false });
  await service.importStatement(period);
  return { database, repository, service, ana, bruno, owner: repository.ownerId()! };
}

function expense(payerId: string, overrides: Partial<ExpenseInput> = {}): ExpenseInput {
  return { key: crypto.randomUUID(), description: 'Despesa fictícia', date: '2026-12-02', amountCents: 12000, payerId, groupId: null, shares: [{ personId: payerId, amountCents: 12000 }], method: 'manual', ...overrides };
}

describe('account responsibility and card billing associations', () => {
  it('saves local account associations with audit and preserves them when bank metadata is refreshed', async () => {
    const { service, repository, ana } = await setup();
    const auditCount = repository.audit().length;
    await service.saveAccountSettings({ accountId: card.id, defaultPersonId: ana, paymentAccountId: checking.id });
    expect((await service.getSnapshot()).accounts.find(account => account.id === card.id)).toMatchObject({ defaultPersonId: ana, paymentAccountId: checking.id });
    expect(repository.audit()).toHaveLength(auditCount + 1);
    expect(repository.audit().some(entry => entry.entityId === card.id && entry.actorId === repository.ownerId())).toBe(true);
    await service.importStatement(period);
    expect((await service.getSnapshot()).accounts.find(account => account.id === card.id)).toMatchObject({ defaultPersonId: ana, paymentAccountId: checking.id, subtype: 'CREDIT_CARD' });
    expect((await service.getSnapshot()).accounts.find(account => account.id === checking.id)).toMatchObject({ type: 'BANK', subtype: 'CHECKING_ACCOUNT' });
  });

  it('rejects archived or unknown people and account identifiers without creating association audit records', async () => {
    const { service, repository, ana } = await setup();
    await service.savePerson({ id: ana, expectedVersion: 1, name: 'Ana fictícia', aliases: [], archived: true });
    const auditCount = repository.audit().length;
    for (const input of [
      { accountId: card.id, defaultPersonId: ana, paymentAccountId: null },
      { accountId: card.id, defaultPersonId: 'person-outside-profile', paymentAccountId: null },
      { accountId: 'account-outside-profile', defaultPersonId: null, paymentAccountId: null },
      { accountId: card.id, defaultPersonId: null, paymentAccountId: null, sql: 'untrusted' },
    ]) await expect(service.saveAccountSettings(input)).rejects.toThrow();
    expect(repository.audit()).toHaveLength(auditCount);
    expect((await service.getSnapshot()).accounts.find(account => account.id === card.id)?.defaultPersonId ?? null).toBeNull();
  });

  it('accepts a payment bank account for a card but rejects card-to-card, self, missing and bank-to-bank payment associations', async () => {
    const { service, repository } = await setup();
    const auditCount = repository.audit().length;
    for (const input of [
      { accountId: card.id, defaultPersonId: null, paymentAccountId: card.id },
      { accountId: card.id, defaultPersonId: null, paymentAccountId: secondCard.id },
      { accountId: card.id, defaultPersonId: null, paymentAccountId: 'account-outside-profile' },
      { accountId: checking.id, defaultPersonId: null, paymentAccountId: secondChecking.id },
    ]) await expect(service.saveAccountSettings(input)).rejects.toThrow();
    expect(repository.audit()).toHaveLength(auditCount);
    await service.saveAccountSettings({ accountId: card.id, defaultPersonId: null, paymentAccountId: checking.id });
    expect((await service.getSnapshot()).accounts.find(account => account.id === card.id)?.paymentAccountId).toBe(checking.id);
  });

  it('rolls back the association when its audit cannot be written', async () => {
    const { service, repository, ana } = await setup();
    const before = await service.getSnapshot();
    vi.spyOn(repository, 'addAudit').mockImplementationOnce(() => { throw new Error('Synthetic audit failure'); });
    await expect(service.saveAccountSettings({ accountId: card.id, defaultPersonId: ana, paymentAccountId: checking.id })).rejects.toThrow();
    const after = await service.getSnapshot();
    expect(after.accounts).toEqual(before.accounts);
    expect(after.audit).toEqual(before.audit);
  });

  it('keeps invoices separate from expense totals and preserves an explicit payment-account override on reimport', async () => {
    const { service, repository } = await setup();
    expect((await service.getSnapshot()).bills).toMatchObject([{ id: bill.id, accountId: card.id, totalAmountCents: 12000, dueDate: '2027-01-10' }]);
    expect(repository.expenses()).toEqual([]);
    expect((await service.getSnapshot()).pending).toEqual([]);
    await service.saveAccountSettings({ accountId: card.id, defaultPersonId: null, paymentAccountId: checking.id });
    await service.saveBillSettings({ billId: bill.id, paymentAccountId: secondChecking.id });
    await service.importStatement(period);
    expect((await service.getSnapshot()).bills).toMatchObject([{ id: bill.id, paymentAccountId: secondChecking.id }]);
    expect(repository.expenses()).toEqual([]);
    expect(repository.audit().some(entry => entry.entityId === bill.id)).toBe(true);
  });

  it('rejects invalid invoice payment associations without changing the source bill', async () => {
    const { service } = await setup();
    const before = (await service.getSnapshot()).bills;
    for (const input of [
      { billId: 'bill-outside-profile', paymentAccountId: checking.id },
      { billId: bill.id, paymentAccountId: card.id },
      { billId: bill.id, paymentAccountId: secondCard.id },
      { billId: bill.id, paymentAccountId: 'account-outside-profile' },
      { billId: bill.id, paymentAccountId: null, totalAmountCents: 1 },
    ]) await expect(service.saveBillSettings(input)).rejects.toThrow();
    expect((await service.getSnapshot()).bills).toEqual(before);
  });

  it('records unequal responsibility on the source card account without replacing the actual payer with the default responsible person', async () => {
    const { service, repository, owner, ana, bruno } = await setup();
    await service.saveAccountSettings({ accountId: card.id, defaultPersonId: ana, paymentAccountId: checking.id });
    const id = await service.saveExpense(expense(owner, { method: 'imported', movementId: purchase.id, shares: [{ personId: ana, amountCents: 8000 }, { personId: bruno, amountCents: 4000 }] }));
    const snapshot = await service.getSnapshot();
    expect(snapshot.expenses).toMatchObject([{ id, accountId: card.id, payerId: owner, amountCents: 12000, shares: [{ personId: expect.any(String), amountCents: expect.any(Number) }, { personId: expect.any(String), amountCents: expect.any(Number) }] }]);
    expect(snapshot.expenses[0].shares).toEqual(expect.arrayContaining([{ personId: ana, amountCents: 8000 }, { personId: bruno, amountCents: 4000 }]));
    expect(snapshot.pending).toEqual(expect.arrayContaining([{ fromId: ana, toId: owner, groupId: null, amountCents: 8000 }, { fromId: bruno, toId: owner, groupId: null, amountCents: 4000 }]));
    expect(snapshot.expenses.reduce((sum, row) => sum + row.amountCents, 0)).toBe(12000);
    expect(repository.movements()[0]).toMatchObject({ expenseId: id, billId: bill.id, status: 'linked' });
  });

  it('rejects a mismatched imported account atomically and allows a valid manual account assignment', async () => {
    const { service, repository, owner, ana } = await setup();
    const before = repository.audit().length;
    await expect(service.saveExpense(expense(owner, { method: 'imported', movementId: purchase.id, accountId: checking.id, shares: [{ personId: ana, amountCents: 12000 }] }))).rejects.toThrow();
    expect(repository.expenses()).toEqual([]);
    expect(repository.audit()).toHaveLength(before);
    expect(repository.movements()[0]).toMatchObject({ expenseId: null, status: 'review' });
    const id = await service.saveExpense(expense(owner, { accountId: checking.id, shares: [{ personId: ana, amountCents: 12000 }] }));
    expect(repository.expenses().find(row => row.id === id)?.accountId).toBe(checking.id);
    await expect(service.saveExpense(expense(owner, { accountId: 'account-outside-profile' }))).rejects.toThrow();
    expect(repository.expenses()).toHaveLength(1);
  });

  it('attaches the source account when linking an unassigned expense and rejects a conflicting manual account', async () => {
    const { service, repository, owner, ana } = await setup();
    const conflicting = await service.saveExpense(expense(owner, { accountId: checking.id, shares: [{ personId: ana, amountCents: 12000 }] }));
    await expect(service.reviewMovement({ key: crypto.randomUUID(), id: purchase.id, action: 'link', expenseId: conflicting })).rejects.toThrow();
    expect(repository.movements()[0]).toMatchObject({ expenseId: null, status: 'review' });
    const unassigned = await service.saveExpense(expense(owner, { shares: [{ personId: ana, amountCents: 12000 }] }));
    await service.reviewMovement({ key: crypto.randomUUID(), id: purchase.id, action: 'link', expenseId: unassigned });
    expect(repository.expenses().find(row => row.id === unassigned)?.accountId).toBe(card.id);
    expect(repository.movements()[0]).toMatchObject({ expenseId: unassigned, status: 'linked' });
  });
});
