import { _electron, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('.');
const directory=await mkdtemp(join(tmpdir(),'despesas-e2e-bank-config-'));
const profile=join(directory,'personal');
await mkdir(profile,{recursive:true});
const itemIds=['synthetic-item-a','synthetic-item-b','synthetic-item-c','synthetic-item-d'];
const env={...process.env,APP_ENV:'personal',DESPESAS_TEST_USER_DATA:profile};
delete env.ELECTRON_RUN_AS_NODE;
for(const key of Object.keys(env))if(key.startsWith('PLUGGY_'))delete env[key];
let application;
async function open(){
  application=await _electron.launch({...(process.argv[2]?{executablePath:resolve(process.argv[2]),args:[]}:{args:[root]}),env,timeout:45000});
  const page=await application.firstWindow();
  await expect(page.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible({timeout:30000});
  return page;
}
async function close(){await application.close();application=undefined;}
try{
  let page=await open();
  await page.evaluate(()=>window.despesas.configureBank({itemIds:['synthetic-old-item'],accountIds:[]}));
  await close();
  await writeFile(join(profile,'config.env'),'APP_ENV=personal\nPLUGGY_ITEM_IDS= synthetic-item-a, synthetic-item-b ,synthetic-item-c,synthetic-item-d,synthetic-item-a,\nPLUGGY_ACCOUNT_IDS=\n');
  page=await open();
  let snapshot=await page.evaluate(()=>window.despesas.getSnapshot());
  assert.deepEqual(snapshot.bank.itemIds,itemIds);
  assert.equal(snapshot.bank.configured,false);
  await page.getByRole('button',{name:'Preferências',exact:true}).click();
  await expect(page.getByLabel(/Conexões autorizadas/)).toHaveValue(itemIds.join('\n'));
  await page.evaluate(()=>window.despesas.configureBank({itemIds:['synthetic-session-a','synthetic-session-b'],accountIds:['synthetic-account-b']}));
  assert.deepEqual((await page.evaluate(()=>window.despesas.getSnapshot())).bank.itemIds,['synthetic-session-a','synthetic-session-b']);
  await close();
  page=await open();
  assert.deepEqual((await page.evaluate(()=>window.despesas.getSnapshot())).bank.itemIds,itemIds);
  assert.deepEqual((await page.evaluate(()=>window.despesas.getSnapshot())).bank.accountIds,['synthetic-account-b']);
  await close();
  await unlink(join(profile,'config.env'));
  page=await open();
  assert.deepEqual((await page.evaluate(()=>window.despesas.getSnapshot())).bank.itemIds,['synthetic-session-a','synthetic-session-b']);
  await close();
  const result={timestamp:new Date().toISOString(),runtime:process.argv[2]??'source',itemCount:4,passed:['All four comma-separated items replace a stale saved selection and appear in preferences','Preferences can still change the current session','An explicit item list is reapplied after restart while blank optional accounts preserve the saved selection','Removing the variable restores saved preferences'],realBanking:false};
  await mkdir('test-results',{recursive:true});await writeFile('test-results/bank-configuration-results.json',JSON.stringify(result,null,2));
  for(const name of result.passed)console.log('PASS '+name);
}finally{if(application)await close();}
