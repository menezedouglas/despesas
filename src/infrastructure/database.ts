import initSqlJs from 'sql.js/dist/sql-asm.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { migrations } from './migrations';
let engine: Promise<SqlJsStatic> | undefined;
export async function openDatabase(bytes?: Uint8Array, persist?: (bytes: Uint8Array) => void): Promise<LocalDatabase> {
  const SQL = await (engine ??= initSqlJs());
  return new LocalDatabase(SQL, bytes, persist);
}
export class LocalDatabase {
  private db: Database;
  private inTransaction = false;
  constructor(private SQL: SqlJsStatic, bytes?: Uint8Array, private persist?: (bytes: Uint8Array) => void) {
    this.db = new SQL.Database(bytes);
    this.db.run('PRAGMA foreign_keys = ON');
    this.db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const current = Number(this.all('SELECT COALESCE(MAX(version),0) AS version FROM schema_migrations')[0]?.version ?? 0);
    if (current > migrations.at(-1)!.version) throw new Error('BUSINESS:Esta base foi criada por uma versão mais recente do Despesas.');
    for (const migration of migrations.filter(m => m.version > current)) this.transaction(() => {
      this.db.run(migration.sql);
      this.run('INSERT INTO schema_migrations VALUES (?,?)', [migration.version,new Date().toISOString()]);
    });
  }
  all(sql: string, params: SqlValue[] = []): Record<string, SqlValue>[] {
    const statement = this.db.prepare(sql);
    try { statement.bind(params); const rows: Record<string, SqlValue>[] = []; while (statement.step()) rows.push(statement.getAsObject()); return rows; }
    finally { statement.free(); }
  }
  run(sql: string, params: SqlValue[] = []): void { this.db.run(sql, params); }
  transaction<T>(operation: () => T): T {
    if (this.inTransaction) throw new Error('Nested transaction is not supported');
    const before = this.export();
    this.inTransaction = true;
    try {
      this.db.run('PRAGMA foreign_keys = ON');
      this.db.run('BEGIN IMMEDIATE');
      const result = operation();
      this.db.run('COMMIT');
      if (this.persist) this.persist(this.export());
      return result;
    } catch (error) {
      try { this.db.run('ROLLBACK'); } catch { /* A committed transaction can still fail to persist. */ }
      this.db.close();
      this.db = new this.SQL.Database(before);
      this.db.run('PRAGMA foreign_keys = ON');
      throw error;
    } finally { this.inTransaction = false; }
  }
  export(): Uint8Array { const bytes = this.db.export(); this.db.run('PRAGMA foreign_keys = ON'); return bytes; }
  close(): void { this.db.close(); }
}
