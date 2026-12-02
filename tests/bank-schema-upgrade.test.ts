import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { migrations } from '../src/infrastructure/migrations';
import { openDatabase, type LocalDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import { FinanceService } from '../src/application/service';
import type { BankBill } from '../src/shared/model';

const databases: LocalDatabase[] = [], directories: string[] = [];
const now = () => new Date('2026-12-02T15:00:00.000Z');
afterEach(() => { for (const database of databases.splice(0)) database.close(); for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function close(database: LocalDatabase) { databases.splice(databases.indexOf(database), 1); database.close(); }
function temporaryFile() {
  const directory = mkdtempSync(join(tmpdir(), 'despesas-banking-schema-')); directories.push(directory);
  const file = join(directory, 'synthetic.sqlite');
  return { file, persist: (bytes: Uint8Array) => { writeFileSync(file+'.tmp',bytes); renameSync(file+'.tmp',file); } };
}

describe('bank associations schema upgrade', () => {
  it('upgrades a synthetic version-three file and backfills imported expense accounts without changing financial history', async () => {
    const { file, persist } = temporaryFile();
    const SQL = await initSqlJs(), legacy = new SQL.Database();
    legacy.run('PRAGMA foreign_keys=ON');
    legacy.run('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at TEXT NOT NULL)');
    for (const migration of migrations.filter(value => value.version <= 3)) { legacy.run(migration.sql); legacy.run('INSERT INTO schema_migrations VALUES(?,?)',[migration.version,'2026-11-01T00:00:00.000Z']); }
    legacy.run("INSERT INTO people VALUES('owner','Você','[]',0,1),('ana','Ana fictícia','[]',0,1)");
    legacy.run('INSERT INTO profile VALUES(?,?,?)',['local','owner',JSON.stringify({theme:'light',timezone:'America/Sao_Paulo'})]);
    legacy.run("INSERT INTO bank_connections VALUES('item',1)");
    legacy.run("INSERT INTO bank_accounts VALUES('card','item','source-card','Cartão fictício','CREDIT','BRL')");
    for (const [id, method] of [['imported','imported'],['manual','manual']]) {
      legacy.run('INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[id,'Jantar fictício','2026-11-10',12000,'owner',null,'Alimentação','Nota original',method,'','',1,0,now().toISOString(),now().toISOString()]);
      legacy.run('INSERT INTO shares VALUES(?,?,?)',[id,'ana',12000]);
    }
    legacy.run('INSERT INTO bank_movements VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',['movement','item','card','source-movement','2026-11-10','Jantar fictício',12000,'BRL','DEBIT','linked',0,null,'DEBIT']);
    legacy.run("INSERT INTO movement_links VALUES('movement','imported')");
    legacy.run('INSERT INTO settlements VALUES(?,?,?,?,?,?,?,?,?)',['settlement','ana','owner',null,2500,'2026-12-01',1,0,now().toISOString()]);
    legacy.run('INSERT INTO audit VALUES(?,?,?,?,?,?,?,?)',['audit','expense','imported','create','owner',1,now().toISOString(),JSON.stringify({synthetic:true})]);
    legacy.run('INSERT INTO idempotency VALUES(?,?,?)',['synthetic-original-key','original-request',JSON.stringify('imported')]);
    persist(legacy.export()); legacy.close();
    const database = await openDatabase(readFileSync(file),persist); databases.push(database);
    const repository = new FinanceRepository(database), service = new FinanceService(repository,{environment:'personal',now});
    const snapshot = await service.getSnapshot();
    expect(snapshot.expenses.find(value => value.id==='imported')).toMatchObject({accountId:'card',amountCents:12000,date:'2026-11-10',shares:[{personId:'ana',amountCents:12000}],note:'Nota original'});
    expect(snapshot.expenses.find(value => value.id==='manual')?.accountId ?? null).toBeNull();
    expect(snapshot.movements).toMatchObject([{id:'movement',expenseId:'imported',sourceType:'DEBIT'}]);
    expect(snapshot.settlements).toMatchObject([{id:'settlement',amountCents:2500,cancelled:false}]);
    expect(snapshot.audit).toMatchObject([{id:'audit',data:JSON.stringify({synthetic:true})}]);
    expect(repository.getIdempotency('synthetic-original-key')).toEqual({request:'original-request',result:JSON.stringify('imported')});
    expect(snapshot.bills).toEqual([]);
    expect(database.all('SELECT MAX(version) AS version FROM schema_migrations')[0].version).toBe(4);
    close(database);
    const reopened = await openDatabase(readFileSync(file),persist); databases.push(reopened);
    expect(new FinanceRepository(reopened).expenses().find(value => value.id==='imported')?.accountId).toBe('card');
    expect(reopened.all('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('persists local person, card-payment and bill overrides across a clean file reopen', async () => {
    const { file, persist } = temporaryFile();
    const database = await openDatabase(undefined,persist); databases.push(database);
    const repository = new FinanceRepository(database), service = new FinanceService(repository,{environment:'personal',now});
    const person = await service.savePerson({name:'Pessoa fictícia',aliases:[],archived:false});
    const bill: BankBill = {id:'bill',itemId:'item',accountId:'card',externalId:'source-bill',dueDate:'2027-01-10',closingDate:'2027-01-02',totalAmountCents:12000,currency:'BRL'};
    repository.transaction(()=>{
      repository.putAccount({id:'checking',itemId:'item',externalId:'source-bank',name:'Conta fictícia',type:'BANK',subtype:'CHECKING_ACCOUNT',currency:'BRL'});
      repository.putAccount({id:'card',itemId:'item',externalId:'source-card',name:'Cartão fictício',type:'CREDIT',subtype:'CREDIT_CARD',currency:'BRL'});
      repository.putBill(bill);
    });
    await service.saveAccountSettings({accountId:'card',defaultPersonId:person,paymentAccountId:'checking'});
    await service.saveBillSettings({billId:bill.id,paymentAccountId:'checking'});
    close(database);
    const restored = await openDatabase(readFileSync(file),persist); databases.push(restored);
    const snapshot = await new FinanceService(new FinanceRepository(restored),{environment:'personal',now}).getSnapshot();
    expect(snapshot.accounts.find(value=>value.id==='card')).toMatchObject({defaultPersonId:person,paymentAccountId:'checking'});
    expect(snapshot.bills).toMatchObject([{id:bill.id,paymentAccountId:'checking',totalAmountCents:12000}]);
    expect(snapshot.expenses).toEqual([]);
    expect(restored.all('PRAGMA foreign_key_check')).toEqual([]);
  });
});
