import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnvironment, readConfiguration } from '../electron/environment';
import { bankConfigurationSchema, cancelSchema, centsSchema, dateSchema, expenseSchema, groupSchema, interpretationSchema, personSchema, preferencesSchema, publicError, reviewSchema, settlementSchema } from '../src/shared/validation';

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function temporaryDirectory() { const directory = mkdtempSync(join(tmpdir(), 'despesas-security-')); directories.push(directory); return directory; }

describe('startup environment boundary', () => {
  it('defaults to demo and only accepts the two exact startup values', () => {
    expect(parseEnvironment(undefined)).toBe('demo');
    expect(parseEnvironment('demo')).toBe('demo');
    expect(parseEnvironment('personal')).toBe('personal');
    for (const value of ['', 'production', 'Personal', 'personal ', '../personal', 'demo?APP_ENV=personal']) {
      expect(() => parseEnvironment(value)).toThrow(/APP_ENV/);
    }
  });

  it('rejects invalid configuration before any profile directory can be created', () => {
    const directory = temporaryDirectory();
    const file = join(directory, 'config.env');
    writeFileSync(file, 'APP_ENV=unknown\nPLUGGY_CLIENT_SECRET=synthetic-private-value\n');
    expect(() => parseEnvironment(readConfiguration(file, ['APP_ENV']).APP_ENV)).toThrow(/Nenhuma base pessoal foi aberta/);
    expect(existsSync(join(directory, 'personal'))).toBe(false);
  });

  it('reads only APP_ENV during environment selection, without returning credentials', () => {
    const directory = temporaryDirectory();
    const file = join(directory, 'config.env');
    writeFileSync(file, '# synthetic configuration\r\n APP_ENV = "demo" \r\nPLUGGY_CLIENT_SECRET=synthetic-private-value\r\nPLUGGY_CLIENT_ID=synthetic-client\r\n');
    expect(readConfiguration(file, ['APP_ENV'])).toEqual({ APP_ENV: 'demo' });
    expect(readConfiguration(file).PLUGGY_CLIENT_SECRET).toBe('synthetic-private-value');
  });

  it('keeps quoted literals intact and never executes or interpolates configuration values', () => {
    const directory = temporaryDirectory();
    const file = join(directory, '.env');
    writeFileSync(file, "APP_ENV='personal'\nPLUGGY_CLIENT_SECRET='$(not-an-executable)-$HOME'\nexport APP_ENV=demo\ninvalid line\n");
    expect(readConfiguration(file)).toEqual({ APP_ENV: 'personal', PLUGGY_CLIENT_SECRET: '$(not-an-executable)-$HOME' });
    expect(readConfiguration(join(directory, 'missing.env'), ['APP_ENV'])).toEqual({});
  });
});

describe('runtime command DTO boundaries', () => {
  const expense = { key: 'synthetic-command-key', description: 'Almoço', date: '2026-12-02', amountCents: 12000, payerId: 'owner', groupId: null, shares: [{ personId: 'friend', amountCents: 12000 }], method: 'manual' as const };

  it('accepts a valid payload and supplies only the declared optional defaults', () => {
    expect(expenseSchema.parse(expense)).toEqual({ ...expense, category: 'Outros', note: '', sourceText: '', parserVersion: '' });
  });

  it.each(['APP_ENV', 'environment', 'databasePath', 'sql', 'channel', 'clientSecret', 'itemId'])('rejects arbitrary privileged field %s', field => {
    expect(expenseSchema.safeParse({ ...expense, [field]: 'untrusted' }).success).toBe(false);
  });

  it('rejects unknown nested share fields and malformed principal identities', () => {
    expect(expenseSchema.safeParse({ ...expense, shares: [{ personId: 'friend', amountCents: 12000, sql: 'untrusted' }] }).success).toBe(false);
    for (const payerId of ['', 22, null, 'x'.repeat(201)]) expect(expenseSchema.safeParse({ ...expense, payerId }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...expense, shares: [] }).success).toBe(false);
  });

  it.each([0, -1, 0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, 1_000_000_000_001])('rejects unsupported monetary input %s', value => {
    expect(centsSchema.safeParse(value).success).toBe(false);
    expect(expenseSchema.safeParse({ ...expense, amountCents: value }).success).toBe(false);
  });

  it('accepts zero-value individual shares but requires positive expense and settlement totals', () => {
    expect(expenseSchema.safeParse({ ...expense, shares: [{ personId: 'owner', amountCents: 0 }, { personId: 'friend', amountCents: 12000 }] }).success).toBe(true);
    expect(settlementSchema.safeParse({ key: 'synthetic-settlement', fromId: 'friend', toId: 'owner', groupId: null, amountCents: 0, date: '2026-12-02' }).success).toBe(false);
  });

  it.each(['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-01', '2026-12-00', '2026-12-02T00:00:00Z', '02/12/2026'])('rejects invalid local calendar input %s', value => {
    expect(dateSchema.safeParse(value).success).toBe(false);
  });

  it('accepts a valid leap day and validates timezone names at runtime', () => {
    expect(dateSchema.parse('2028-02-29')).toBe('2028-02-29');
    expect(preferencesSchema.parse({ theme: 'system', timezone: 'America/Sao_Paulo' })).toEqual({ theme: 'system', timezone: 'America/Sao_Paulo' });
    expect(preferencesSchema.safeParse({ theme: 'dark', timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(preferencesSchema.safeParse({ theme: 'auto', timezone: 'UTC' }).success).toBe(false);
    expect(preferencesSchema.safeParse({ theme: 'dark', timezone: 'UTC', APP_ENV: 'personal' }).success).toBe(false);
  });

  it('requires a positive expected version when supplied and bounded idempotency keys', () => {
    for (const expectedVersion of [0, -1, 1.5, '1']) expect(cancelSchema.safeParse({ key: 'synthetic-cancel', id: 'expense', expectedVersion }).success).toBe(false);
    for (const key of ['', 'short', 'x'.repeat(201)]) expect(expenseSchema.safeParse({ ...expense, key }).success).toBe(false);
  });

  it('bounds parser requests and keeps renderer revisions integer', () => {
    expect(interpretationSchema.safeParse({ text: 'Paguei 20', groupId: null, revision: 1 }).success).toBe(true);
    expect(interpretationSchema.safeParse({ text: 'x'.repeat(5001), groupId: null, revision: 1 }).success).toBe(false);
    expect(interpretationSchema.safeParse({ text: 'Paguei 20', groupId: null, revision: -1 }).success).toBe(false);
    expect(interpretationSchema.safeParse({ text: 'Paguei 20', groupId: null, revision: 0, people: [] }).success).toBe(false);
  });

  it('does not accept a banking credential, path or environment through configuration commands', () => {
    const config = { itemIds: ['synthetic-item'], accountIds: ['synthetic-account'] };
    expect(bankConfigurationSchema.safeParse(config).success).toBe(true);
    for (const field of ['clientId', 'clientSecret', 'path', 'APP_ENV', 'environment', 'apiKey']) expect(bankConfigurationSchema.safeParse({ ...config, [field]: 'untrusted' }).success).toBe(false);
    expect(bankConfigurationSchema.safeParse({ ...config, itemIds: Array(6).fill('synthetic-item') }).success).toBe(false);
  });

  it('keeps every write boundary strict instead of accepting an arbitrary action channel', () => {
    const examples = [
      [personSchema, { name: 'Ana', aliases: [], archived: false }],
      [groupSchema, { name: 'Casa', memberIds: [], archived: false }],
      [reviewSchema, { key: 'synthetic-review', id: 'movement', action: 'ignore' }],
      [settlementSchema, { key: 'synthetic-settlement', fromId: 'friend', toId: 'owner', groupId: null, amountCents: 20, date: '2026-12-02' }],
      [cancelSchema, { key: 'synthetic-cancel', id: 'record', expectedVersion: 1 }],
    ] as const;
    for (const [schema, input] of examples) {
      expect(schema.safeParse(input).success).toBe(true);
      expect(schema.safeParse({ ...input, channel: 'arbitrary' }).success).toBe(false);
    }
  });

  it('does not expose unexpected internal errors or secret-shaped values to a renderer', () => {
    expect(publicError(new Error('synthetic-client-secret or database path'))).not.toContain('synthetic-client-secret');
    expect(publicError(new Error('BUSINESS:Escolha uma pessoa.'))).toBe('Escolha uma pessoa.');
  });
});
