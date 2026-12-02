import type { AccountSettingsInput, AuditEntry, BankAccount, BankBill, BankMovement, Expense, Group, Person, Preferences, Settlement } from '../shared/model';
import type { LocalDatabase } from './database';
export class FinanceRepository {
  constructor(readonly database: LocalDatabase) {}
  transaction<T>(operation:()=>T):T { return this.database.transaction(operation); }
  ownerId():string | null { return this.database.all('SELECT owner_id FROM profile')[0]?.owner_id as string ?? null; }
  initialize(owner: Person):void {
    this.putPerson(owner);
    this.database.run('INSERT INTO profile VALUES (?,?,?)',['local',owner.id,JSON.stringify({theme:'system',timezone:'America/Sao_Paulo'})]);
  }
  people():Person[] { return this.database.all('SELECT * FROM people ORDER BY id').map(r=>({id:String(r.id),name:String(r.name),aliases:JSON.parse(String(r.aliases)),archived:!!r.archived,version:Number(r.version)})); }
  putPerson(p:Person):void { this.database.run('INSERT INTO people VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,aliases=excluded.aliases,archived=excluded.archived,version=excluded.version',[p.id,p.name,JSON.stringify(p.aliases),+p.archived,p.version]); }
  groups():Group[] { const members=this.database.all('SELECT * FROM memberships WHERE active=1 ORDER BY person_id');return this.database.all('SELECT * FROM groups ORDER BY name,id').map(r=>({id:String(r.id),name:String(r.name),archived:!!r.archived,version:Number(r.version),memberIds:members.filter(m=>m.group_id===r.id).map(m=>String(m.person_id))})); }
  putGroup(g:Group):void {
    this.database.run('INSERT INTO groups VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,archived=excluded.archived,version=excluded.version',[g.id,g.name,+g.archived,g.version]);
    this.database.run('UPDATE memberships SET active=0 WHERE group_id=?',[g.id]);
    for(const id of g.memberIds) this.database.run('INSERT INTO memberships VALUES(?,?,1) ON CONFLICT(group_id,person_id) DO UPDATE SET active=1',[g.id,id]);
  }
  preferences():Preferences { return JSON.parse(String(this.database.all('SELECT preferences FROM profile')[0]?.preferences)); }
  putPreferences(p:Preferences):void {this.database.run('UPDATE profile SET preferences=? WHERE id=?',[JSON.stringify(p),'local']);}
  expenses():Expense[] {
    const shares=this.database.all('SELECT * FROM shares ORDER BY person_id');
    return this.database.all('SELECT * FROM expenses ORDER BY date DESC,created_at DESC,id').map(r=>({id:String(r.id),description:String(r.description),date:String(r.date),amountCents:Number(r.amount_cents),payerId:String(r.payer_id),groupId:r.group_id as string|null,accountId:r.account_id as string|null,category:String(r.category),note:String(r.note),method:r.method as Expense['method'],sourceText:String(r.source_text),parserVersion:String(r.parser_version),version:Number(r.version),cancelled:!!r.cancelled,createdAt:String(r.created_at),updatedAt:String(r.updated_at),shares:shares.filter(s=>s.expense_id===r.id).map(s=>({personId:String(s.person_id),amountCents:Number(s.amount_cents)}))}));
  }
  putExpense(e:Expense):void {
    this.database.run('INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET description=excluded.description,date=excluded.date,amount_cents=excluded.amount_cents,payer_id=excluded.payer_id,group_id=excluded.group_id,account_id=excluded.account_id,category=excluded.category,note=excluded.note,method=excluded.method,source_text=excluded.source_text,parser_version=excluded.parser_version,version=excluded.version,cancelled=excluded.cancelled,updated_at=excluded.updated_at',[e.id,e.description,e.date,e.amountCents,e.payerId,e.groupId,e.category,e.note,e.method,e.sourceText,e.parserVersion,e.version,+e.cancelled,e.createdAt,e.updatedAt,e.accountId??null]);
    this.database.run('DELETE FROM shares WHERE expense_id=?',[e.id]);
    for(const s of e.shares) this.database.run('INSERT INTO shares VALUES(?,?,?)',[e.id,s.personId,s.amountCents]);
  }
  settlements():Settlement[] { return this.database.all('SELECT * FROM settlements ORDER BY date DESC,created_at DESC').map(r=>({id:String(r.id),fromId:String(r.from_id),toId:String(r.to_id),groupId:r.group_id as string|null,amountCents:Number(r.amount_cents),date:String(r.date),version:Number(r.version),cancelled:!!r.cancelled,createdAt:String(r.created_at)})); }
  putSettlement(s:Settlement):void {this.database.run('INSERT INTO settlements VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,cancelled=excluded.cancelled',[s.id,s.fromId,s.toId,s.groupId,s.amountCents,s.date,s.version,+s.cancelled,s.createdAt]);}
  audit():AuditEntry[] { return this.database.all('SELECT * FROM audit ORDER BY timestamp DESC,id DESC').map(r=>({id:String(r.id),entityType:String(r.entity_type),entityId:String(r.entity_id),action:String(r.action),actorId:String(r.actor_id),version:Number(r.version),timestamp:String(r.timestamp),data:String(r.data)})); }
  addAudit(a:AuditEntry):void {this.database.run('INSERT INTO audit VALUES(?,?,?,?,?,?,?,?)',[a.id,a.entityType,a.entityId,a.action,a.actorId,a.version,a.timestamp,a.data]);}
  getIdempotency(key:string):{request:string;result:string}|null {const r=this.database.all('SELECT * FROM idempotency WHERE key=?',[key])[0];return r?{request:String(r.request),result:String(r.result)}:null;}
  putIdempotency(key:string,request:string,result:unknown):void {this.database.run('INSERT INTO idempotency VALUES(?,?,?)',[key,request,JSON.stringify(result??null)]);}
  setting(key:string):string|null{return this.database.all('SELECT value FROM settings WHERE key=?',[key])[0]?.value as string ?? null;}
  putSetting(key:string,value:string):void{this.database.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[key,value]);}
  accounts():BankAccount[]{return this.database.all('SELECT * FROM bank_accounts').map(r=>({id:String(r.id),itemId:String(r.item_id),externalId:String(r.external_id),name:String(r.name),type:String(r.type),currency:String(r.currency),subtype:r.subtype as string|null,defaultPersonId:r.default_person_id as string|null,paymentAccountId:r.payment_account_id as string|null}));}
  putAccount(a:BankAccount):void {this.database.run('INSERT INTO bank_connections(item_id) VALUES(?) ON CONFLICT(item_id) DO UPDATE SET active=1',[a.itemId]);this.database.run('INSERT INTO bank_accounts VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,type=excluded.type,currency=excluded.currency,subtype=COALESCE(excluded.subtype,bank_accounts.subtype)',[a.id,a.itemId,a.externalId,a.name,a.type,a.currency,a.subtype??null,a.defaultPersonId??null,a.paymentAccountId??null]);}
  putAccountSettings(input:AccountSettingsInput):void {this.database.run('UPDATE bank_accounts SET default_person_id=?,payment_account_id=? WHERE id=?',[input.defaultPersonId,input.paymentAccountId,input.accountId]);}
  bills():BankBill[]{return this.database.all('SELECT * FROM bank_bills ORDER BY due_date DESC,account_id,id').map(r=>({id:String(r.id),itemId:String(r.item_id),accountId:String(r.account_id),externalId:String(r.external_id),dueDate:String(r.due_date),closingDate:r.closing_date as string|null,totalAmountCents:Number(r.total_amount_cents),currency:String(r.currency),paymentAccountId:r.payment_account_id as string|null}));}
  putBill(b:BankBill):void {this.database.run('INSERT INTO bank_bills VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET due_date=excluded.due_date,closing_date=excluded.closing_date,total_amount_cents=excluded.total_amount_cents,currency=excluded.currency',[b.id,b.itemId,b.accountId,b.externalId,b.dueDate,b.closingDate,b.totalAmountCents,b.currency,b.paymentAccountId??null]);}
  putBillSettings(billId:string,paymentAccountId:string|null):void{this.database.run('UPDATE bank_bills SET payment_account_id=? WHERE id=?',[paymentAccountId,billId]);}
  movements():BankMovement[]{return this.database.all('SELECT m.*,l.expense_id FROM bank_movements m LEFT JOIN movement_links l ON l.movement_id=m.id ORDER BY date DESC,id').map(r=>({id:String(r.id),itemId:String(r.item_id),accountId:String(r.account_id),externalId:String(r.external_id),date:String(r.date),description:String(r.description),amountCents:Number(r.amount_cents),currency:String(r.currency),nature:String(r.nature),sourceType:String(r.source_type),billId:r.bill_id as string|null,status:r.status as BankMovement['status'],expenseId:r.expense_id as string|null,changed:!!r.changed,sourceUpdatedAt:r.source_updated_at as string|null}));}
  putMovement(m:BankMovement):void {
    const old=this.database.all('SELECT * FROM bank_movements WHERE id=?',[m.id])[0];
    const changed=old&&(old.changed||old.status==='linked'&&(old.date!==m.date||old.description!==m.description||old.amount_cents!==m.amountCents||old.currency!==m.currency||old.nature!==m.nature||m.billId&&old.bill_id!==m.billId));
    this.database.run('INSERT INTO bank_movements VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET date=excluded.date,description=excluded.description,amount_cents=excluded.amount_cents,currency=excluded.currency,nature=excluded.nature,source_type=excluded.source_type,bill_id=COALESCE(excluded.bill_id,bank_movements.bill_id),changed=excluded.changed,source_updated_at=excluded.source_updated_at',[m.id,m.itemId,m.accountId,m.externalId,m.date,m.description,m.amountCents,m.currency,m.nature,old?.status??m.status,+(!!changed),m.sourceUpdatedAt,m.sourceType??m.nature,m.billId??null]);
  }
  reviewMovement(id:string,status:BankMovement['status']):void {this.database.run('UPDATE bank_movements SET status=?,changed=0 WHERE id=?',[status,id]);}
  linkMovement(movementId:string,expenseId:string):void{this.database.run('INSERT INTO movement_links VALUES(?,?)',[movementId,expenseId]);this.reviewMovement(movementId,'linked');}
}
