import { describe, expect, it } from 'vitest';
import { amountToCents, bankDate, PluggyClient } from '../src/bank/client';
import { DemoBankAdapter } from '../src/bank/demo';
import { BankError } from '../src/bank/types';
import type { BankImportPage, BankRequest, BankResponse, BankTransport } from '../src/bank/types';

const now = () => new Date('2026-12-02T15:00:00.000Z');
const item = { id: 'item-a', status: 'UPDATED', consentExpiresAt: '2027-01-01T00:00:00Z', lastUpdatedAt: '2026-12-01T12:00:00Z' };
const account = { id: 'account-a', itemId: 'item-a', name: 'Synthetic account', type: 'BANK', currencyCode: 'BRL' };
const purchase = { id: 'transaction-a', accountId: 'account-a', date: '2026-12-01T00:00:00.000Z', description: 'Synthetic restaurant', amount: -120, currencyCode: 'BRL', type: 'DEBIT', updatedAt: '2026-12-02T12:00:00Z' };

function harness(override?: (request: BankRequest, index: number) => BankResponse | undefined) {
  const requests: BankRequest[] = [];
  const transport: BankTransport = async request => {
    requests.push(request);
    const custom = override?.(request, requests.length);
    if (custom) return custom;
    const url = new URL(request.url);
    if (url.pathname === '/auth') return { status: 200, body: { apiKey: 'synthetic-api-key' } };
    if (url.pathname === '/items/item-a') return { status: 200, body: item };
    if (url.pathname === '/accounts') return { status: 200, body: { results: [account], totalPages: 1 } };
    if (url.pathname === '/bills') return { status: 200, body: { results: [], totalPages: 0 } };
    if (url.pathname === '/v2/transactions') return { status: 200, body: { results: [purchase], next: null } };
    throw new Error('Unexpected synthetic route');
  };
  const client = new PluggyClient({ clientId: 'synthetic-client', clientSecret: 'synthetic-secret', transport, now });
  return { client, requests };
}

describe('Pluggy read-only import', () => {
  it('authenticates once, reads configured items only and preserves signed financial semantics', async () => {
    const { client, requests } = harness();
    const pages: BankImportPage[] = [];
    const result = await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(result).toEqual({ sourceUpdatedAt: item.lastUpdatedAt, selectionRequired: false });
    expect(pages[0].accounts[0]).toMatchObject({ itemId: 'item-a', externalId: 'account-a', type: 'BANK', currency: 'BRL' });
    expect(pages[1].movements[0]).toMatchObject({ date: '2026-12-01', amountCents: -12000, nature: 'DEBIT', status: 'review', expenseId: null });
    expect(requests.filter(request => request.url.endsWith('/auth'))).toHaveLength(1);
    expect(requests.some(request => new URL(request.url).pathname === '/v2/items')).toBe(false);
    expect(requests.every(request => request.method === 'GET' || request.url.endsWith('/auth'))).toBe(true);
    expect(requests.filter(request => request.method === 'GET').every(request => request.headers['X-API-KEY'] === 'synthetic-api-key')).toBe(true);
    await client.importItems(['item-a'], ['account-a'], () => {});
    expect(requests.filter(request => request.url.endsWith('/auth'))).toHaveLength(1);
  });

  it('discovers accounts without reading transactions before the owner selects accounts', async () => {
    const { client, requests } = harness();
    const pages: BankImportPage[] = [];
    await expect(client.importItems(['item-a'], [], page => { pages.push(page); })).resolves.toMatchObject({ selectionRequired: true });
    expect(pages[0].accounts).toHaveLength(1);
    expect(requests.some(request => request.url.includes('/v2/transactions'))).toBe(false);
  });

  it('sends only accountId on the initial cursor request while retaining account pagination', async () => {
    const { client, requests } = harness(request => {
      const url = new URL(request.url);
      if (url.pathname === '/v2/transactions' && [...url.searchParams.keys()].some(key => !['accountId', 'after'].includes(key))) {
        return { status: 400, body: { code: 400, codeDescription: 'INVALID_PARAMETERS', message: 'Unknown transaction query parameter' } };
      }
    });
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).resolves.toMatchObject({ selectionRequired: false });
    const transactions = requests.filter(request => new URL(request.url).pathname === '/v2/transactions');
    expect(transactions).toHaveLength(1);
    expect([...new URL(transactions[0].url).searchParams.entries()]).toEqual([['accountId', 'account-a']]);
    const accounts = requests.find(request => new URL(request.url).pathname === '/accounts')!;
    expect(Object.fromEntries(new URL(accounts.url).searchParams)).toEqual({ itemId: 'item-a', page: '1', pageSize: '500' });
  });

  it('follows the complete next query unchanged at the same endpoint and account', async () => {
    const query = '?accountId=account-a&after=cGFnZS0y%3D%3D';
    const { client, requests } = harness(request => {
      const url = new URL(request.url);
      if (url.pathname !== '/v2/transactions') return;
      return url.searchParams.has('after')
        ? { status: 200, body: { results: [{ ...purchase, id: 'transaction-b' }], next: null } }
        : { status: 200, body: { results: [purchase], next: query } };
    });
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(requests.filter(request => request.url.includes('/v2/transactions'))[1].url).toBe(`https://api.pluggy.ai/v2/transactions${query}`);
    expect(pages.flatMap(page => page.movements)).toHaveLength(2);
    expect(new Set(pages.flatMap(page => page.movements).map(movement => movement.id)).size).toBe(2);
  });

  it('allows safe upsert replay after a second page fails without inventing purchase identities', async () => {
    let fail = true;
    const { client } = harness(request => {
      const url = new URL(request.url);
      if (url.pathname !== '/v2/transactions') return;
      if (url.searchParams.has('after')) return fail
        ? { status: 503, body: {} }
        : { status: 200, body: { results: [{ ...purchase, id: 'transaction-b' }], next: null } };
      return { status: 200, body: { results: [purchase], next: '?accountId=account-a&after=page-two' } };
    });
    const persisted = new Map();
    const persist = (page: BankImportPage) => { for (const movement of page.movements) persisted.set(movement.id, movement); };
    await expect(client.importItems(['item-a'], ['account-a'], persist)).rejects.toMatchObject({ code: 'REMOTE' });
    expect(persisted.size).toBe(1);
    fail = false;
    await client.importItems(['item-a'], ['account-a'], persist);
    expect(persisted.size).toBe(2);
    expect([...persisted.values()].map(movement => movement.externalId)).toEqual(['transaction-a', 'transaction-b']);
  });

  it.each([
    'https://attacker.invalid/steal?accountId=account-a&after=x',
    '//attacker.invalid/steal',
    '?accountId=account-b&after=x',
    '?accountId=account-a&accountId=account-b&after=x',
    '?accountId=account-a&after=x#fragment',
    '?accountId=account-a&after=x&redirect=https://attacker.invalid',
    '?accountId=account-a',
    '?accountId=account-a&after=x&pageSize=500',
  ])('rejects unsafe pagination %s without leaking credentials', async next => {
    const { client, requests } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [purchase], next } } : undefined);
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code: 'INVALID_DATA' });
    expect(requests.every(request => new URL(request.url).origin === 'https://api.pluggy.ai')).toBe(true);
    expect(requests.filter(request => request.url.includes('/v2/transactions'))).toHaveLength(1);
  });

  it('rejects repeated pagination instead of looping forever', async () => {
    const { client } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [purchase], next: '?accountId=account-a&after=x' } } : undefined);
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code: 'INVALID_DATA' });
  });

  it('keeps credits and refunds as credit movements with the original sign', async () => {
    const { client } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [{ ...purchase, amount: 35, type: 'CREDIT' }], next: null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(pages[1].movements[0]).toMatchObject({ amountCents: 3500, nature: 'CREDIT', expenseId: null, status: 'review' });
  });

  it('preserves credit-card purchase/refund signs and the provider type independently', async () => {
    const { client } = harness(request => {
      if (new URL(request.url).pathname === '/accounts') return { status: 200, body: { results: [{ ...account, type: 'CREDIT' }] } };
      if (request.url.includes('/v2/transactions')) return { status: 200, body: { results: [{ ...purchase, amount: 120 }, { ...purchase, id: 'refund', amount: -35, type: 'CREDIT' }], next: null } };
    });
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(pages[0].accounts[0].type).toBe('CREDIT');
    expect(pages[1].movements.map(movement => [movement.amountCents, movement.nature])).toEqual([[12000, 'DEBIT'], [-3500, 'CREDIT']]);
  });

  it.each([
    ['PIX entre contas próprias', undefined, 'TRANSFER'],
    ['Transferência entre contas', undefined, 'TRANSFER'],
    ['TED MESMA TITULARIDADE', undefined, 'TRANSFER'],
    ['Synthetic own-account transfer', 'Transfer - Same Person', 'TRANSFER'],
    ['PGTO FATURA CARTAO', undefined, 'INVOICE'],
    ['Pagamento da fatura', undefined, 'INVOICE'],
    ['Synthetic bill payment', 'Credit card payment', 'INVOICE'],
    ['Estorno de compra', undefined, 'REFUND'],
    ['Synthetic refund', 'Refund', 'REFUND'],
  ])('holds an explicit non-expense source for review: %s', async (description, category, expectedNature) => {
    const { client } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [{ ...purchase, description, category }], next: null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(pages[1].movements[0]).toMatchObject({ nature: expectedNature, sourceType: 'DEBIT', amountCents: -12000, status: 'review', expenseId: null });
  });

  it('does not guess that an ordinary merchant Pix is a transfer or silently register it', async () => {
    const { client } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [{ ...purchase, description: 'PIX Restaurante da Praça', category: 'Restaurants' }], next: null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['account-a'], page => { pages.push(page); });
    expect(pages[1].movements[0]).toMatchObject({ nature: 'DEBIT', sourceType: 'DEBIT', status: 'review', expenseId: null });
  });

  it('detects authorization expiry even if an item still says UPDATED', async () => {
    const { client, requests } = harness(request => request.url.includes('/items/') ? { status: 200, body: { ...item, consentExpiresAt: '2026-01-01T00:00:00Z' } } : undefined);
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code: 'CONSENT_EXPIRED' });
    expect(requests.some(request => request.url.includes('/accounts'))).toBe(false);
  });

  it('checks consent again when an account list unexpectedly becomes empty', async () => {
    let itemReads = 0;
    const { client } = harness(request => {
      if (request.url.includes('/items/')) return { status: 200, body: ++itemReads === 1 ? item : { ...item, consentExpiresAt: '2026-01-01T00:00:00Z' } };
      if (request.url.includes('/accounts')) return { status: 200, body: { results: [] } };
    });
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code: 'CONSENT_EXPIRED' });
    expect(itemReads).toBe(2);
  });

  it('publishes discovered accounts and explains how to replace a stale selection without importing it', async () => {
    const { client, requests } = harness();
    const pages: BankImportPage[] = [];
    const failure = await client.importItems(['item-a'], ['old-account'], page => { pages.push(page); }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BankError);
    expect(failure).toMatchObject({ code: 'DISCONNECTED', message: expect.stringContaining('Preferências > Meu Pluggy') });
    expect(failure).toMatchObject({ message: expect.stringContaining('PLUGGY_ACCOUNT_IDS') });
    expect(failure).toMatchObject({ message: expect.stringContaining('limpe a seleção') });
    expect(pages.flatMap(page => page.accounts).map(found => found.externalId)).toEqual(['account-a']);
    expect(pages.flatMap(page => page.movements)).toEqual([]);
    expect(requests.some(request => new URL(request.url).pathname === '/v2/transactions')).toBe(false);
  });

  it('renews an expired temporary key once and retries only the failed read', async () => {
    let failedOnce = false;
    const { client, requests } = harness(request => {
      if (request.url.includes('/accounts') && !failedOnce) { failedOnce = true; return { status: 401, body: {} }; }
    });
    await client.importItems(['item-a'], ['account-a'], () => {});
    expect(requests.filter(request => request.url.endsWith('/auth'))).toHaveLength(2);
    expect(requests.filter(request => request.url.includes('/accounts'))).toHaveLength(2);
  });

  it('limits key-renewal retries and distinguishes a rejected temporary key', async () => {
    const { client, requests } = harness(request => request.url.includes('/accounts') ? { status: 401, body: {} } : undefined);
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code: 'API_KEY_EXPIRED' });
    expect(requests.filter(request => request.url.endsWith('/auth'))).toHaveLength(2);
  });

  it.each([
    [429, {}, 'RATE_LIMIT'],
    [401, { codeDescription: 'CLIENT_SECRET_EXPIRED' }, 'CREDENTIALS_EXPIRED'],
    [401, {}, 'CREDENTIALS'],
    [403, {}, 'CREDENTIALS'],
  ])('classifies authentication failure %s as %s', async (status, body, code) => {
    const { client } = harness(request => request.url.endsWith('/auth') ? { status: status as number, body } : undefined);
    await expect(client.importItems(['item-a'], ['account-a'], () => {})).rejects.toMatchObject({ code });
  });

  it('reports a network failure without echoing transport errors or credentials', async () => {
    const client = new PluggyClient({ clientId: 'synthetic-client', clientSecret: 'synthetic-private-value', now, transport: async () => { throw new Error('synthetic-private-value'); } });
    const error = await client.importItems(['item-a'], ['account-a'], () => {}).catch(error => error);
    expect(error).toBeInstanceOf(BankError);
    expect(error.code).toBe('NETWORK');
    expect(error.message).not.toContain('synthetic-private-value');
  });

  it.each([
    ['/auth', 'autenticar'],
    ['/items/item-a', 'consultar conexão'],
    ['/accounts', 'consultar contas'],
    ['/v2/transactions', 'consultar movimentações'],
  ])('distinguishes invalid requests from remote failures at %s with safe diagnostics', async (path, operation) => {
    for (const status of [400, 500]) {
      const sensitive = 'synthetic-private-api-key account-a item-a synthetic-client-secret';
      const { client } = harness(request => new URL(request.url).pathname === path ? {
        status,
        body: { code: status, codeDescription: status === 400 ? 'INVALID_PARAMETERS' : 'UNKNOWN_PRIVATE_CODE', message: sensitive, data: { accountId: 'account-a', clientSecret: 'synthetic-client-secret' } },
      } : undefined);
      const failure = await client.importItems(['item-a'], ['account-a'], () => {}).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(BankError);
      expect(failure).toMatchObject({ code: status === 400 ? 'INVALID_REQUEST' : 'REMOTE' });
      const message = (failure as Error).message;
      expect(message).toContain(operation);
      expect(message).toContain(`HTTP ${status}`);
      if (status === 400) expect(message).toContain('INVALID_PARAMETERS');
      for (const secret of ['synthetic-private-api-key', 'account-a', 'item-a', 'synthetic-client-secret', 'UNKNOWN_PRIVATE_CODE']) {
        expect(message).not.toContain(secret);
        expect(JSON.stringify(failure)).not.toContain(secret);
      }
    }
  });

  it('does not expose an unrecognized provider code or body in an HTTP 400 diagnostic', async () => {
    const sensitive = 'INVALID_PARAMETERS private-account-id private-secret';
    const { client } = harness(request => new URL(request.url).pathname === '/v2/transactions' ? { status: 400, body: { codeDescription: sensitive, message: sensitive } } : undefined);
    const failure = await client.importItems(['item-a'], ['account-a'], () => {}).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: 'INVALID_REQUEST', message: expect.stringContaining('HTTP 400') });
    expect((failure as Error).message).not.toContain('INVALID_PARAMETERS');
    expect((failure as Error).message).not.toContain('private-account-id');
    expect((failure as Error).message).not.toContain('private-secret');
  });

  it('rejects malformed foreign-account transaction DTOs before publishing the page', async () => {
    const { client } = harness(request => request.url.includes('/v2/transactions') ? { status: 200, body: { results: [{ ...purchase, accountId: 'account-b' }], next: null } } : undefined);
    const pages: BankImportPage[] = [];
    await expect(client.importItems(['item-a'], ['account-a'], page => { pages.push(page); })).rejects.toMatchObject({ code: 'INVALID_DATA' });
    expect(pages.flatMap(page => page.movements)).toHaveLength(0);
  });

  it('preserves provider calendar days and rejects impossible financial dates', () => {
    expect(bankDate('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
    expect(() => bankDate('2026-02-30T00:00:00.000Z')).toThrow(BankError);
    expect(() => bankDate('yesterday')).toThrow(BankError);
  });

  it('accepts exact cents and rejects sub-cent and unsafe values', () => {
    expect(amountToCents(-0.29)).toBe(-29);
    expect(amountToCents(1.01)).toBe(101);
    expect(() => amountToCents(1.005)).toThrow(BankError);
    expect(() => amountToCents(10_000_000_001)).toThrow(BankError);
    expect(() => amountToCents(Number.MAX_SAFE_INTEGER)).toThrow(BankError);
  });

  it('uses independent purely fictitious pages in the demo with stable identities', async () => {
    const adapter = new DemoBankAdapter();
    const pages: BankImportPage[] = [];
    const otherPages: BankImportPage[] = [];
    await adapter.importItems([], [], page => { pages.push(page); });
    pages[0].movements[0].description = 'Changed in one session';
    await new DemoBankAdapter().importItems([], [], page => { otherPages.push(page); });
    expect(otherPages.flatMap(page => page.movements)).toHaveLength(7);
    expect(otherPages[0].movements[0].description).toBe('Restaurante da Praça');
    expect(otherPages[0].movements[0].id).toBe(pages[0].movements[0].id);
  });
});
