import { openDatabase } from './infrastructure/database';
import { FinanceRepository } from './infrastructure/repository';
import { FinanceService } from './application/service';
import { seedDemo } from './application/fixtures';
import { DEMO_ACCOUNT_ID, DEMO_CARD_ID, DEMO_ITEM_ID, DemoBankAdapter } from './bank/demo';
import type { DespesasApi } from './shared/model';
import { publicError } from './shared/validation';
export async function createBrowserApi():Promise<DespesasApi>{
  const database=await openDatabase();
  const service=new FinanceService(new FinanceRepository(database),{environment:'demo',now:()=>new Date('2026-12-02T15:00:00.000Z'),bank:new DemoBankAdapter(),itemIds:[DEMO_ITEM_ID],accountIds:[DEMO_ACCOUNT_ID,DEMO_CARD_ID]});
  await seedDemo(service);
  const operations=['getSnapshot','interpretDescription','saveExpense','cancelExpense','savePerson','saveGroup','recordSettlement','cancelSettlement','savePreferences','importStatement','reviewMovement','configureBank','saveAccountSettings','saveBillSettings'] as const;
  return Object.fromEntries(operations.map(operation=>[operation,async(...args:unknown[])=>{try{return await (service[operation] as (...args:unknown[])=>unknown).apply(service,args);}catch(error){throw new Error(publicError(error));}}])) as unknown as DespesasApi;
}
