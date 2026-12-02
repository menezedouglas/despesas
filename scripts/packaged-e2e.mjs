import { _electron, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const root=resolve('.'),temporary=await mkdtemp(join(tmpdir(),'despesas-packaged-')),output=join(root,'test-results');
await mkdir(output,{recursive:true});const results=[];let versions;
const report=name=>{results.push(name);console.log('PASS '+name);};
const executable=process.argv[2]?resolve(process.argv[2]):join(root,'release','win-unpacked','Despesas.exe');
async function launch(environment,directory){
  const env={...process.env,APP_ENV:environment,DESPESAS_TEST_USER_DATA:directory};delete env.ELECTRON_RUN_AS_NODE;for(const key of Object.keys(env))if(key.startsWith('PLUGGY_'))delete env[key];
  const application=await _electron.launch({executablePath:executable,args:[],env,timeout:45000});
  const page=await application.firstWindow();page.setDefaultTimeout(15000);await expect(page.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible({timeout:30000});
  assert.ok(await application.evaluate(({app})=>app.isPackaged));versions=await application.evaluate(()=>process.versions);return {application,page};
}
let active,demo;
try{
  const invalidProfile=join(temporary,'invalid');
  const invalidEnv={...process.env,APP_ENV:'invalid-test',DESPESAS_TEST_USER_DATA:invalidProfile};delete invalidEnv.ELECTRON_RUN_AS_NODE;for(const key of Object.keys(invalidEnv))if(key.startsWith('PLUGGY_'))delete invalidEnv[key];
  const invalid=spawnSync(executable,[],{env:invalidEnv,encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(invalid.status,1);assert.match(invalid.stderr,/APP_ENV inválido/);assert.equal(existsSync(join(invalidProfile,'personal')),false);report('Unknown startup environment rejected before touching a personal profile');
  active=await launch('demo',join(temporary,'demo'));const initial=await active.page.evaluate(()=>window.despesas.getSnapshot());assert.equal(initial.environment,'demo');assert.equal(initial.expenses.length,4);report('Packaged executable opens real SQLite demo with schema and fixtures');
  await active.application.close();active=undefined;
  const profile=join(temporary,'personal');active=await launch('personal',profile);
  await active.page.evaluate(async()=>{
    const snapshot=await window.despesas.getSnapshot();const personId=await window.despesas.savePerson({name:'Pessoa sintética',aliases:[],archived:false});
    await window.despesas.saveExpense({key:'packaged-expense',description:'Jantar sintético offline',date:snapshot.today,amountCents:12000,payerId:snapshot.ownerId,groupId:null,shares:[{personId:snapshot.ownerId,amountCents:6000},{personId,amountCents:6000}],method:'manual'});
    await window.despesas.recordSettlement({key:'packaged-settlement',fromId:personId,toId:snapshot.ownerId,groupId:null,amountCents:2500,date:snapshot.today});
  });
  await active.page.getByRole('link',{name:'Pular para o conteúdo',exact:true}).focus();await active.page.keyboard.press('Enter');
  assert.equal((await active.page.evaluate(()=>window.despesas.getSnapshot())).expenses.length,1);report('Keyboard skip link keeps the same document and its IPC access');
  await active.application.close();active=undefined;
  const bytes=await readFile(join(profile,'personal','finance.sqlite'));assert.equal(bytes.subarray(0,16).toString(),'SQLite format 3\0');
  active=await launch('personal',profile);let snapshot=await active.page.evaluate(()=>window.despesas.getSnapshot());assert.equal(snapshot.expenses[0].description,'Jantar sintético offline');assert.equal(snapshot.settlements[0].amountCents,2500);assert.equal(snapshot.pending[0].amountCents,3500);report('Packaged personal SQLite expense and settlement persist after clean restart');
  const crashed=active.page.waitForEvent('crash');await active.application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());await crashed;
  await active.application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.reload());
  await active.application.evaluate(async({BrowserWindow})=>{const contents=BrowserWindow.getAllWindows()[0].webContents;if(contents.isLoading())await new Promise(resolve=>contents.once('did-finish-load',resolve));const data=await contents.executeJavaScript('window.despesas.getSnapshot()');if(data.expenses.length!==1)throw new Error('Crash recovery lost the persisted expense');});
  report('Personal renderer crash and reload recover the persisted service');
  await active.application.close();active=await launch('personal',profile);
  demo=await launch('demo',profile);assert.equal((await demo.page.evaluate(()=>window.despesas.getSnapshot())).expenses.length,4);assert.equal((await active.page.evaluate(()=>window.despesas.getSnapshot())).expenses.length,1);report('Packaged demo and personal can coexist without crossing their process locks');
  await demo.application.close();demo=undefined;
  await active.page.evaluate(async()=>{const s=await window.despesas.getSnapshot(),expense=s.expenses[0];await window.despesas.cancelExpense({key:'packaged-cancel',id:expense.id,expectedVersion:expense.version});});
  snapshot=await active.page.evaluate(()=>window.despesas.getSnapshot());assert.equal(snapshot.expenses[0].cancelled,true);assert.equal(snapshot.settlements[0].cancelled,false);assert.equal(snapshot.pending[0].fromId,snapshot.ownerId);assert.equal(snapshot.pending[0].amountCents,2500);report('Packaged cancellation keeps audit and settlement, exposes amount to return');
  await active.page.screenshot({path:join(output,'packaged-personal.png'),fullPage:true});
  await writeFile(join(output,'packaged-results.json'),JSON.stringify({timestamp:new Date().toISOString(),executable,temporary,versions,results},null,2));
  console.log('Packaged runtime: '+JSON.stringify({electron:versions.electron,node:versions.node,chrome:versions.chrome}));
}finally{await demo?.application.close();await active?.application.close();}
