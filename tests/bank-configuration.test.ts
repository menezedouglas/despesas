import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinanceService, type ServiceOptions } from '../src/application/service';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import type { BankAdapter } from '../src/bank/types';

const databases: LocalDatabase[] = [];
const now = () => new Date('2026-12-02T15:00:00.000Z');
const period = { dateFrom: '2026-01-01', dateTo: '2026-12-31' };
const configuredItems = ['synthetic-item-a', 'synthetic-item-b', 'synthetic-item-c', 'synthetic-item-d'];
const configuredAccounts = ['synthetic-account-a', 'synthetic-account-c'];
afterEach(() => { for (const database of databases.splice(0)) database.close(); });

function fakeBank() {
  return { importItems: vi.fn<BankAdapter['importItems']>().mockResolvedValue({ sourceUpdatedAt: null, selectionRequired: false }) };
}

async function savedConfiguration(itemIds = ['stale-item'], accountIds = ['saved-account']) {
  const database = await openDatabase();
  databases.push(database);
  const repository = new FinanceRepository(database);
  const initial = new FinanceService(repository, { environment: 'personal', now });
  await initial.configureBank({ itemIds, accountIds });
  return { repository };
}

function start(repository: FinanceRepository, options: Partial<ServiceOptions> = {}) {
  const bank = fakeBank();
  const service = new FinanceService(repository, { environment: 'personal', now, bank, bankConfigured: true, ...options });
  return { service, bank };
}

describe('bank startup configuration precedence', () => {
  it.each([{ savedItems: ['stale-item'] }, { savedItems: [] }])('recognizes all four configured items ahead of a saved selection $savedItems', async ({ savedItems }) => {
    const { repository } = await savedConfiguration(savedItems);
    const { service, bank } = start(repository, { itemIds: configuredItems, accountIds: configuredAccounts });
    expect((await service.getSnapshot()).bank).toMatchObject({ itemIds: configuredItems, accountIds: configuredAccounts });
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(configuredItems, configuredAccounts, expect.any(Function), period);
  });

  it('uses saved item and account choices when their startup options are absent', async () => {
    const { repository } = await savedConfiguration(['saved-item-a', 'saved-item-b'], ['saved-account-a']);
    const { service, bank } = start(repository);
    expect((await service.getSnapshot()).bank).toMatchObject({ itemIds: ['saved-item-a', 'saved-item-b'], accountIds: ['saved-account-a'] });
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(['saved-item-a', 'saved-item-b'], ['saved-account-a'], expect.any(Function), period);
  });

  it('does not erase saved account selection when only startup item IDs are provided', async () => {
    const { repository } = await savedConfiguration(['stale-item'], ['saved-account-a', 'saved-account-c']);
    const { service, bank } = start(repository, { itemIds: configuredItems });
    expect((await service.getSnapshot()).bank).toMatchObject({ itemIds: configuredItems, accountIds: ['saved-account-a', 'saved-account-c'] });
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(configuredItems, ['saved-account-a', 'saved-account-c'], expect.any(Function), period);
  });

  it('lets settings changes take effect immediately and survive restart without an environment selection', async () => {
    const { repository } = await savedConfiguration();
    const { service, bank } = start(repository, { itemIds: configuredItems, accountIds: configuredAccounts });
    await service.configureBank({ itemIds: ['chosen-item-a', 'chosen-item-b'], accountIds: ['chosen-account-b'] });
    expect((await service.getSnapshot()).bank).toMatchObject({ itemIds: ['chosen-item-a', 'chosen-item-b'], accountIds: ['chosen-account-b'] });
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(['chosen-item-a', 'chosen-item-b'], ['chosen-account-b'], expect.any(Function), period);
    const restarted = start(repository).service;
    expect((await restarted.getSnapshot()).bank).toMatchObject({ itemIds: ['chosen-item-a', 'chosen-item-b'], accountIds: ['chosen-account-b'] });
  });

  it('reapplies the explicit environment selection on a later startup without resurrecting saved items', async () => {
    const { repository } = await savedConfiguration();
    const initial = start(repository, { itemIds: configuredItems, accountIds: configuredAccounts }).service;
    await initial.configureBank({ itemIds: ['previous-session-item'], accountIds: ['previous-session-account'] });
    const { service, bank } = start(repository, { itemIds: configuredItems, accountIds: configuredAccounts });
    expect((await service.getSnapshot()).bank).toMatchObject({ itemIds: configuredItems, accountIds: configuredAccounts });
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(configuredItems, configuredAccounts, expect.any(Function), period);
    expect((await service.getSnapshot()).bank.itemIds).not.toContain('previous-session-item');
  });

  it('treats an explicitly empty item list as disabling saved items rather than falling back to them', async () => {
    const { repository } = await savedConfiguration();
    const { service, bank } = start(repository, { itemIds: [] });
    expect((await service.getSnapshot()).bank.itemIds).toEqual([]);
    await expect(service.importStatement(period)).rejects.toThrow(/itemIds/);
    expect(bank.importItems).not.toHaveBeenCalled();
  });

  it('treats explicitly empty account IDs as discovery even when an older account selection exists', async () => {
    const { repository } = await savedConfiguration();
    const { service, bank } = start(repository, { itemIds: configuredItems, accountIds: [] });
    expect((await service.getSnapshot()).bank.accountIds).toEqual([]);
    await service.importStatement(period);
    expect(bank.importItems).toHaveBeenCalledWith(configuredItems, [], expect.any(Function), period);
  });
});
