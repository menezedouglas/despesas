import { _electron, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('.'),temporary=await mkdtemp(join(tmpdir(),'despesas-e2e-startup-config-'));
const executable=process.argv[2]?resolve(process.argv[2]):(await import('electron')).default;
const args=process.argv[2]?[]:[root];
const outside=join(temporary,'outside.env'),workingDirectory=join(temporary,'unrelated-working-directory');
await mkdir(workingDirectory);
const secret='synthetic-startup-secret-not-for-renderer';
await writeFile(outside,`APP_ENV=personal\nPLUGGY_CLIENT_ID=synthetic-outside-client\nPLUGGY_CLIENT_SECRET=${secret}\n`);
await writeFile(join(workingDirectory,'.env'),`APP_ENV=personal\nPLUGGY_CLIENT_SECRET=${secret}\n`);
const baseEnv={...process.env};
delete baseEnv.ELECTRON_RUN_AS_NODE;delete baseEnv.APP_ENV;
for(const key of Object.keys(baseEnv))if(key.startsWith('PLUGGY_'))delete baseEnv[key];
// This intentionally inherited external path must be ignored by a synthetic profile.
baseEnv.DESPESAS_CONFIG_FILE=outside;
const results=[];
const pass=name=>{results.push(name);console.log('PASS '+name);};
let application;
async function profile(name,files={}){
  const path=join(temporary,name);await mkdir(path);
  for(const [file,contents] of Object.entries(files))await writeFile(join(path,file),contents);
  return path;
}
async function open(path,overrides={}){
  application=await _electron.launch({executablePath:executable,args,cwd:workingDirectory,env:{...baseEnv,...overrides,DESPESAS_TEST_USER_DATA:path},colorScheme:null,timeout:45000});
  const page=await application.firstWindow();
  await expect(page.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible({timeout:30000});
  const snapshot=await page.evaluate(()=>window.despesas.getSnapshot());
  assert.ok(!JSON.stringify(snapshot).includes(secret),'Credential values must never enter the renderer snapshot.');
  return {page,snapshot};
}
async function close(){await application.close();application=undefined;}
try{
  const personal=await profile('env-personal',{'.env':`APP_ENV=personal\nPLUGGY_CLIENT_ID=synthetic-profile-client\nPLUGGY_CLIENT_SECRET=${secret}\nPLUGGY_ITEM_IDS= synthetic-a,synthetic-b,synthetic-c,synthetic-d,synthetic-a\n`});
  let {snapshot}=await open(personal);
  assert.equal(snapshot.environment,'personal');assert.equal(snapshot.bank.configured,true);
  assert.deepEqual(snapshot.bank.itemIds,['synthetic-a','synthetic-b','synthetic-c','synthetic-d']);
  assert.equal(snapshot.expenses.length,0);
  await close();
  pass('Profile .env selects personal mode and all four items without an inherited APP_ENV or exposed credentials');

  snapshot=(await open(personal)).snapshot;
  assert.equal(snapshot.environment,'personal');assert.equal(snapshot.bank.configured,true);
  await close();
  pass('Personal .env configuration remains effective after a complete restart');

  const legacy=await profile('legacy-config',{'config.env':'APP_ENV=personal\nPLUGGY_ITEM_IDS=synthetic-legacy-item\n'});
  snapshot=(await open(legacy)).snapshot;
  assert.equal(snapshot.environment,'personal');assert.deepEqual(snapshot.bank.itemIds,['synthetic-legacy-item']);
  await close();
  pass('Legacy config.env still selects personal mode without a process override');

  const precedence=await profile('single-file',{'.env':'APP_ENV=personal\nPLUGGY_ITEM_IDS=synthetic-env-item\n','config.env':`APP_ENV=demo\nPLUGGY_CLIENT_ID=synthetic-legacy-client\nPLUGGY_CLIENT_SECRET=${secret}\n`});
  snapshot=(await open(precedence)).snapshot;
  assert.equal(snapshot.environment,'personal');assert.equal(snapshot.bank.configured,false);
  assert.deepEqual(snapshot.bank.itemIds,['synthetic-env-item']);
  await close();
  pass('Profile .env takes precedence over config.env without mixing credentials from another file');

  const demo=await profile('explicit-demo',{'.env':`APP_ENV=demo\nPLUGGY_CLIENT_ID=synthetic-unused-client\nPLUGGY_CLIENT_SECRET=${secret}\n`});
  snapshot=(await open(demo)).snapshot;
  assert.equal(snapshot.environment,'demo');assert.equal(snapshot.expenses.length,4);
  await close();assert.equal(existsSync(join(demo,'personal','finance.sqlite')),false);
  pass('An explicit demo file stays isolated and does not create a personal database');

  const processOverride=await profile('process-override',{'.env':'APP_ENV=personal\n'});
  snapshot=(await open(processOverride,{APP_ENV:'demo'})).snapshot;
  assert.equal(snapshot.environment,'demo');await close();
  assert.equal(existsSync(join(processOverride,'personal','finance.sqlite')),false);
  pass('A deliberate process APP_ENV still overrides the selected file');

  const empty=await profile('empty-profile');
  snapshot=(await open(empty)).snapshot;
  assert.equal(snapshot.environment,'demo');await close();
  assert.equal(existsSync(join(empty,'personal','finance.sqlite')),false);
  pass('An isolated test profile never discovers checkout, cwd or inherited external configuration');

  const invalid=await profile('invalid-file',{'.env':`APP_ENV=invalid-synthetic-mode\nPLUGGY_CLIENT_SECRET=${secret}\n`});
  const rejected=spawnSync(executable,args,{cwd:workingDirectory,env:{...baseEnv,DESPESAS_TEST_USER_DATA:invalid},windowsHide:true,encoding:'utf8',timeout:15000});
  assert.equal(rejected.status,1);assert.match(rejected.stderr,/APP_ENV/);assert.ok(!rejected.stderr.includes(secret));
  assert.equal(existsSync(join(invalid,'personal','finance.sqlite')),false);
  pass('Invalid file mode is rejected before personal storage and without logging credentials');
  await mkdir(join(root,'test-results'),{recursive:true});
  const output=join(root,'test-results',process.argv[2]?'configuration-packaged-results.json':'configuration-results.json');
  await writeFile(output,JSON.stringify({timestamp:new Date().toISOString(),runtime:process.argv[2]??'source',syntheticProfilesOnly:true,realBankingAccess:false,results},null,2));
}finally{if(application)await close();}
