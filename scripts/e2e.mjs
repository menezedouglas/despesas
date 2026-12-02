import { _electron, chromium, expect } from '@playwright/test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root=resolve('.'), temporary=await mkdtemp(join(tmpdir(),'despesas-e2e-'));
const output=join(root,'test-results');await mkdir(output,{recursive:true});
const results=[];
const report=(name)=>{results.push(name);console.log('PASS '+name);};
const launch=async(environment,directory)=>{
  const env={...process.env,APP_ENV:environment,DESPESAS_TEST_USER_DATA:directory,ELECTRON_ENABLE_LOGGING:'0'};
  delete env.ELECTRON_RUN_AS_NODE;
  for(const key of Object.keys(env))if(key.startsWith('PLUGGY_'))delete env[key];
  const application=await _electron.launch({args:[root],env,colorScheme:null,timeout:45000});
  const page=await application.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('crash',()=>console.error('RENDERER CRASH'));
  application.process().stderr?.on('data',bytes=>{const text=bytes.toString();if(/Error|Exception|BUSINESS/.test(text))console.error(text);});
  page.on('pageerror',error=>console.error('RENDERER '+error.message));
  await expect(page.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible({timeout:30000});
  return {application,page};
};
async function createPerson(page,name){
  await page.getByRole('button',{name:'Cadastrar pessoa',exact:true}).first().click();
  const dialog=page.getByRole('dialog').last();await dialog.getByLabel('Nome',{exact:true}).fill(name);
  await dialog.getByRole('button',{name:'Cadastrar pessoa',exact:true}).click();
  await expect(dialog).toHaveCount(0);
}
async function createExpense(page,name,participant){
  await page.getByRole('button',{name:'Preencher manualmente',exact:true}).click();
  const dialog=page.getByRole('dialog').last();
  await dialog.getByLabel(/Descrição/).fill(name);await dialog.getByLabel(/Valor total/).fill('120,00');
  await dialog.getByLabel('Quem pagou?',{exact:true}).selectOption({label:'Você'});
  await dialog.getByRole('checkbox',{name:new RegExp(participant)}).check();
  await dialog.getByRole('button',{name:'Registrar despesa',exact:true}).click();await expect(dialog).toHaveCount(0);
}
let running;
try{
  running=await launch('demo',join(temporary,'demo'));
  const {application,page}=running;
  const initial=await page.evaluate(()=>window.despesas.getSnapshot());
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  const security=await application.evaluate(({BrowserWindow})=>{const p=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return {sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration};});
  assert.deepEqual(security,{sandbox:true,contextIsolation:true,nodeIntegration:false});report('Electron sandbox and contextBridge');
  const accountFeatures=await page.evaluate(async()=>{
    const state=await window.despesas.getSnapshot();const bank=state.accounts.find(a=>a.type==='BANK'),card=state.accounts.find(a=>a.type==='CREDIT'),bill=state.bills[0];
    await window.despesas.saveAccountSettings({accountId:card.id,defaultPersonId:state.people.find(p=>p.name==='Ana').id,paymentAccountId:bank.id});
    await window.despesas.saveBillSettings({billId:bill.id,paymentAccountId:bank.id});
    await window.despesas.importStatement({dateFrom:'2026-12-01',dateTo:'2026-12-02'});
    const updated=await window.despesas.getSnapshot();return {period:updated.bank.lastPeriod,paymentAccountId:updated.bills[0].paymentAccountId,expectedPaymentAccountId:bank.id};
  });
  assert.deepEqual(accountFeatures.period,{dateFrom:'2026-12-01',dateTo:'2026-12-02'});assert.equal(accountFeatures.paymentAccountId,accountFeatures.expectedPaymentAccountId);report('Typed IPC period, account responsibility and bill-payment associations');
  const invalid=await page.evaluate(async()=>{try{await window.despesas.savePerson({name:'Intrusão',aliases:[],archived:false,environment:'personal'});return false;}catch{return true;}});assert.ok(invalid);report('IPC rejected unrecognized environment argument');
  const secondWindow=application.waitForEvent('window');await application.evaluate(({Menu})=>Menu.getApplicationMenu().items[0].submenu.items[0].click());const second=await secondWindow;
  await expect(second.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Pessoas',exact:true}).click();await createPerson(page,'Pessoa da janela A');
  const a=await page.evaluate(()=>window.despesas.getSnapshot()),b=await second.evaluate(()=>window.despesas.getSnapshot());assert.equal(a.people.length,initial.people.length+1);assert.equal(b.people.length,initial.people.length);
  await page.getByRole('link',{name:'Pular para o conteúdo',exact:true}).focus();await page.keyboard.press('Enter');
  assert.equal((await page.evaluate(()=>window.despesas.getSnapshot())).people.length,initial.people.length+1);report('Keyboard skip link preserves the demo document and IPC');
  await page.getByRole('button',{name:'Resumo',exact:true}).click();await createExpense(page,'Despesa da janela A','Pessoa da janela A');
  assert.equal((await second.evaluate(()=>window.despesas.getSnapshot())).expenses.length,initial.expenses.length);
  await page.reload();await expect(page.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible();assert.equal((await page.evaluate(()=>window.despesas.getSnapshot())).expenses.length,initial.expenses.length);report('Two demo windows isolated; reload resets people and expense');
  await page.screenshot({path:join(output,'electron-summary.png'),fullPage:true});
  for(const [label,file] of [['Despesas','expenses'],['Acertos','settlements'],['Extrato bancário','bank'],['Pessoas','people'],['Grupos','groups']]){await page.getByRole('button',{name:new RegExp(`^${label}(?:$| )`)}).first().click();await page.screenshot({path:join(output,`electron-${file}.png`),fullPage:true});}
  await page.getByRole('button',{name:'Preferências',exact:true}).click();
  const nativeWindow=await application.browserWindow(page);await nativeWindow.evaluate(window=>window.focus());
  const theme=page.getByLabel('Tema',{exact:true});
  await theme.selectOption('dark');await page.getByRole('button',{name:'Salvar preferências',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect.poll(()=>application.evaluate(({nativeTheme})=>nativeTheme.themeSource)).toBe('dark');
  assert.equal(await application.evaluate(({nativeTheme})=>nativeTheme.shouldUseDarkColors),true);
  await theme.selectOption('light');await page.getByRole('button',{name:'Salvar preferências',exact:true}).click();
  await expect.poll(()=>application.evaluate(({nativeTheme})=>nativeTheme.themeSource)).toBe('light');
  assert.equal(await application.evaluate(({nativeTheme})=>nativeTheme.shouldUseDarkColors),false);
  await theme.selectOption('system');await page.getByRole('button',{name:'Salvar preferências',exact:true}).click();
  await expect.poll(()=>application.evaluate(({nativeTheme})=>nativeTheme.themeSource)).toBe('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme',await application.evaluate(({nativeTheme})=>nativeTheme.shouldUseDarkColors?'dark':'light'));
  await theme.selectOption('dark');await page.getByRole('button',{name:'Salvar preferências',exact:true}).click();
  await expect.poll(()=>application.evaluate(({nativeTheme})=>nativeTheme.themeSource)).toBe('dark');
  await page.getByRole('button',{name:'Resumo',exact:true}).click();await page.screenshot({path:join(output,'electron-dark.png'),fullPage:true});
  await application.close();running=undefined;report('Six desktop pages captured; native dark/light/system themes follow preferences');
  running=await launch('personal',join(temporary,'personal'));
  await expect(running.page.getByRole('heading',{name:'Com quem você vai dividir?',exact:true})).toBeVisible();
  await createPerson(running.page,'Pessoa Teste');await createExpense(running.page,'Jantar offline','Pessoa Teste');
  await running.page.getByRole('button',{name:'Acertos',exact:true}).click();
  await running.page.getByRole('button',{name:'Registrar acerto',exact:true}).first().click();
  const settlementDialog=running.page.getByRole('dialog');await settlementDialog.getByLabel(/Valor do acerto/).fill('25,00');await settlementDialog.getByRole('button',{name:'Confirmar acerto',exact:true}).click();await expect(settlementDialog).toHaveCount(0);
  const personal=await running.page.evaluate(()=>window.despesas.getSnapshot());assert.equal(personal.expenses.length,1);assert.equal(personal.settlements.length,1);assert.equal(personal.pending[0].amountCents,9500);
  await running.application.close();running=undefined;
  running=await launch('personal',join(temporary,'personal'));const reopened=await running.page.evaluate(()=>window.despesas.getSnapshot());assert.equal(reopened.expenses[0].description,'Jantar offline');assert.equal(reopened.settlements[0].amountCents,2500);report('Personal offline expense and partial settlement survive restart');
  await running.application.close();running=undefined;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1365,height:1000},offline:true});context.setDefaultTimeout(15000);const tabA=await context.newPage(),tabB=await context.newPage();const url=pathToFileURL(join(root,'dist','Despesas.html')).href;
    const errors=[];tabA.on('pageerror',error=>errors.push(error.message));
    await Promise.all([tabA.goto(url),tabB.goto(url)]);await expect(tabA.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible();await expect(tabB.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible();
    assert.equal(await tabA.evaluate(()=>typeof window.despesas),'undefined');
    await tabA.getByRole('button',{name:'Pessoas',exact:true}).click();await createPerson(tabA,'Pessoa da aba A');await tabA.getByRole('button',{name:'Resumo',exact:true}).click();await createExpense(tabA,'Despesa da aba A','Pessoa da aba A');
    await tabB.getByRole('button',{name:'Pessoas',exact:true}).click();await expect(tabB.getByRole('heading',{name:'Pessoa da aba A',exact:true})).toHaveCount(0);
    await tabA.reload();await expect(tabA.getByRole('heading',{name:'Resumo',exact:true})).toBeVisible();await tabA.getByRole('button',{name:'Pessoas',exact:true}).click();await expect(tabA.getByRole('heading',{name:'Pessoa da aba A',exact:true})).toHaveCount(0);report('Two offline HTML tabs isolated; reload clears edits');
    await tabA.getByRole('button',{name:'Resumo',exact:true}).click();await tabA.getByLabel('Descreva a despesa',{exact:true}).fill('Ana pagou 10 reais de comida, dividido igualmente entre eu e Ana');await tabA.getByRole('button',{name:'Continuar',exact:true}).click();await expect(tabA.getByRole('heading',{name:'Confira a despesa',exact:true})).toBeVisible();await tabA.getByRole('button',{name:'Registrar despesa',exact:true}).click();await expect(tabA.getByRole('dialog')).toHaveCount(0);report('Phrase -> compact review -> single confirmation in offline HTML');
    await tabA.getByRole('button',{name:/^Extrato bancário/}).click();await tabA.getByRole('button',{name:'Importar extrato',exact:true}).click();await tabA.getByRole('dialog').getByRole('button',{name:'Importar período',exact:true}).click();await expect(tabA.getByText('Restaurante da Praça',{exact:true})).toBeVisible();report('Offline simulated bank import with an explicit period');
    await tabA.setViewportSize({width:540,height:900});await tabA.screenshot({path:join(output,'browser-narrow.png'),fullPage:true});
    assert.ok(await tabA.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await tabA.keyboard.press('Tab');assert.notEqual(await tabA.evaluate(()=>document.activeElement?.tagName),'BODY');
    assert.deepEqual(errors,[]);report('Narrow layout, keyboard focus and no browser runtime errors');
    await context.close();
  }finally{await browser.close();}
  await writeFile(join(output,'e2e-results.json'),JSON.stringify({timestamp:new Date().toISOString(),temporary,results},null,2));console.log(`Evidence: ${output}`);
}finally{if(running)await running.application.close();}
