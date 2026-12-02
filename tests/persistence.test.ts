import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { migrations } from '../src/infrastructure/migrations';
import { FinanceRepository } from '../src/infrastructure/repository';
import { FinanceService } from '../src/application/service';

const directories: string[] = [];
const databases: LocalDatabase[] = [];
const now = () => new Date('2026-12-02T15:00:00.000Z');
afterEach(() => {
  for (const database of databases.splice(0)) database.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
function temporaryFile() {
  const directory = mkdtempSync(join(tmpdir(), 'despesas-synthetic-test-'));
  directories.push(directory);
  const file = join(directory, 'personal.sqlite');
  const persist = (bytes: Uint8Array) => { writeFileSync(`${file}.tmp`, bytes); renameSync(`${file}.tmp`, file); };
  return { directory, file, persist };
}
async function track(bytes?: Uint8Array, persist?: (bytes: Uint8Array) => void) {
  const database = await openDatabase(bytes, persist); databases.push(database); return database;
}
function close(database: LocalDatabase) { databases.splice(databases.indexOf(database), 1); database.close(); }

describe('real SQLite persistence and migration', () => {
  it('reopens an offline expense, settlement, preferences and audit from a real temporary SQLite file', async () => {
    const { file, persist } = temporaryFile();
    const database = await track(undefined, persist);
    const repository = new FinanceRepository(database);
    const service = new FinanceService(repository, { environment: 'personal', now });
    const owner = repository.ownerId()!;
    const ana = await service.savePerson({ name: 'Pessoa fictícia', aliases: ['Teste'], archived: false });
    const id = await service.saveExpense({ key: crypto.randomUUID(), description: 'Jantar sintético', date: '2026-11-30', amountCents: 12000, payerId: owner, groupId: null, shares: [{ personId: ana, amountCents: 12000 }], method: 'manual' });
    await service.recordSettlement({ key: crypto.randomUUID(), fromId: ana, toId: owner, groupId: null, amountCents: 2500, date: '2026-12-02' });
    await service.savePreferences({ theme: 'dark', timezone: 'Asia/Tokyo' });
    const auditCount = repository.audit().length;
    close(database);
    expect(readFileSync(file).subarray(0, 15).toString()).toBe('SQLite format 3');
    const reopened = await track(readFileSync(file), persist);
    const restored = new FinanceService(new FinanceRepository(reopened), { environment: 'personal', now });
    const snapshot = await restored.getSnapshot();
    expect(snapshot.people).toHaveLength(2);
    expect(snapshot.expenses).toMatchObject([{ id, amountCents: 12000, method: 'manual' }]);
    expect(snapshot.settlements).toHaveLength(1);
    expect(snapshot.pending).toEqual([{ fromId: ana, toId: owner, groupId: null, amountCents: 9500 }]);
    expect(snapshot.preferences).toEqual({ theme: 'dark', timezone: 'Asia/Tokyo' });
    expect(snapshot.audit).toHaveLength(auditCount);
    await restored.cancelExpense({ key: crypto.randomUUID(), id, expectedVersion: 1 });
    close(reopened);
    const final = await track(readFileSync(file), persist);
    expect(new FinanceRepository(final).expenses()[0]).toMatchObject({ cancelled: true, version: 2 });
    expect(new FinanceRepository(final).settlements()).toHaveLength(1);
  });

  it('restores the previous in-memory and on-disk state when persistence fails after SQL commit', async () => {
    const { file, persist } = temporaryFile();
    let diskAvailable = true;
    const database = await track(undefined, bytes => { if (!diskAvailable) throw new Error('Injected disk failure'); persist(bytes); });
    const repository = new FinanceRepository(database);
    const service = new FinanceService(repository, { environment: 'personal', now });
    await service.savePerson({ name: 'Pessoa fictícia', aliases: [], archived: false });
    const before = readFileSync(file);
    const auditCount = repository.audit().length;
    diskAvailable = false;
    await expect(service.saveExpense({ key: crypto.randomUUID(), description: 'Falha sintética', date: '2026-12-02', amountCents: 1000, payerId: repository.ownerId()!, groupId: null, shares: [{ personId: repository.ownerId()!, amountCents: 1000 }], method: 'manual' })).rejects.toThrow('Injected disk failure');
    expect(repository.expenses()).toHaveLength(0);
    expect(repository.audit()).toHaveLength(auditCount);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('migrates a synthetic version-one file to the latest schema without losing its owner, financial history or migration timestamp', async () => {
    const { file, persist } = temporaryFile();
    const SQL = await initSqlJs();
    const legacy = new SQL.Database();
    legacy.run('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    legacy.run(migrations[0].sql);
    legacy.run("INSERT INTO schema_migrations VALUES(1,'2026-11-01T00:00:00.000Z')");
    legacy.run("INSERT INTO people VALUES('synthetic-owner','Você','[]',0,1)");
    legacy.run('INSERT INTO profile VALUES(?,?,?)', ['local', 'synthetic-owner', JSON.stringify({ theme: 'light', timezone: 'America/Sao_Paulo' })]);
    legacy.run('INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ['legacy-expense', 'Compra sintética', '2026-11-01', 1234, 'synthetic-owner', null, 'Outros', '', 'manual', '', '', 1, 0, now().toISOString(), now().toISOString()]);
    legacy.run("INSERT INTO shares VALUES('legacy-expense','synthetic-owner',1234)");
    persist(legacy.export()); legacy.close();
    const upgraded = await track(readFileSync(file), persist);
    const service = new FinanceService(new FinanceRepository(upgraded), { environment: 'personal', now });
    const snapshot = await service.getSnapshot();
    expect(snapshot.ownerId).toBe('synthetic-owner');
    expect(snapshot.expenses).toMatchObject([{ id: 'legacy-expense', amountCents: 1234 }]);
    expect(upgraded.all('SELECT * FROM schema_migrations ORDER BY version')).toMatchObject([{ version: 1, applied_at: '2026-11-01T00:00:00.000Z' }, { version: 2 }, { version: 3 }, { version: 4 }]);
    expect(snapshot.movements).toEqual([]);
    close(upgraded);
    const reopened = await track(readFileSync(file), persist);
    expect(reopened.all('SELECT COUNT(*) AS total FROM schema_migrations')[0].total).toBe(migrations.length);
    expect(new FinanceRepository(reopened).expenses()).toHaveLength(1);
  });

  it('adds the raw bank source type when upgrading version two while preserving movement identity and local review', async () => {
    const { file, persist } = temporaryFile();
    const SQL = await initSqlJs();
    const legacy = new SQL.Database();
    legacy.run('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const migration of migrations.filter(item => item.version <= 2)) {
      legacy.run(migration.sql);
      legacy.run('INSERT INTO schema_migrations VALUES(?,?)', [migration.version, '2026-11-01T00:00:00.000Z']);
    }
    legacy.run("INSERT INTO bank_connections VALUES('synthetic-item',1)");
    legacy.run("INSERT INTO bank_accounts VALUES('synthetic-account','synthetic-item','external-account','Conta fictícia','BANK','BRL')");
    legacy.run('INSERT INTO bank_movements VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ['synthetic-movement', 'synthetic-item', 'synthetic-account', 'external-movement', '2026-11-01', 'Compra fictícia ignorada', -1234, 'BRL', 'DEBIT', 'ignored', 0, null]);
    persist(legacy.export()); legacy.close();
    const upgraded = await track(readFileSync(file), persist);
    const repository = new FinanceRepository(upgraded);
    expect(repository.movements()).toMatchObject([{ id: 'synthetic-movement', externalId: 'external-movement', amountCents: -1234, status: 'ignored', sourceType: 'DEBIT' }]);
    expect(upgraded.all('SELECT * FROM schema_migrations ORDER BY version').map(item => item.version)).toEqual([1, 2, 3, 4]);
    close(upgraded);
    const reopened = await track(readFileSync(file), persist);
    expect(new FinanceRepository(reopened).movements()).toHaveLength(1);
  });

  it('enforces foreign keys before and after transactions and exported backups', async () => {
    const database = await track();
    new FinanceService(new FinanceRepository(database), { environment: 'demo', now });
    expect(database.all('PRAGMA foreign_keys')[0].foreign_keys).toBe(1);
    database.export();
    expect(database.all('PRAGMA foreign_keys')[0].foreign_keys).toBe(1);
    expect(() => database.transaction(() => database.run("INSERT INTO shares VALUES('missing-expense','missing-person',1)"))).toThrow(/FOREIGN KEY/);
    expect(database.all('SELECT * FROM shares')).toEqual([]);
    expect(database.all('PRAGMA foreign_keys')[0].foreign_keys).toBe(1);
  });

  it('rejects a newer schema before persisting or provisioning a profile', async () => {
    const SQL = await initSqlJs();
    const future = new SQL.Database();
    future.run('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    future.run("INSERT INTO schema_migrations VALUES(99,'2026-12-02T00:00:00Z')");
    const bytes = future.export(); future.close();
    let writes = 0;
    await expect(openDatabase(bytes, () => { writes += 1; })).rejects.toThrow(/mais recente/);
    expect(writes).toBe(0);
  });
});
