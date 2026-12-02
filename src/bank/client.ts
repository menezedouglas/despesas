import { z } from 'zod';
import type { BankAccount, BankBill, BankMovement, ImportPeriod } from '../shared/model';
import { accountIdentity, BankError, billIdentity, movementIdentity } from './types';
import type { BankAdapter, BankErrorCode, BankImportResult, BankOperation, BankPageHandler, BankTransport } from './types';
import { accountKind } from '../domain/banking';

const API_ORIGIN = 'https://api.pluggy.ai';
const identifier = z.string().min(1).max(160).regex(/^[a-zA-Z0-9_-]+$/);
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T.*)?$/).refine(value => {
  const day = value.slice(0, 10);
  return Number.isFinite(Date.parse(`${day}T12:00:00Z`)) && new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
});
const day = calendarDate.refine(value => value.length === 10);
const importPeriodSchema = z.object({ dateFrom: day, dateTo: day }).strict().refine(value => value.dateFrom <= value.dateTo);
const itemSchema = z.object({
  id: identifier,
  status: z.string(),
  consentExpiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  lastUpdatedAt: z.string().datetime({ offset: true }).nullable().optional(),
  error: z.object({ code: z.string().optional(), codeDescription: z.string().optional() }).nullable().optional(),
});
const accountSchema = z.object({
  id: identifier, itemId: identifier.optional(), name: z.string().max(500), type: z.string().max(100), subtype: z.string().max(100).nullable().optional(), currencyCode: z.string().length(3).default('BRL'),
});
const accountsSchema = z.object({
  results: z.array(accountSchema).max(5000), totalPages: z.number().int().min(0).max(1000).optional(),
});
const transactionSchema = z.object({
  id: identifier, accountId: identifier, description: z.string().max(5000), amount: z.number().finite(),
  date: calendarDate, currencyCode: z.string().length(3), type: z.string().max(100),
  category: z.string().max(500).nullable().optional(),
  operationType: z.string().max(100).nullable().optional(),
  creditCardMetadata: z.object({ billId: identifier.nullable().optional() }).nullable().optional(),
  updatedAt: z.string().datetime({ offset: true }).nullable().optional(),
});
const transactionsSchema = z.object({ results: z.array(transactionSchema).max(5000), next: z.string().max(10000).nullable() });
const billSchema = z.object({ id: identifier, accountId: identifier.optional(), dueDate: calendarDate, billClosingDate: calendarDate.nullable().optional(), totalAmount: z.number().finite(), totalAmountCurrencyCode: z.string().length(3) });
const billsSchema = z.object({ results: z.array(billSchema).max(5000), totalPages: z.number().int().min(0).max(1000).optional(), page: z.number().int().min(1).max(1000).optional() });

export const fetchBankTransport: BankTransport = async request => {
  // The origin and redirect policy protect the API key even if a remote cursor is malformed.
  if (new URL(request.url).origin !== API_ORIGIN) throw new BankError('INVALID_DATA', 'Endereço bancário inválido.');
  const response = await fetch(request.url, {
    method: request.method, headers: request.headers, body: request.body,
    signal: AbortSignal.timeout(30000), redirect: 'error',
  });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  return { status: response.status, body };
};

export interface PluggyOptions { clientId: string; clientSecret: string; transport?: BankTransport; now?: () => Date }

function parseRemote<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new BankError('INVALID_DATA', 'A origem enviou dados incompletos ou inválidos. Nenhuma despesa foi alterada.');
  return result.data;
}

const providerErrorCodes = new Set(['INVALID_PARAMETERS', 'CLIENT_SECRET_EXPIRED', 'USER_AUTHORIZATION_EXPIRED', 'CLIENT_KEYS_UNAUTHORIZED', 'CLIENT_DISABLED', 'CLIENT_IP_NOT_ALLOWED', 'ITEM_NOT_FOUND', 'ACCOUNT_NOT_FOUND', 'BALANCE_INSTITUTION_RATE_LIMITED']);
const operationLabels: Record<BankOperation, string> = { authenticate: 'autenticar', readConnection: 'consultar conexão', readAccounts: 'consultar contas', readTransactions: 'consultar movimentações', readBills: 'consultar faturas' };

function providerErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const data = body as Record<string, unknown>;
  // Provider messages and arbitrary identifiers can contain private data. Only exact,
  // documented codes may affect classification or appear in a user-facing diagnostic.
  for (const value of [data.codeDescription, data.code]) if (typeof value === 'string' && providerErrorCodes.has(value)) return value;
  return undefined;
}

function responseError(status: number, body: unknown, operation: BankOperation): BankError {
  const providerCode = providerErrorCode(body);
  const safeStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? String(status) : 'indisponível';
  const diagnostic = `Etapa: ${operationLabels[operation]}. HTTP ${safeStatus}${providerCode ? ` (${providerCode})` : ''}.`;
  const error = (code: BankErrorCode, message: string) => new BankError(code, `${message} ${diagnostic}`, { httpStatus: status, operation });
  if (status === 429) return error('RATE_LIMIT', 'A Pluggy atingiu o limite de consultas. Aguarde e tente importar novamente.');
  if (providerCode === 'CLIENT_SECRET_EXPIRED') return error('CREDENTIALS_EXPIRED', 'O segredo da aplicação expirou. Renove-o no Dashboard da Pluggy e atualize a configuração local.');
  if (providerCode === 'USER_AUTHORIZATION_EXPIRED') return error('CONSENT_EXPIRED', 'A autorização do Meu Pluggy expirou. Autorize novamente no Dashboard e confira os novos itemIds.');
  if (status === 400) return error('INVALID_REQUEST', 'A Pluggy rejeitou os parâmetros da solicitação. Confira a configuração ou atualize o aplicativo antes de tentar novamente. Seus registros locais foram preservados.');
  if (status === 404) return error('DISCONNECTED', 'A conexão ou conta não está disponível. Confira o itemId e os vínculos após reconectar.');
  if (status === 401) return error(operation === 'authenticate' ? 'CREDENTIALS' : 'API_KEY_EXPIRED', operation === 'authenticate' ? 'As credenciais da aplicação não foram aceitas. Confira a configuração local.' : 'A chave temporária de leitura não foi aceita. Tente importar novamente.');
  if (status === 403) return error('CREDENTIALS', 'A leitura não foi autorizada. Confira as permissões da aplicação, os vínculos e a lista de IPs na Pluggy.');
  return error('REMOTE', 'A Pluggy não concluiu esta etapa. Seus registros locais foram preservados. Tente novamente mais tarde.');
}

export function bankDate(value: string): string {
  return parseRemote(calendarDate, value).slice(0, 10);
}

export function amountToCents(value: number): number {
  const amount = Math.round(value * 100);
  if (!Number.isSafeInteger(amount) || Math.abs(amount) > 1_000_000_000_000 || Math.abs(value * 100 - amount) > 0.00001) {
    throw new BankError('INVALID_DATA', 'A origem enviou um valor fora dos limites monetários aceitos.');
  }
  return amount;
}

export function classifyMovementNature(movement: { type: string; description: string; category?: string | null; operationType?: string | null }): string {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const description = normalize(movement.description);
  const category = normalize(movement.category ?? '').trim();
  if (movement.operationType === 'PAGAMENTO_FATURA') return 'INVOICE';
  if (movement.operationType === 'ESTORNO') return 'REFUND';
  // Source debit/credit type is retained separately. Only explicit source metadata or
  // unambiguous phrases can block expense conversion as a transfer, bill or refund.
  if (/\b(?:estorno|reembolso|refund|chargeback)\b|\bcompra\s+cancelada\b/.test(description)
    || /^(?:refund|refunds|reimbursement|estorno|reembolso)$/.test(category)) return 'REFUND';
  if (/\b(?:pagamento|pagto|pgto|pgt|pag)\s+(?:(?:da|de|do)\s+)?(?:fatura|cartao)\b|\b(?:fatura|cartao)\b.{0,20}\b(?:pagamento|pagto|pgto)\b/.test(description)
    || /^(?:credit card (?:payment|bill payment)|pagamento (?:de |da )?fatura|pagamento (?:de |do )?cartao)$/.test(category)) return 'INVOICE';
  if (/\b(?:pix|ted|doc|transf|transferencia)\b.*\b(?:mesma\s+titularidade|contas?\s+proprias?|entre\s+contas|minhas?\s+contas)\b/.test(description)
    || /^(?:transfer\s*[-:]\s*same person|transfer(?:s)?\s*[-:]\s*same owner|own account transfers?|transferencia\s*[-:]?\s*mesma titularidade|transferencia entre contas)$/.test(category)) return 'TRANSFER';
  return movement.type;
}

export class PluggyClient implements BankAdapter {
  private apiKey: string | null = null;
  private expiresAt = 0;
  private readonly transport: BankTransport;
  private readonly now: () => Date;

  constructor(private readonly options: PluggyOptions) {
    this.transport = options.transport ?? fetchBankTransport;
    this.now = options.now ?? (() => new Date());
  }

  private async send(path: string, method: 'GET' | 'POST', headers: Record<string, string>, body?: string) {
    if (!path.startsWith('/') || path.startsWith('//') || new URL(path, API_ORIGIN).origin !== API_ORIGIN) {
      throw new BankError('INVALID_DATA', 'Endereço bancário inválido.');
    }
    try { return await this.transport({ url: `${API_ORIGIN}${path}`, method, headers, body }); }
    catch (error) {
      if (error instanceof BankError) throw error;
      throw new BankError('NETWORK', 'Não foi possível acessar a Pluggy. Verifique a conexão e tente novamente. O uso offline continua disponível.');
    }
  }

  private async authenticate(): Promise<void> {
    if (this.apiKey && this.now().getTime() < this.expiresAt) return;
    if (!this.options.clientId || !this.options.clientSecret) throw new BankError('CREDENTIALS', 'Configure as credenciais locais antes de importar.');
    const response = await this.send('/auth', 'POST', { 'Content-Type': 'application/json' }, JSON.stringify({ clientId: this.options.clientId, clientSecret: this.options.clientSecret }));
    if (response.status !== 200) throw responseError(response.status, response.body, 'authenticate');
    this.apiKey = parseRemote(z.object({ apiKey: z.string().min(1).max(10000) }), response.body).apiKey;
    this.expiresAt = this.now().getTime() + 115 * 60000;
  }

  private async get(path: string, operation: BankOperation, retry = true): Promise<unknown> {
    await this.authenticate();
    const response = await this.send(path, 'GET', { 'X-API-KEY': this.apiKey! });
    if (response.status === 401 && retry && providerErrorCode(response.body) !== 'CLIENT_SECRET_EXPIRED') {
      this.apiKey = null;
      this.expiresAt = 0;
      return this.get(path, operation, false);
    }
    if (response.status !== 200) throw responseError(response.status, response.body, operation);
    return response.body;
  }

  private async checkItem(itemId: string): Promise<z.infer<typeof itemSchema>> {
    const item = parseRemote(itemSchema, await this.get(`/items/${encodeURIComponent(itemId)}`, 'readConnection'));
    if (item.id !== itemId) throw new BankError('INVALID_DATA', 'A origem retornou uma conexão diferente da solicitada.');
    const description = `${item.error?.code ?? ''} ${item.error?.codeDescription ?? ''}`;
    if (description.includes('USER_AUTHORIZATION_EXPIRED') || (item.consentExpiresAt && Date.parse(item.consentExpiresAt) <= this.now().getTime())) {
      throw new BankError('CONSENT_EXPIRED', 'A autorização do Meu Pluggy expirou. Renove-a no Dashboard, confira o novo itemId e revise os vínculos existentes.');
    }
    if (['LOGIN_ERROR', 'WAITING_USER_INPUT'].includes(item.status)) throw new BankError('DISCONNECTED', 'A conexão precisa da sua atenção no Meu Pluggy. Revise a autorização e os vínculos.');
    return item;
  }

  private nextPath(query: string, accountId: string, period?: ImportPeriod): string {
    if (!query.startsWith('?') || query.includes('#') || query.includes('\\')) throw new BankError('INVALID_DATA', 'A origem enviou uma paginação bancária inválida.');
    const url = new URL(`/v2/transactions${query}`, API_ORIGIN);
    const allowed = new Set(['accountId', 'after', 'dateFrom', 'dateTo', 'createdAtFrom']);
    const params = url.searchParams;
    const changedPeriod = period && (params.has('createdAtFrom') || (['dateFrom', 'dateTo'] as const).some(field => params.has(field) && (params.getAll(field).length !== 1 || params.get(field) !== period[field])));
    if (params.getAll('accountId').length !== 1 || params.get('accountId') !== accountId || params.getAll('after').length !== 1 || !params.get('after') || [...params.keys()].some(key => !allowed.has(key)) || changedPeriod) {
      throw new BankError('INVALID_DATA', 'A origem enviou uma paginação fora da conta selecionada.');
    }
    return `/v2/transactions${query}`;
  }

  private async readBills(account: BankAccount, onPage: BankPageHandler): Promise<void> {
    let pageNumber = 1, totalPages = 1;
    do {
      const query = new URLSearchParams({ accountId: account.externalId, pageSize: '500', page: String(pageNumber) });
      const page = parseRemote(billsSchema, await this.get(`/bills?${query}`, 'readBills'));
      if (page.page !== undefined && page.page !== pageNumber) throw new BankError('INVALID_DATA', 'A origem retornou uma página de faturas diferente da solicitada.');
      if (page.results.some(bill => bill.accountId && bill.accountId !== account.externalId)) throw new BankError('INVALID_DATA', 'A origem retornou uma fatura fora do cartão selecionado.');
      const bills: BankBill[] = page.results.map(bill => ({ id: billIdentity(account.itemId, account.externalId, bill.id), itemId: account.itemId, accountId: account.id, externalId: bill.id, dueDate: bankDate(bill.dueDate), closingDate: bill.billClosingDate ? bankDate(bill.billClosingDate) : null, totalAmountCents: amountToCents(bill.totalAmount), currency: bill.totalAmountCurrencyCode }));
      if (bills.length) await onPage({ accounts: [], movements: [], bills });
      totalPages = page.totalPages ?? 1;
      pageNumber++;
    } while (pageNumber <= totalPages);
  }

  async importItems(itemIds: string[], accountIds: string[], onPage: BankPageHandler, period?: ImportPeriod): Promise<BankImportResult> {
    const parsedIds = z.array(identifier).min(1).max(5).safeParse(itemIds);
    const parsedAccounts = z.array(identifier).max(500).safeParse(accountIds);
    if (period !== undefined && !importPeriodSchema.safeParse(period).success) throw new BankError('INVALID_DATA', 'Escolha um período válido, com a data inicial anterior ou igual à data final.');
    if (!parsedIds.success || !parsedAccounts.success || new Set(itemIds).size !== itemIds.length || new Set(accountIds).size !== accountIds.length) {
      throw new BankError('INVALID_DATA', 'Informe até cinco conexões próprias e selecione contas válidas.');
    }
    const chosen = new Set(accountIds);
    const found = new Set<string>();
    const warnings: string[] = [];
    let sourceUpdatedAt: string | null = null;
    for (const itemId of itemIds) {
      const item = await this.checkItem(itemId);
      if (item.lastUpdatedAt && (!sourceUpdatedAt || item.lastUpdatedAt > sourceUpdatedAt)) sourceUpdatedAt = item.lastUpdatedAt;
      let pageNumber = 1;
      let totalPages = 1;
      const remoteAccounts: z.infer<typeof accountSchema>[] = [];
      do {
        const query = new URLSearchParams({ itemId, pageSize: '500', page: String(pageNumber) });
        const page = parseRemote(accountsSchema, await this.get(`/accounts?${query}`, 'readAccounts'));
        if (page.results.some(account => account.itemId && account.itemId !== itemId)) throw new BankError('INVALID_DATA', 'A origem retornou uma conta fora da conexão solicitada.');
        remoteAccounts.push(...page.results);
        totalPages = page.totalPages ?? 1;
        pageNumber += 1;
      } while (pageNumber <= totalPages);
      if (!remoteAccounts.length) await this.checkItem(itemId);
      const accounts: BankAccount[] = remoteAccounts.map(account => ({ id: accountIdentity(itemId, account.id), itemId, externalId: account.id, name: account.name, type: account.type, subtype: account.subtype ?? null, currency: account.currencyCode }));
      await onPage({ accounts, movements: [] });
      for (const account of accounts) {
        if (!chosen.has(account.externalId)) continue;
        found.add(account.externalId);
        const isCard = accountKind(account) === 'card';
        if (isCard) {
          try { await this.readBills(account, onPage); }
          catch (error) {
            if (error instanceof BankError && error.details?.operation === 'readBills' && [403,404].includes(error.details.httpStatus)) warnings.push('As faturas de um cartão selecionado não foram disponibilizadas pela origem. Os movimentos continuam disponíveis para revisão; nenhuma fatura foi inventada.');
            else throw error;
          }
        }
        const query = new URLSearchParams({ accountId: account.externalId });
        if (period) { query.set('dateFrom', period.dateFrom); query.set('dateTo', period.dateTo); }
        let path: string | null = `/v2/transactions?${query}`;
        const seen = new Set<string>();
        let count = 0;
        do {
          if (seen.has(path) || ++count > 10000) throw new BankError('INVALID_DATA', 'A origem repetiu a paginação. A importação pode ser refeita sem duplicar os movimentos.');
          seen.add(path);
          const page: z.infer<typeof transactionsSchema> = parseRemote(transactionsSchema, await this.get(path, 'readTransactions'));
          if (page.results.some(movement => movement.accountId !== account.externalId)) throw new BankError('INVALID_DATA', 'A origem retornou um movimento fora da conta selecionada.');
          const movements: BankMovement[] = page.results.filter(movement => !period || bankDate(movement.date) >= period.dateFrom && bankDate(movement.date) <= period.dateTo).map(movement => ({
            id: movementIdentity(itemId, account.externalId, movement.id), itemId, accountId: account.id, externalId: movement.id,
            date: bankDate(movement.date), description: movement.description, amountCents: amountToCents(movement.amount),
            currency: movement.currencyCode, nature: classifyMovementNature(movement), sourceType: movement.type,
            billId: isCard && movement.creditCardMetadata?.billId ? billIdentity(itemId, account.externalId, movement.creditCardMetadata.billId) : null,
            status: 'review', expenseId: null, changed: false, sourceUpdatedAt: movement.updatedAt ?? null,
          }));
          await onPage({ accounts: [], movements });
          if (!page.results.length) await this.checkItem(itemId);
          path = page.next === null ? null : this.nextPath(page.next, account.externalId, period);
        } while (path);
      }
    }
    if (accountIds.some(accountId => !found.has(accountId))) throw new BankError('DISCONNECTED', 'Uma conta selecionada não está disponível nas conexões atuais. Abra Preferências > Meu Pluggy, escolha as contas encontradas e salve. Se usar PLUGGY_ACCOUNT_IDS, remova IDs de exemplo ou desatualizados. Para descobrir as contas novamente, limpe a seleção nas preferências e importe outra vez. O histórico local foi preservado.');
    return { sourceUpdatedAt, selectionRequired: chosen.size === 0, ...(warnings.length ? { warnings: [...new Set(warnings)] } : {}) };
  }
}
