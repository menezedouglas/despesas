import type { BankAccount, BankBill, BankMovement, ImportPeriod } from '../shared/model';
import { accountIdentity, BankError, billIdentity, movementIdentity } from './types';
import type { BankAdapter, BankImportResult, BankPageHandler } from './types';
import { isCalendarDate } from '../domain/dates';

export const DEMO_ITEM_ID = 'demo-item';
export const DEMO_ACCOUNT_ID = 'demo-account';
export const DEMO_CARD_ID = 'demo-card';

export class DemoBankAdapter implements BankAdapter {
  async importItems(_itemIds: string[], _accountIds: string[], onPage: BankPageHandler, period?: ImportPeriod): Promise<BankImportResult> {
    if (period && (!isCalendarDate(period.dateFrom) || !isCalendarDate(period.dateTo) || period.dateFrom > period.dateTo)) throw new BankError('INVALID_DATA', 'Escolha um período válido para importar.');
    const account: BankAccount = { id: accountIdentity(DEMO_ITEM_ID, DEMO_ACCOUNT_ID), itemId: DEMO_ITEM_ID, externalId: DEMO_ACCOUNT_ID, name: 'Banco Exemplo · Conta fictícia', type: 'BANK', subtype: 'CHECKING_ACCOUNT', currency: 'BRL' };
    const card: BankAccount = { id: accountIdentity(DEMO_ITEM_ID, DEMO_CARD_ID), itemId: DEMO_ITEM_ID, externalId: DEMO_CARD_ID, name: 'Banco Exemplo · Cartão fictício', type: 'CREDIT', subtype: 'CREDIT_CARD', currency: 'BRL' };
    const bill: BankBill = { id: billIdentity(DEMO_ITEM_ID, DEMO_CARD_ID, 'demo-bill-december'), itemId: DEMO_ITEM_ID, accountId: card.id, externalId: 'demo-bill-december', dueDate: '2026-12-10', closingDate: '2026-12-03', totalAmountCents: 11000, currency: 'BRL' };
    const records = [
      { externalId: 'demo-restaurant', date: '2026-12-01', description: 'Restaurante da Praça', amountCents: -12000, nature: 'DEBIT' },
      { externalId: 'demo-market', date: '2026-12-02', description: 'Mercado do Bairro', amountCents: -8650, nature: 'DEBIT' },
      { externalId: 'demo-refund', date: '2026-12-02', description: 'Estorno de compra · Loja Exemplo', amountCents: 3500, nature: 'CREDIT' },
      { externalId: 'demo-old', date: '2026-10-14', description: 'Livraria · compra individual', amountCents: -4900, nature: 'DEBIT' },
    ];
    const movements: BankMovement[] = records.map(record => ({ ...record, sourceType: record.nature, id: movementIdentity(DEMO_ITEM_ID, DEMO_ACCOUNT_ID, record.externalId), itemId: DEMO_ITEM_ID, accountId: account.id, billId: null, currency: 'BRL', status: 'review', expenseId: null, changed: false, sourceUpdatedAt: '2026-12-02T12:00:00.000Z' }));
    const cardRecords = [
      { externalId: 'demo-card-groceries', date: '2026-12-01', description: 'Compras no cartão', amountCents: 7500 },
      { externalId: 'demo-card-subscription', date: '2026-12-02', description: 'Assinatura compartilhada no cartão', amountCents: 3500 },
    ];
    movements.push(...cardRecords.map(record => ({ ...record, sourceType: 'DEBIT', nature: 'DEBIT', id: movementIdentity(DEMO_ITEM_ID, DEMO_CARD_ID, record.externalId), itemId: DEMO_ITEM_ID, accountId: card.id, billId: bill.id, currency: 'BRL', status: 'review' as const, expenseId: null, changed: false, sourceUpdatedAt: '2026-12-02T12:00:00.000Z' })));
    movements.push({ id: movementIdentity(DEMO_ITEM_ID, DEMO_ACCOUNT_ID, 'demo-bill-payment'), itemId: DEMO_ITEM_ID, accountId: account.id, externalId: 'demo-bill-payment', date: '2026-12-02', description: 'Pagamento da fatura · Cartão fictício', amountCents: -11000, currency: 'BRL', nature: 'INVOICE', sourceType: 'DEBIT', billId: null, status: 'review', expenseId: null, changed: false, sourceUpdatedAt: '2026-12-02T12:00:00.000Z' });
    const filtered = movements.filter(movement => !period || movement.date >= period.dateFrom && movement.date <= period.dateTo);
    await onPage({ accounts: [account,card], bills: [bill], movements: filtered.slice(0, 2) });
    await onPage({ accounts: [], movements: filtered.slice(2) });
    return { sourceUpdatedAt: '2026-12-02T12:00:00.000Z', selectionRequired: false };
  }
}
