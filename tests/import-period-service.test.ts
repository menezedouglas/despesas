import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinanceService } from '../src/application/service';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import type { BankAdapter, BankImportResult, BankPageHandler } from '../src/bank/types';
import type { BankAccount, BankBill, BankMovement, ImportPeriod } from '../src/shared/model';

const databases: LocalDatabase[] = [];
const now = () => new Date('2026-12-02T15:00:00.000Z');
const december: ImportPeriod = { dateFrom: '2026-12-01', dateTo: '2026-12-31' };
const november: ImportPeriod = { dateFrom: '2026-11-01', dateTo: '2026-11-30' };
afterEach(() => { for (const database of databases.splice(0)) database.close(); });
const account: BankAccount = { id: 'local-period-account', itemId: 'synthetic-item', externalId: 'account-source', name: 'Conta fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currency: 'BRL' };
function movement(id: string, date: string): BankMovement { return { id, itemId: account.itemId, accountId: account.id, externalId: id, date, description: 'Movimento fictício', amountCents: -1000, currency: 'BRL', nature: 'DEBIT', sourceType: 'DEBIT', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: null }; }
type ImportFunction = (itemIds: string[], accountIds: string[], onPage: BankPageHandler, period?: ImportPeriod) => Promise<BankImportResult>;
async function setup(implementation?: ImportFunction, selectedAccounts = [account.externalId]) {
  const database = await openDatabase(); databases.push(database);
  const repository = new FinanceRepository(database);
  const importItems = vi.fn<ImportFunction>(implementation ?? (async () => ({ sourceUpdatedAt: null, selectionRequired: false })));
  const bank: BankAdapter = { importItems };
  const service = new FinanceService(repository, { environment: 'personal', now, bank, bankConfigured: true, itemIds: [account.itemId], accountIds: selectedAccounts });
  return { service, repository, importItems };
}

describe('explicit statement import periods', () => {
  it('requires a valid ordered calendar interval before calling the bank or altering local import state', async () => {
    const { service, repository, importItems } = await setup();
    const invalid: unknown[] = [undefined, {}, { dateFrom: '2026-02-30', dateTo: '2026-03-01' }, { dateFrom: '2026-12-31', dateTo: '2026-12-01' }, { dateFrom: '2026-12-01', dateTo: '2026-12-31', environment: 'personal' }, { dateFrom: '2026-12-01T00:00:00Z', dateTo: '2026-12-31' }];
    for (const value of invalid) await expect(service.importStatement(value as ImportPeriod)).rejects.toThrow();
    expect(importItems).not.toHaveBeenCalled();
    expect(repository.accounts()).toEqual([]);
    expect(repository.movements()).toEqual([]);
    expect((await service.getSnapshot()).bank.lastImportAt).toBeNull();
  });

  it('passes the exact confirmed interval to the adapter and marks it complete only after all its pages', async () => {
    const { service, importItems } = await setup(async (_items, _accounts, onPage) => {
      await onPage({ accounts: [account], movements: [movement('first-day', december.dateFrom)] });
      await onPage({ accounts: [], movements: [movement('last-day', december.dateTo)] });
      return { sourceUpdatedAt: '2026-12-02T12:00:00Z', selectionRequired: false };
    });
    await service.importStatement(december);
    expect(importItems).toHaveBeenCalledWith([account.itemId], [account.externalId], expect.any(Function), december);
    const snapshot = await service.getSnapshot();
    expect(snapshot.movements).toHaveLength(2);
    expect(snapshot.bank).toMatchObject({ lastPeriod: december, lastImportAt: now().toISOString(), sourceUpdatedAt: '2026-12-02T12:00:00Z' });
  });

  it('keeps only inclusive in-period rows from an adapter page and retains previously imported months', async () => {
    const rows = [movement('before', '2026-11-30'), movement('start', '2026-12-01'), movement('end', '2026-12-31'), movement('after', '2027-01-01')];
    const { service, repository } = await setup(async (_items, _accounts, onPage) => {
      await onPage({ accounts: [account], movements: rows });
      return { sourceUpdatedAt: null, selectionRequired: false };
    });
    await service.importStatement(november);
    expect(repository.movements().map(row => row.id)).toEqual(['before']);
    await service.importStatement(december);
    expect(repository.movements().map(row => row.id)).toEqual(expect.arrayContaining(['before','start','end']));
    expect(repository.movements()).toHaveLength(3);
    expect(repository.movements().some(row => row.id === 'after')).toBe(false);
  });

  it('preserves a completed interval marker when the next interval fails and safely replays its completed first page', async () => {
    let current: 'initial' | 'failing' | 'retry' = 'initial';
    const { service, repository } = await setup(async (_items, _accounts, onPage) => {
      if (current === 'initial') {
        await onPage({ accounts: [account], movements: [movement('november-row', '2026-11-10')] });
        return { sourceUpdatedAt: '2026-11-30T12:00:00Z', selectionRequired: false };
      }
      await onPage({ accounts: [account], movements: [movement('december-first', '2026-12-01')] });
      if (current === 'failing') throw new Error('Synthetic second page failure');
      await onPage({ accounts: [], movements: [movement('december-second', '2026-12-02')] });
      return { sourceUpdatedAt: '2026-12-02T12:00:00Z', selectionRequired: false };
    });
    await service.importStatement(november);
    const previous = (await service.getSnapshot()).bank;
    current = 'failing';
    await expect(service.importStatement(december)).rejects.toThrow();
    expect((await service.getSnapshot()).bank).toMatchObject({ lastPeriod: november, lastImportAt: previous.lastImportAt, sourceUpdatedAt: previous.sourceUpdatedAt });
    expect(repository.movements().map(row => row.id)).toEqual(expect.arrayContaining(['november-row','december-first']));
    current = 'retry'; await service.importStatement(december);
    expect(repository.movements()).toHaveLength(3);
    expect((await service.getSnapshot()).bank.lastPeriod).toEqual(december);
  });

  it('can discover accounts for a confirmed period without claiming a completed transaction import', async () => {
    const { service, importItems } = await setup(async (_items, _accounts, onPage) => {
      await onPage({ accounts: [account], movements: [] });
      return { sourceUpdatedAt: null, selectionRequired: true };
    }, []);
    await service.importStatement(december);
    expect(importItems).toHaveBeenCalledWith([account.itemId], [], expect.any(Function), december);
    const snapshot = await service.getSnapshot();
    expect(snapshot.accounts).toHaveLength(1);
    expect(snapshot.movements).toEqual([]);
    expect(snapshot.bank.lastImportAt).toBeNull();
    expect(snapshot.bank.lastPeriod ?? null).toBeNull();
    expect(snapshot.bank.message).toMatch(/Selecione as contas/);
  });

  it('retains future-due bill metadata needed by period purchases and surfaces optional-product warnings', async () => {
    const card: BankAccount = { ...account, id: 'local-card', externalId: 'card-source', type: 'CREDIT', subtype: 'CREDIT_CARD' };
    const bill: BankBill = { id: 'future-due-bill', itemId: card.itemId, accountId: card.id, externalId: 'future-source', dueDate: '2027-01-10', closingDate: '2027-01-02', totalAmountCents: 1000, currency: 'BRL' };
    const { service } = await setup(async (_items, _accounts, onPage) => {
      const page = { accounts: [card], movements: [{ ...movement('card-purchase', '2026-12-02'), accountId: card.id, billId: bill.id }], bills: [bill] };
      await onPage(page);
      return { sourceUpdatedAt: null, selectionRequired: false, warnings: ['Detalhes de uma fatura não estão disponíveis na origem.'] };
    }, [card.externalId]);
    await service.importStatement(december);
    const snapshot = await service.getSnapshot();
    expect(snapshot.bills).toMatchObject([{ id: bill.id, dueDate: '2027-01-10' }]);
    expect(snapshot.movements).toMatchObject([{ id: 'card-purchase', billId: bill.id }]);
    expect(snapshot.expenses).toEqual([]);
    expect(snapshot.bank.message).toMatch(/Detalhes de uma fatura/);
  });
});
