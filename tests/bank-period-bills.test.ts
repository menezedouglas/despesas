import { describe, expect, it } from 'vitest';
import { PluggyClient } from '../src/bank/client';
import { DemoBankAdapter } from '../src/bank/demo';
import { accountIdentity, BankError } from '../src/bank/types';
import type { BankImportPage, BankRequest, BankResponse, BankTransport } from '../src/bank/types';

const now = () => new Date('2026-12-02T15:00:00Z');
const period = { dateFrom: '2026-11-01', dateTo: '2026-11-30' };
const item = { id: 'item-a', status: 'UPDATED' };
const bankAccount = { id: 'bank-a', itemId: 'item-a', name: 'Conta corrente fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currencyCode: 'BRL' };
const cardAccount = { id: 'card-a', itemId: 'item-a', name: 'Cartão fictício', type: 'CREDIT', subtype: 'CREDIT_CARD', currencyCode: 'BRL' };
const movement = (id: string, date = '2026-11-15T00:00:00.000Z', accountId = 'card-a') => ({ id, accountId, date, description: 'Compra fictícia', amount: 120, type: 'DEBIT', currencyCode: 'BRL', creditCardMetadata: { billId: 'bill-a', cardNumber: '1234' } });
const bill = { id: 'bill-a', dueDate: '2026-12-10T00:00:00', billClosingDate: '2026-12-01T00:00:00', totalAmount: 120, totalAmountCurrencyCode: 'BRL' };

function setup(override?: (request: BankRequest) => BankResponse | undefined, accounts = [bankAccount, cardAccount]) {
  const requests: BankRequest[] = [];
  const transport: BankTransport = async request => {
    requests.push(request);
    const custom = override?.(request);
    if (custom) return custom;
    const url = new URL(request.url);
    if (url.pathname === '/auth') return { status: 200, body: { apiKey: 'synthetic-key' } };
    if (url.pathname === '/items/item-a') return { status: 200, body: item };
    if (url.pathname === '/accounts') return { status: 200, body: { results: accounts, totalPages: 1 } };
    if (url.pathname === '/bills') return { status: 200, body: { results: [bill], totalPages: 1, page: 1 } };
    if (url.pathname === '/v2/transactions') return { status: 200, body: { results: [movement('transaction-a', undefined, url.searchParams.get('accountId')!)], next: null } };
    throw new Error('Unexpected synthetic route');
  };
  return { requests, client: new PluggyClient({ clientId: 'synthetic-client', clientSecret: 'synthetic-secret', transport, now }) };
}

describe('bank import period and card invoices', () => {
  it('sends only the documented calendar-period filters to the transaction cursor endpoint', async () => {
    const { client, requests } = setup();
    await client.importItems(['item-a'], ['bank-a'], () => {}, period);
    const query = new URL(requests.find(request => new URL(request.url).pathname === '/v2/transactions')!.url).searchParams;
    expect(Object.fromEntries(query)).toEqual({ accountId: 'bank-a', dateFrom: period.dateFrom, dateTo: period.dateTo });
    expect(requests.some(request => new URL(request.url).pathname === '/bills')).toBe(false);
  });

  it('preserves account subtype and associates a card movement only with its scoped provider bill', async () => {
    const { client } = setup();
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.accounts)).toMatchObject([{ subtype: 'CHECKING_ACCOUNT' }, { subtype: 'CREDIT_CARD' }]);
    const invoices = pages.flatMap(page => page.bills ?? []);
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ itemId: 'item-a', accountId: accountIdentity('item-a','card-a'), externalId: 'bill-a', dueDate: '2026-12-10', closingDate: '2026-12-01', totalAmountCents: 12000, currency: 'BRL' });
    expect(invoices[0]).not.toHaveProperty('paymentAccountId');
    expect(pages.flatMap(page => page.movements)[0]).toMatchObject({ billId: invoices[0].id, amountCents: 12000, sourceType: 'DEBIT' });
    expect(JSON.stringify(pages)).not.toContain('1234');
  });

  it('paginates card bills with page/pageSize and keeps future due-date metadata for period purchases', async () => {
    const { client, requests } = setup(request => {
      const url = new URL(request.url);
      if (url.pathname !== '/bills') return;
      return { status: 200, body: { page: Number(url.searchParams.get('page')), totalPages: 2, results: [{ ...bill, id: url.searchParams.get('page') === '1' ? 'bill-a' : 'bill-b' }] } };
    });
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.bills ?? [])).toHaveLength(2);
    const queries = requests.filter(request => new URL(request.url).pathname === '/bills').map(request => Object.fromEntries(new URL(request.url).searchParams));
    expect(queries).toEqual([{ accountId: 'card-a', pageSize: '500', page: '1' }, { accountId: 'card-a', pageSize: '500', page: '2' }]);
    expect(queries.every(query => !('dateFrom' in query) && !('dateTo' in query))).toBe(true);
  });

  it('keeps inclusive local dates and excludes extraneous movements without shifting midnight UTC', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/v2/transactions' ? { status: 200, body: { results: [movement('before','2026-10-31T00:00:00Z','bank-a'),movement('first','2026-11-01T00:00:00Z','bank-a'),movement('last','2026-11-30T00:00:00Z','bank-a'),movement('after','2026-12-01T00:00:00Z','bank-a')], next: null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['bank-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.movements).map(record => record.externalId)).toEqual(['first','last']);
  });

  it('follows the provider cursor verbatim if it omits date filters while still filtering returned dates', async () => {
    const next = '?accountId=bank-a&after=second-page';
    const { client, requests } = setup(request => {
      const url = new URL(request.url);
      if (url.pathname !== '/v2/transactions') return;
      return { status: 200, body: { results: [movement(url.searchParams.has('after') ? 'after-period' : 'inside',url.searchParams.has('after') ? '2026-12-01' : '2026-11-15','bank-a')], next: url.searchParams.has('after') ? null : next } };
    });
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['bank-a'], page => { pages.push(page); }, period);
    expect(requests.filter(request => new URL(request.url).pathname === '/v2/transactions')[1].url).toBe('https://api.pluggy.ai/v2/transactions'+next);
    expect(pages.flatMap(page => page.movements).map(record => record.externalId)).toEqual(['inside']);
  });

  it.each(['?accountId=bank-a&after=next&dateFrom=2026-10-01','?accountId=bank-a&after=next&dateTo=2026-12-31','?accountId=bank-a&after=next&createdAtFrom=2026-11-01T00:00:00Z'])('rejects a cursor that changes the selected period: %s', async next => {
    const { client, requests } = setup(request => new URL(request.url).pathname === '/v2/transactions' ? { status: 200, body: { results: [], next } } : undefined);
    await expect(client.importItems(['item-a'], ['bank-a'], () => {}, period)).rejects.toMatchObject({ code: 'INVALID_DATA' });
    expect(requests.filter(request => new URL(request.url).pathname === '/v2/transactions')).toHaveLength(1);
  });

  it.each([{ dateFrom: '2026-02-30', dateTo: '2026-03-01' }, { dateFrom:'2026-12-02', dateTo:'2026-12-01' }])('rejects an invalid period before contacting Pluggy', async invalid => {
    const { client, requests } = setup();
    await expect(client.importItems(['item-a'], ['bank-a'], () => {}, invalid)).rejects.toMatchObject({ code: 'INVALID_DATA' });
    expect(requests).toHaveLength(0);
  });

  it.each([403,404])('reports unsupported bill access HTTP %s without losing valid selected-account movements', async status => {
    const { client } = setup(request => new URL(request.url).pathname === '/bills' ? { status, body: { message: 'synthetic-private-value' } } : undefined);
    const pages: BankImportPage[] = [];
    const result = await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0]).toMatch(/faturas/i);
    expect(result.warnings![0]).not.toContain('synthetic-private-value');
    expect(pages.flatMap(page => page.movements)).toHaveLength(1);
    expect(pages.flatMap(page => page.bills ?? [])).toHaveLength(0);
  });

  it('does not hide a server failure while fetching bills', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/bills' ? { status:503, body:{} } : undefined);
    await expect(client.importItems(['item-a'], ['card-a'], () => {}, period)).rejects.toMatchObject({ code:'REMOTE' });
  });

  it('does not fabricate invoices from transaction dates when the source omits a bill ID', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/v2/transactions' ? { status:200, body:{ results:[{ ...movement('without-bill'), creditCardMetadata:null }], next:null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.movements)[0].billId).toBeNull();
  });

  it('recognizes provider bill payments without converting the invoice into another expense', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/v2/transactions' ? { status:200, body:{ results:[{ ...movement('payment'), description:'Lançamento informado pela instituição', operationType:'PAGAMENTO_FATURA' }], next:null } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.movements)[0]).toMatchObject({ nature:'INVOICE', sourceType:'DEBIT' });
    expect(pages.flatMap(page => page.bills ?? [])).toHaveLength(1);
  });

  it('rejects bill metadata belonging to a different provider account', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/bills' ? { status:200, body:{ results:[{ ...bill, accountId:'other-account' }], totalPages:1 } } : undefined);
    await expect(client.importItems(['item-a'], ['card-a'], () => {}, period)).rejects.toBeInstanceOf(BankError);
  });

  it('does not misclassify an authentication HTTP 403 as unsupported invoice access', async () => {
    let authentications = 0;
    const { client } = setup(request => {
      const url = new URL(request.url);
      if (url.pathname === '/auth' && ++authentications === 2) return { status:403, body:{} };
      if (url.pathname === '/bills') return { status:401, body:{} };
    });
    const error = await client.importItems(['item-a'], ['card-a'], () => {}, period).catch((error: unknown) => error);
    expect(error).toMatchObject({ code:'CREDENTIALS', details:{ operation:'authenticate', httpStatus:403 } });
  });

  it('scopes identical provider invoice IDs separately for two cards', async () => {
    const secondCard = { ...cardAccount, id:'card-b' };
    const { client } = setup(undefined, [cardAccount,secondCard]);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a','card-b'], page => { pages.push(page); }, period);
    const bills = pages.flatMap(page => page.bills ?? []);
    const movements = pages.flatMap(page => page.movements);
    expect(bills).toHaveLength(2);
    expect(new Set(bills.map(bill => bill.id)).size).toBe(2);
    expect(bills.every(bill => bill.externalId === 'bill-a')).toBe(true);
    expect(movements.map(record => record.billId)).toEqual(bills.map(bill => bill.id));
  });

  it('preserves a credit invoice amount, currency and missing closing date', async () => {
    const { client } = setup(request => new URL(request.url).pathname === '/bills' ? { status:200, body:{ results:[{ ...bill, totalAmount:-12.34, totalAmountCurrencyCode:'USD', billClosingDate:null }], totalPages:1 } } : undefined);
    const pages: BankImportPage[] = [];
    await client.importItems(['item-a'], ['card-a'], page => { pages.push(page); }, period);
    expect(pages.flatMap(page => page.bills ?? [])[0]).toMatchObject({ totalAmountCents:-1234, currency:'USD', closingDate:null });
  });

  it('uses the requested calendar range in the offline demo while keeping card/bank origins separate', async () => {
    const pages: BankImportPage[] = [];
    await new DemoBankAdapter().importItems([], [], page => { pages.push(page); }, { dateFrom:'2026-10-01',dateTo:'2026-10-31' });
    expect(pages.flatMap(page => page.accounts).map(account => account.subtype)).toEqual(['CHECKING_ACCOUNT','CREDIT_CARD']);
    expect(pages.flatMap(page => page.movements).map(record => record.externalId)).toEqual(['demo-old']);
    expect(pages.flatMap(page => page.bills ?? [])).toHaveLength(1);
  });
});
