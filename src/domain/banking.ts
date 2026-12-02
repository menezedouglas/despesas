import type { BankAccount } from '../shared/model';
export function accountKind(account: Pick<BankAccount, 'type' | 'subtype'>): 'bank' | 'card' | 'other' {
  if (account.subtype === 'CREDIT_CARD' || account.type === 'CREDIT_CARD' || account.type === 'CREDIT' && (!account.subtype || account.subtype === 'CREDIT_CARD')) return 'card';
  if (['BANK','CHECKING_ACCOUNT','SAVINGS_ACCOUNT','PAYMENT_ACCOUNT'].includes(account.type)) return 'bank';
  return 'other';
}
