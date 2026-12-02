import { describe, expect, it } from 'vitest';
import { PluggyClient } from '../src/bank/client';
import { accountIdentity, movementIdentity, type BankImportPage, type BankRequest, type BankTransport } from '../src/bank/types';

const itemIds = ['synthetic-item-a', 'synthetic-item-b', 'synthetic-item-c', 'synthetic-item-d'];
const accountIds = ['synthetic-account-a', 'synthetic-account-b', 'synthetic-account-c', 'synthetic-account-d'];
const now = () => new Date('2026-12-02T15:00:00.000Z');

function multipleItemTransport() {
  const requests: BankRequest[] = [];
  const transport: BankTransport = async request => {
    requests.push(request);
    const url = new URL(request.url);
    if (url.pathname === '/auth') return { status: 200, body: { apiKey: 'synthetic-multi-item-api-key' } };
    if (url.pathname.startsWith('/items/')) {
      const itemId = url.pathname.slice('/items/'.length);
      const index = itemIds.indexOf(itemId);
      if (index < 0) throw new Error('Unexpected synthetic item');
      return { status: 200, body: { id: itemId, status: 'UPDATED', lastUpdatedAt: `2026-12-01T${10 + index}:00:00.000Z`, consentExpiresAt: '2027-01-01T00:00:00Z' } };
    }
    if (url.pathname === '/accounts') {
      const itemId = url.searchParams.get('itemId')!;
      const index = itemIds.indexOf(itemId);
      if (index < 0) throw new Error('Unexpected synthetic account item');
      return { status: 200, body: { results: [{ id: accountIds[index], itemId, name: `Conta fictícia ${index + 1}`, type: 'BANK', currencyCode: 'BRL' }], totalPages: 1 } };
    }
    if (url.pathname === '/v2/transactions') {
      const accountId = url.searchParams.get('accountId')!;
      if (!accountIds.includes(accountId)) throw new Error('Unexpected synthetic transaction account');
      // The provider ID deliberately repeats across accounts to verify contextual identity.
      return { status: 200, body: { results: [{ id: 'shared-provider-transaction-id', accountId, description: 'Compra fictícia', amount: -12, currencyCode: 'BRL', type: 'DEBIT', date: '2026-12-01T00:00:00.000Z' }], next: null } };
    }
    throw new Error('Unexpected synthetic route');
  };
  const client = new PluggyClient({ clientId: 'synthetic-client', clientSecret: 'synthetic-secret', now, transport });
  return { client, requests };
}

describe('multiple configured bank items', () => {
  it('discovers the accounts of all four items without requesting movements before selection', async () => {
    const { client, requests } = multipleItemTransport();
    const pages: BankImportPage[] = [];
    const result = await client.importItems(itemIds, [], page => { pages.push(page); });
    const accounts = pages.flatMap(page => page.accounts);
    expect(result).toEqual({ selectionRequired: true, sourceUpdatedAt: '2026-12-01T13:00:00.000Z' });
    expect(accounts.map(account => account.itemId)).toEqual(itemIds);
    expect(accounts.map(account => account.externalId)).toEqual(accountIds);
    expect(accounts.map(account => account.id)).toEqual(itemIds.map((itemId, index) => accountIdentity(itemId, accountIds[index])));
    expect(new Set(accounts.map(account => account.id)).size).toBe(4);
    expect(requests.filter(request => new URL(request.url).pathname === '/accounts').map(request => new URL(request.url).searchParams.get('itemId'))).toEqual(itemIds);
    expect(requests.filter(request => new URL(request.url).pathname === '/auth')).toHaveLength(1);
    expect(requests.some(request => new URL(request.url).pathname === '/v2/transactions')).toBe(false);
  });

  it('discovers every item but reads only the selected accounts across different items without mixing their IDs', async () => {
    const { client, requests } = multipleItemTransport();
    const pages: BankImportPage[] = [];
    const chosen = [accountIds[0], accountIds[2]];
    await expect(client.importItems(itemIds, chosen, page => { pages.push(page); })).resolves.toMatchObject({ selectionRequired: false });
    const accounts = pages.flatMap(page => page.accounts);
    const movements = pages.flatMap(page => page.movements);
    expect(accounts).toHaveLength(4);
    expect(movements).toHaveLength(2);
    expect(requests.filter(request => new URL(request.url).pathname === '/v2/transactions').map(request => new URL(request.url).searchParams.get('accountId'))).toEqual(chosen);
    expect(movements.map(movement => movement.itemId)).toEqual([itemIds[0], itemIds[2]]);
    expect(movements.map(movement => movement.accountId)).toEqual([accountIdentity(itemIds[0], accountIds[0]), accountIdentity(itemIds[2], accountIds[2])]);
    expect(movements.map(movement => movement.id)).toEqual([movementIdentity(itemIds[0], accountIds[0], 'shared-provider-transaction-id'), movementIdentity(itemIds[2], accountIds[2], 'shared-provider-transaction-id')]);
    expect(new Set(movements.map(movement => movement.id)).size).toBe(2);
    expect(requests.filter(request => new URL(request.url).pathname === '/auth')).toHaveLength(1);
    expect(requests.filter(request => request.method === 'GET').every(request => request.headers['X-API-KEY'] === 'synthetic-multi-item-api-key')).toBe(true);
  });

  it('reuses one API key across all items and repeat imports while preserving stable contextual movement IDs', async () => {
    const { client, requests } = multipleItemTransport();
    const collect = async () => {
      const movements: string[] = [];
      await client.importItems(itemIds, accountIds, page => { movements.push(...page.movements.map(movement => movement.id)); });
      return movements;
    };
    const first = await collect();
    const repeated = await collect();
    expect(first).toHaveLength(4);
    expect(new Set(first).size).toBe(4);
    expect(repeated).toEqual(first);
    expect(requests.filter(request => new URL(request.url).pathname === '/auth')).toHaveLength(1);
    expect(requests.filter(request => new URL(request.url).pathname === '/accounts')).toHaveLength(8);
    expect(requests.filter(request => new URL(request.url).pathname === '/v2/transactions')).toHaveLength(8);
    expect(requests.some(request => new URL(request.url).pathname === '/v2/items')).toBe(false);
  });
});
