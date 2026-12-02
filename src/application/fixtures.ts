import type { FinanceService } from './service';
import { splitEqual } from '../domain';
import { accountKind } from '../domain/banking';
export async function seedDemo(service:FinanceService):Promise<void>{
  const r=service.repository;if(r.people().length>1)return;
  r.transaction(()=>{
    r.putPerson({id:'person-ana',name:'Ana',aliases:['Aninha'],archived:false,version:1});
    r.putPerson({id:'person-bruno',name:'Bruno',aliases:['Bru'],archived:false,version:1});
    r.putGroup({id:'group-home',name:'Casa compartilhada',memberIds:['person-owner','person-ana','person-bruno'],archived:false,version:1});
    r.putGroup({id:'group-weekend',name:'Fim de semana',memberIds:['person-owner','person-ana'],archived:false,version:1});
  });
  await service.saveExpense({key:'demo-dinner',description:'Jantar entre amigos',date:'2026-12-01',amountCents:12000,payerId:'person-owner',groupId:'group-home',shares:splitEqual(12000,['person-owner','person-ana','person-bruno']),category:'Alimentação',method:'manual'});
  await service.recordSettlement({key:'demo-settlement',fromId:'person-ana',toId:'person-owner',groupId:'group-home',amountCents:2500,date:'2026-12-02'});
  await service.saveExpense({key:'demo-market',description:'Compras da semana',date:'2026-12-02',amountCents:18690,payerId:'person-ana',groupId:'group-home',shares:splitEqual(18690,['person-owner','person-ana','person-bruno']),category:'Mercado',method:'manual'});
  await service.saveExpense({key:'demo-coffee',description:'Café e boas conversas',date:'2026-12-02',amountCents:4600,payerId:'person-owner',groupId:'group-weekend',shares:splitEqual(4600,['person-owner','person-ana']),category:'Alimentação',method:'manual'});
  await service.saveExpense({key:'demo-movie',description:'Cinema de domingo',date:'2026-11-29',amountCents:7200,payerId:'person-bruno',groupId:null,shares:splitEqual(7200,['person-owner','person-bruno']),category:'Lazer',method:'manual'});
  await service.recordSettlement({key:'demo-old-settlement',fromId:'person-owner',toId:'person-bruno',groupId:null,amountCents:1000,date:'2026-09-30'});
  await service.importStatement({dateFrom:'2026-01-01',dateTo:'2026-12-31'});
  const checking=r.accounts().find(a=>accountKind(a)==='bank'),card=r.accounts().find(a=>accountKind(a)==='card');
  if(checking)await service.saveAccountSettings({accountId:checking.id,defaultPersonId:r.ownerId()!,paymentAccountId:null});
  if(checking&&card)await service.saveAccountSettings({accountId:card.id,defaultPersonId:'person-ana',paymentAccountId:checking.id});
}
