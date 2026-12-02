import type { BankAccount, BankBill, BankMovement, ImportPeriod } from '../shared/model';

export interface BankImportPage { accounts: BankAccount[]; movements: BankMovement[]; bills?: BankBill[] }
export interface BankImportResult { sourceUpdatedAt: string | null; selectionRequired: boolean; warnings?: string[] }
export type BankPageHandler = (page: BankImportPage) => void | Promise<void>;
export interface BankAdapter {
  importItems(itemIds: string[], accountIds: string[], onPage: BankPageHandler, period?: ImportPeriod): Promise<BankImportResult>;
}
export interface BankRequest { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string }
export interface BankResponse { status: number; body: unknown }
export type BankTransport = (request: BankRequest) => Promise<BankResponse>;
export type BankErrorCode = 'NETWORK' | 'RATE_LIMIT' | 'CREDENTIALS' | 'CREDENTIALS_EXPIRED' | 'API_KEY_EXPIRED' | 'CONSENT_EXPIRED' | 'DISCONNECTED' | 'INVALID_DATA' | 'INVALID_REQUEST' | 'REMOTE';
export type BankOperation = 'authenticate' | 'readConnection' | 'readAccounts' | 'readTransactions' | 'readBills';

export class BankError extends Error {
  constructor(public readonly code: BankErrorCode, message: string, public readonly details?: { httpStatus: number; operation: BankOperation }) { super(message); this.name = 'BankError'; }
}

export function accountIdentity(itemId: string, externalId: string): string {
  return `bank-account:${encodeURIComponent(itemId)}:${encodeURIComponent(externalId)}`;
}
export function movementIdentity(itemId: string, accountId: string, externalId: string): string {
  return `bank-movement:${encodeURIComponent(itemId)}:${encodeURIComponent(accountId)}:${encodeURIComponent(externalId)}`;
}
export function billIdentity(itemId: string, accountId: string, externalId: string): string {
  return `bank-bill:${encodeURIComponent(itemId)}:${encodeURIComponent(accountId)}:${encodeURIComponent(externalId)}`;
}
