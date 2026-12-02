import type { AccountSettingsInput, AppEnvironment, BillSettingsInput, CancelInput, DespesasApi, Expense, ExpenseInput, GroupInput, ImportPeriod, PersonInput, Preferences, ReviewMovementInput, SettlementInput, Snapshot } from '../shared/model';
import { accountSettingsSchema, bankConfigurationSchema, billSettingsSchema, business, cancelSchema, expenseSchema, groupSchema, importPeriodSchema, interpretationSchema, personSchema, preferencesSchema, reviewSchema, settlementSchema } from '../shared/validation';
import { FinanceRepository } from '../infrastructure/repository';
import { calculatePending, parseDescription, todayInTimezone } from '../domain';
import type { BankAdapter } from '../bank/types';
import { BankError } from '../bank/types';
import { accountKind } from '../domain/banking';
export interface ServiceOptions { environment: AppEnvironment; now: () => Date; bank?: BankAdapter; bankConfigured?: boolean; itemIds?: string[]; accountIds?: string[] }
function canonical(value: unknown):string { if(Array.isArray(value)) return '['+value.map(canonical).join(',')+']';if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';return JSON.stringify(value); }
export class FinanceService implements DespesasApi {
  private importing = false;
  private bankSelection?:{itemIds:string[];accountIds:string[]};
  constructor(readonly repository: FinanceRepository, readonly options: ServiceOptions) {
    if(!repository.ownerId()) repository.transaction(()=>repository.initialize({id:'person-owner',name:'Você',aliases:['eu','mim','titular'],archived:false,version:1}));
  }
  private id():string {return crypto.randomUUID();}
  private now():string {return this.options.now().toISOString();}
  private today():string {return todayInTimezone(this.repository.preferences().timezone,this.options.now());}
  private audit(entityType:string,entityId:string,action:string,version:number,before:unknown,after:unknown):void {this.repository.addAudit({id:this.id(),entityType,entityId,action,actorId:this.repository.ownerId()!,version,timestamp:this.now(),data:JSON.stringify({before,after})});}
  private idempotent<T>(key:string,operation:string,input:unknown,work:()=>T):T {return this.repository.transaction(()=>{
    const request=canonical({operation,input});const previous=this.repository.getIdempotency(key);
    if(previous){if(previous.request!==request)business('Esta confirmação já foi usada com outros dados. Revise e confirme novamente.');return JSON.parse(previous.result) as T;}
    const result=work();this.repository.putIdempotency(key,request,result);return result;
  });}
  private checkVersion(old:{version:number}|undefined,expected:number|undefined):void{if(!old)business('O registro não foi encontrado neste perfil.');if(old.version!==expected)business('Este registro foi alterado em outra janela. Atualize os dados antes de confirmar. Seu rascunho foi preservado.');}
  async getSnapshot():Promise<Snapshot>{const r=this.repository;return {environment:this.options.environment,today:this.today(),ownerId:r.ownerId()!,preferences:r.preferences(),people:r.people(),groups:r.groups(),expenses:r.expenses(),settlements:r.settlements(),pending:calculatePending(r.expenses(),r.settlements()),accounts:r.accounts(),bills:r.bills(),movements:r.movements(),audit:r.audit(),bank:{configured:!!this.options.bankConfigured||this.options.environment==='demo',lastImportAt:r.setting('bank.lastImportAt'),sourceUpdatedAt:r.setting('bank.sourceUpdatedAt'),message:r.setting('bank.message')??(this.options.environment==='demo'?'Conexão fictícia, sem acesso a bancos reais.':'Integração bancária opcional. Configure as credenciais localmente.'),itemIds:this.itemIds(),accountIds:this.accountIds(),lastPeriod:JSON.parse(r.setting('bank.lastPeriod')??'null')}};}
  async interpretDescription(raw:{text:string;groupId:string|null;revision:number}){const input=interpretationSchema.parse(raw);const group=input.groupId?this.repository.groups().find(g=>g.id===input.groupId&&!g.archived):null;if(input.groupId&&!group)business('Escolha um grupo ativo deste perfil.');return parseDescription(input.text,{people:this.repository.people().filter(p=>!p.archived),ownerId:this.repository.ownerId()!,today:this.today(),groupId:input.groupId,memberIds:group?.memberIds,revision:input.revision});}
  async savePerson(raw:PersonInput):Promise<string>{const input=personSchema.parse(raw);return this.repository.transaction(()=>{const old=input.id?this.repository.people().find(p=>p.id===input.id):undefined;if(input.id)this.checkVersion(old,input.expectedVersion);if(input.id===this.repository.ownerId()&&input.archived)business('A pessoa titular não pode ser arquivada.');const p={id:input.id??this.id(),name:input.name,aliases:[...new Set(input.aliases)],archived:input.archived,version:(old?.version??0)+1};this.repository.putPerson(p);this.audit('person',p.id,old?'update':'create',p.version,old??null,p);return p.id;});}
  async saveGroup(raw:GroupInput):Promise<string>{const input=groupSchema.parse(raw);return this.repository.transaction(()=>{const old=input.id?this.repository.groups().find(g=>g.id===input.id):undefined;if(input.id)this.checkVersion(old,input.expectedVersion);if(new Set(input.memberIds).size!==input.memberIds.length)business('Selecione cada participante apenas uma vez.');const people=this.repository.people();for(const id of input.memberIds)if(!people.some(p=>p.id===id&&(!p.archived||old?.memberIds.includes(id))))business('Selecione participantes ativos deste perfil.');const g={id:input.id??this.id(),name:input.name,memberIds:input.memberIds,archived:input.archived,version:(old?.version??0)+1};this.repository.putGroup(g);this.audit('group',g.id,old?'update':'create',g.version,old??null,g);return g.id;});}
  async saveExpense(raw:ExpenseInput):Promise<string>{const input=expenseSchema.parse(raw);return this.idempotent(input.key,'saveExpense',input,()=>{
    const r=this.repository;const old=input.id?r.expenses().find(e=>e.id===input.id):undefined;
    if(input.id){this.checkVersion(old,input.expectedVersion);if(old!.cancelled)business('Uma despesa cancelada não pode ser editada.');}
    if(!old&&!r.people().some(p=>p.id!==r.ownerId()&&!p.archived)&&!r.groups().some(g=>!g.archived))business('Cadastre outra pessoa ou crie um grupo antes de lançar.');
    if(new Set(input.shares.map(s=>s.personId)).size!==input.shares.length)business('Selecione cada responsável apenas uma vez.');
    const total=input.shares.reduce((sum,s)=>sum+s.amountCents,0);if(!Number.isSafeInteger(total)||total!==input.amountCents)business('A soma das parcelas precisa ser igual ao valor da despesa.');
    const historicalIds=new Set(old?[old.payerId,...old.shares.map(s=>s.personId)]:[]);
    const ids=[input.payerId,...input.shares.map(s=>s.personId)];
    for(const id of ids)if(!r.people().some(p=>p.id===id&&(!p.archived||historicalIds.has(id))))business('Escolha pessoas ativas deste perfil.');
    if(input.groupId){const g=r.groups().find(g=>g.id===input.groupId);if(!g||(g.archived&&old?.groupId!==g.id))business('Escolha um grupo ativo deste perfil.');for(const id of ids)if(!g.memberIds.includes(id)&&!(old?.groupId===g.id&&historicalIds.has(id)))business('O pagador e os responsáveis precisam pertencer ao grupo.');}
    if(input.method==='interpreted'&&(!input.sourceText||!input.parserVersion))business('A frase de origem e a versão da interpretação precisam ser preservadas.');
    let movement;if(input.movementId){movement=r.movements().find(m=>m.id===input.movementId);if(!movement||movement.status!=='review'||movement.expenseId)business('Este movimento já foi revisado ou não pertence ao perfil.');if(movement.nature!=='DEBIT'||movement.currency!=='BRL'||movement.amountCents===0)business('Somente uma compra em reais identificada como débito pode gerar uma despesa.');if(input.amountCents!==Math.abs(movement.amountCents))business('Preserve o valor de origem do movimento bancário.');}
    if(input.method==='imported'&&!input.movementId&&!old)business('Escolha o movimento de origem.');
    const linkedMovement=movement??(old?r.movements().find(m=>m.expenseId===old.id):undefined);
    if(linkedMovement&&input.accountId!==undefined&&input.accountId!==linkedMovement.accountId)business('A conta de origem da despesa precisa ser a mesma do movimento importado.');
    const accountId=linkedMovement?.accountId??(input.accountId!==undefined?input.accountId:old?.accountId??null);
    if(accountId&&!r.accounts().some(a=>a.id===accountId))business('Escolha uma conta deste perfil.');
    const expense:Expense={id:input.id??this.id(),description:input.description,date:input.date,amountCents:input.amountCents,payerId:input.payerId,groupId:input.groupId,accountId,shares:input.shares,category:input.category,note:input.note,method:old?.method??input.method,sourceText:input.sourceText||old?.sourceText||'',parserVersion:input.parserVersion||old?.parserVersion||'',version:(old?.version??0)+1,cancelled:false,createdAt:old?.createdAt??this.now(),updatedAt:this.now()};
    r.putExpense(expense);if(movement)r.linkMovement(movement.id,expense.id);this.audit('expense',expense.id,old?'update':'create',expense.version,old??null,expense);return expense.id;
  });}
  async cancelExpense(raw:CancelInput):Promise<void>{const input=cancelSchema.parse(raw);this.idempotent(input.key,'cancelExpense',input,()=>{const old=this.repository.expenses().find(e=>e.id===input.id);this.checkVersion(old,input.expectedVersion);if(old!.cancelled)business('Esta despesa já foi cancelada.');const next={...old!,cancelled:true,version:old!.version+1,updatedAt:this.now()};this.repository.putExpense(next);this.audit('expense',next.id,'cancel',next.version,old,next);});}
  async recordSettlement(raw:SettlementInput):Promise<string>{const input=settlementSchema.parse(raw);return this.idempotent(input.key,'recordSettlement',input,()=>{
    const r=this.repository;if(input.fromId===input.toId)business('Escolha duas pessoas diferentes.');const pending=calculatePending(r.expenses(),r.settlements()).find(p=>p.fromId===input.fromId&&p.toId===input.toId&&p.groupId===input.groupId);
    if(!pending||input.amountCents>pending.amountCents)business('O valor do acerto excede a pendência atual deste par e contexto.');
    const s={...input,id:this.id(),version:1,cancelled:false,createdAt:this.now()};r.putSettlement(s);this.audit('settlement',s.id,'create',1,null,s);return s.id;
  });}
  async cancelSettlement(raw:CancelInput):Promise<void>{const input=cancelSchema.parse(raw);this.idempotent(input.key,'cancelSettlement',input,()=>{const old=this.repository.settlements().find(s=>s.id===input.id);this.checkVersion(old,input.expectedVersion);if(old!.cancelled)business('Este acerto já foi cancelado.');const next={...old!,cancelled:true,version:old!.version+1};this.repository.putSettlement(next);this.audit('settlement',next.id,'cancel',next.version,old,next);});}
  async savePreferences(raw:Preferences):Promise<void>{const input=preferencesSchema.parse(raw);this.repository.transaction(()=>{const old=this.repository.preferences();this.repository.putPreferences(input);this.audit('preferences','local','update',1,old,input);});}
  private itemIds():string[]{return this.bankSelection?.itemIds??this.options.itemIds??JSON.parse(this.repository.setting('bank.itemIds')??'[]');}
  private accountIds():string[]{return this.bankSelection?.accountIds??this.options.accountIds??JSON.parse(this.repository.setting('bank.accountIds')??'[]');}
  async configureBank(raw:{itemIds:string[];accountIds:string[]}):Promise<void>{const input=bankConfigurationSchema.parse(raw);if(this.options.environment==='demo')business('A demonstração utiliza apenas uma conexão fictícia.');const selection={itemIds:[...new Set(input.itemIds)],accountIds:[...new Set(input.accountIds)]};this.repository.transaction(()=>{this.repository.putSetting('bank.itemIds',JSON.stringify(selection.itemIds));this.repository.putSetting('bank.accountIds',JSON.stringify(selection.accountIds));this.audit('bank-configuration','local','update',1,null,selection);});this.bankSelection=selection;}
  async saveAccountSettings(raw:AccountSettingsInput):Promise<void>{const input=accountSettingsSchema.parse(raw);this.repository.transaction(()=>{
    const r=this.repository,account=r.accounts().find(a=>a.id===input.accountId);if(!account)business('Esta conta não pertence ao perfil.');
    if(input.defaultPersonId&&!r.people().some(p=>p.id===input.defaultPersonId&&!p.archived))business('Escolha uma pessoa ativa deste perfil.');
    if(input.paymentAccountId){if(accountKind(account)!=='card')business('A conta de pagamento só pode ser vinculada a um cartão de crédito.');this.validatePaymentAccount(input.paymentAccountId,account.id);}
    r.putAccountSettings(input);this.audit('account',account.id,'settings',1,account,{...account,...input});
  });}
  private validatePaymentAccount(accountId:string,sourceId:string):void{const target=this.repository.accounts().find(a=>a.id===accountId);if(!target||accountId===sourceId||accountKind(target)!=='bank')business('Escolha uma conta bancária deste perfil para pagar a fatura.');}
  async saveBillSettings(raw:BillSettingsInput):Promise<void>{const input=billSettingsSchema.parse(raw);this.repository.transaction(()=>{const bill=this.repository.bills().find(b=>b.id===input.billId);if(!bill)business('Esta fatura não pertence ao perfil.');if(input.paymentAccountId)this.validatePaymentAccount(input.paymentAccountId,bill.accountId);this.repository.putBillSettings(bill.id,input.paymentAccountId);this.audit('bill',bill.id,'settings',1,bill,{...bill,paymentAccountId:input.paymentAccountId});});}
  async importStatement(raw:ImportPeriod):Promise<void>{
    const period=importPeriodSchema.parse(raw);
    if(this.importing)business('Uma importação já está em andamento.');if(!this.options.bank)business('Configure as credenciais locais para usar a integração bancária.');
    const itemIds=this.itemIds(),accountIds=this.accountIds();if(this.options.environment==='personal'&&!itemIds.length)business('Informe os itemIds dos bancos já autorizados no Meu Pluggy.');
    this.importing=true;
    try{const result=await this.options.bank.importItems(itemIds,accountIds,page=>this.repository.transaction(()=>{for(const a of page.accounts)this.repository.putAccount(a);for(const b of page.bills??[]){const account=this.repository.accounts().find(a=>a.id===b.accountId);if(!account||account.itemId!==b.itemId||accountKind(account)!=='card')business('A fatura não corresponde a um cartão deste perfil.');this.repository.putBill(b);}for(const m of page.movements)if(m.date>=period.dateFrom&&m.date<=period.dateTo)this.repository.putMovement(m);}),period);
      this.repository.transaction(()=>{const message=result.selectionRequired?'Contas encontradas. Selecione as contas nas preferências e importe novamente.':'Importação concluída. Revise os movimentos antes de criar despesas.';this.repository.putSetting('bank.message',[message,...(result.warnings??[])].join(' '));if(!result.selectionRequired){this.repository.putSetting('bank.lastImportAt',this.now());this.repository.putSetting('bank.lastPeriod',JSON.stringify(period));if(result.sourceUpdatedAt)this.repository.putSetting('bank.sourceUpdatedAt',result.sourceUpdatedAt);}});
    }catch(error){const message=error instanceof BankError?error.message:'Falha na importação. As páginas concluídas foram preservadas; tente novamente.';this.repository.transaction(()=>this.repository.putSetting('bank.message',message));business(message);}finally{this.importing=false;}
  }
  async reviewMovement(raw:ReviewMovementInput):Promise<void>{
    const input=reviewSchema.parse(raw);
    this.idempotent(input.key,'reviewMovement',input,()=>{
      const r=this.repository,m=r.movements().find(m=>m.id===input.id);
      if(!m)business('Este movimento não pertence ao perfil.');
      if(m.status==='linked')business('Este movimento já está vinculado. O histórico foi preservado.');
      if(input.action==='link'){
        const e=r.expenses().find(e=>e.id===input.expenseId&&!e.cancelled);
        if(!e)business('Escolha uma despesa ativa deste perfil.');
        if(m.nature!=='DEBIT'||m.currency!=='BRL'||Math.abs(m.amountCents)!==e.amountCents)business('Confira a natureza, moeda e valor do movimento antes de vincular.');
        if(r.movements().some(v=>v.expenseId===e.id))business('Esta despesa já está vinculada a outro movimento.');
        if(e.accountId&&e.accountId!==m.accountId)business('A conta da despesa não corresponde à conta de origem do movimento.');
        if(!e.accountId){const updated={...e,accountId:m.accountId,version:e.version+1,updatedAt:this.now()};r.putExpense(updated);this.audit('expense',e.id,'link-movement',updated.version,e,updated);}
        r.linkMovement(m.id,e.id);
      }else r.reviewMovement(m.id,input.action==='ignore'?'ignored':'review');
      this.audit('movement',m.id,input.action,1,m,{expenseId:input.expenseId??null});
    });
  }
}
