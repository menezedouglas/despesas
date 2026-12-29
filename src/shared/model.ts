export const APP_NAME = 'Despesas';
export type AppEnvironment = 'personal' | 'demo';
export type EntryMethod = 'manual' | 'interpreted' | 'imported';
export interface Person { id: string; name: string; aliases: string[]; archived: boolean; version: number }
export interface Group { id: string; name: string; memberIds: string[]; archived: boolean; version: number }
export interface Share { personId: string; amountCents: number }
export interface Expense { id: string; description: string; date: string; amountCents: number; payerId: string; groupId: string | null; accountId?: string | null; shares: Share[]; category: string; note: string; method: EntryMethod; sourceText: string; parserVersion: string; version: number; cancelled: boolean; createdAt: string; updatedAt: string }
export interface Settlement { id: string; fromId: string; toId: string; groupId: string | null; amountCents: number; date: string; version: number; cancelled: boolean; createdAt: string }
export interface PairBalance { fromId: string; toId: string; groupId: string | null; amountCents: number }
export interface ImportPeriod { dateFrom: string; dateTo: string }
export interface BankAccount { id: string; itemId: string; externalId: string; name: string; type: string; currency: string; subtype?: string | null; defaultPersonId?: string | null; paymentAccountId?: string | null }
export interface BankBill { id: string; itemId: string; accountId: string; externalId: string; dueDate: string; closingDate: string | null; totalAmountCents: number; currency: string; paymentAccountId?: string | null }
export interface BankMovement { id: string; itemId: string; accountId: string; externalId: string; date: string; description: string; amountCents: number; currency: string; nature: string; sourceType?: string; billId?: string | null; status: 'review' | 'ignored' | 'linked'; expenseId: string | null; changed: boolean; sourceUpdatedAt: string | null }
export interface BankStatus { configured: boolean; lastImportAt: string | null; sourceUpdatedAt: string | null; message: string; itemIds: string[]; accountIds: string[]; lastPeriod?: ImportPeriod | null }
export interface Preferences { theme: 'light' | 'dark' | 'system'; timezone: string }
export interface DesktopWindowState { maximized: boolean }
export interface DesktopWindowApi {
  getState(): Promise<DesktopWindowState>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<DesktopWindowState>;
  close(): Promise<void>;
  onStateChange(listener: (state: DesktopWindowState) => void): () => void;
}
export interface AuditEntry { id: string; entityType: string; entityId: string; action: string; actorId: string; version: number; timestamp: string; data: string }
export interface Snapshot { environment: AppEnvironment; today: string; ownerId: string; preferences: Preferences; people: Person[]; groups: Group[]; expenses: Expense[]; settlements: Settlement[]; pending: PairBalance[]; accounts: BankAccount[]; bills: BankBill[]; movements: BankMovement[]; bank: BankStatus; audit: AuditEntry[] }
export type FieldStatus = 'identified' | 'suggested' | 'missing' | 'ambiguous';
export interface ParsedField<T> { status: FieldStatus; value: T | null; evidence: string[] }
export interface ParsedDraft { text: string; parserVersion: string; revision: number; kind: 'expense' | 'settlement' | 'ambiguous' | 'hypothetical' | 'multiple'; description: ParsedField<string>; amountCents: ParsedField<number>; date: ParsedField<string>; payerId: ParsedField<string>; participantIds: ParsedField<string[]>; questions: string[]; ready: boolean }
export interface ParseContext { people: Person[]; ownerId: string; today: string; groupId?: string | null; memberIds?: string[]; revision?: number }
export interface ExpenseInput { key: string; id?: string; expectedVersion?: number; description: string; date: string; amountCents: number; payerId: string; groupId: string | null; accountId?: string | null; shares: Share[]; category?: string; note?: string; method: EntryMethod; sourceText?: string; parserVersion?: string; movementId?: string }
export interface AccountSettingsInput { accountId: string; defaultPersonId: string | null; paymentAccountId: string | null }
export interface BillSettingsInput { billId: string; paymentAccountId: string | null }
export interface PersonInput { id?: string; expectedVersion?: number; name: string; aliases: string[]; archived: boolean }
export interface GroupInput { id?: string; expectedVersion?: number; name: string; memberIds: string[]; archived: boolean }
export interface SettlementInput { key: string; fromId: string; toId: string; groupId: string | null; amountCents: number; date: string }
export interface CancelInput { key: string; id: string; expectedVersion: number }
export interface ReviewMovementInput { key: string; id: string; action: 'ignore' | 'restore' | 'link'; expenseId?: string }
export interface DespesasApi {
  getSnapshot(): Promise<Snapshot>;
  interpretDescription(input: { text: string; groupId: string | null; revision: number }): Promise<ParsedDraft>;
  saveExpense(input: ExpenseInput): Promise<string>;
  cancelExpense(input: CancelInput): Promise<void>;
  savePerson(input: PersonInput): Promise<string>;
  saveGroup(input: GroupInput): Promise<string>;
  recordSettlement(input: SettlementInput): Promise<string>;
  cancelSettlement(input: CancelInput): Promise<void>;
  savePreferences(input: Preferences): Promise<void>;
  importStatement(input: ImportPeriod): Promise<void>;
  reviewMovement(input: ReviewMovementInput): Promise<void>;
  configureBank(input: { itemIds: string[]; accountIds: string[] }): Promise<void>;
  saveAccountSettings(input: AccountSettingsInput): Promise<void>;
  saveBillSettings(input: BillSettingsInput): Promise<void>;
}
