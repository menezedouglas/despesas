import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, safeStorage } from 'electron';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { parseConfiguredIdentifiers, parseOptionalAccountIdentifiers, parseEnvironment, readConfiguration, resolveConfigurationPath } from './environment';
import { atomicWrite, readDatabase } from './file-store';
import { isTrustedDocumentUrl } from './security';
import { openDatabase } from '../src/infrastructure/database';
import { FinanceRepository } from '../src/infrastructure/repository';
import { FinanceService } from '../src/application/service';
import { seedDemo } from '../src/application/fixtures';
import { DEMO_ACCOUNT_ID, DEMO_CARD_ID, DEMO_ITEM_ID, DemoBankAdapter } from '../src/bank/demo';
import { publicError } from '../src/shared/validation';
import { APP_NAME, type AppEnvironment, type Preferences, type Snapshot } from '../src/shared/model';
import type { BankAdapter } from '../src/bank/types';
import type { LocalDatabase } from '../src/infrastructure/database';

app.setName(APP_NAME);
// The verification harness only accepts a synthetic profile under the OS temporary directory.
const testDirectory=process.env.DESPESAS_TEST_USER_DATA;
if(testDirectory){const target=resolve(testDirectory);const child=relative(resolve(tmpdir()),target);if(child.startsWith('..')||isAbsolute(child)||!/^despesas-(?:e2e|packaged)-[^\\/]+[\\/]/i.test(child))throw new Error('Invalid synthetic test profile');app.setPath('userData',target);}
let configurationPath:string;
let environment:AppEnvironment;
try{
  configurationPath=resolveConfigurationPath({packaged:app.isPackaged,userDataDirectory:app.getPath('userData'),workingDirectory:process.cwd(),executablePath:app.getPath('exe'),syntheticProfile:!!testDirectory,explicitPath:process.env.DESPESAS_CONFIG_FILE});
  environment=parseEnvironment(process.env.APP_ENV??readConfiguration(configurationPath,['APP_ENV']).APP_ENV);
}
catch(error){process.stderr.write((error as Error).message+'\n');app.exit(1);throw error;}
// A demo process must never signal or reveal an already running personal window.
if(environment==='demo')app.setPath('userData',join(app.getPath('userData'),'demo-runtime'));
if(!app.requestSingleInstanceLock()){app.exit(0);}
const rendererPath=join(__dirname,'../dist/index.html');
const rendererUrl=pathToFileURL(rendererPath).href;
type WindowSession={window:BrowserWindow;service?:FinanceService;database?:LocalDatabase;generation:number;ready:Promise<void>;theme:Preferences['theme']};
const sessions=new Map<number,WindowSession>();
let personalService:FinanceService|undefined;
let personalDatabase:LocalDatabase|undefined;

function applyNativeTheme(session:WindowSession):void{
  if(session.window.isDestroyed())return;
  // Electron's native theme is process-wide; follow the active window's preference.
  nativeTheme.themeSource=session.theme;
  session.window.setBackgroundColor(nativeTheme.shouldUseDarkColors?'#101010':'#F7F8F5');
}
nativeTheme.on('updated',()=>{
  const window=BrowserWindow.getFocusedWindow();
  if(window)window.setBackgroundColor(nativeTheme.shouldUseDarkColors?'#101010':'#F7F8F5');
});

async function createPersonalService():Promise<FinanceService>{
  const config={...readConfiguration(configurationPath),...process.env};
  const profileDirectory=join(app.getPath('userData'),'personal');
  const databasePath=join(profileDirectory,'finance.sqlite');
  let clientId=config.PLUGGY_CLIENT_ID,clientSecret=config.PLUGGY_CLIENT_SECRET;
  const protectedStore=safeStorage.isEncryptionAvailable()&&(process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text');
  const secretPath=join(profileDirectory,'pluggy.secret');
  if(protectedStore&&!clientSecret&&existsSync(secretPath)){
    try{const saved=JSON.parse(safeStorage.decryptString(readFileSync(secretPath)));clientId??=saved.clientId;clientSecret=saved.clientSecret;}catch{ /* Keep the offline profile usable when the OS vault is unavailable. */ }
  }
  if(protectedStore&&config.PLUGGY_REMEMBER_SECRET==='true'&&clientId&&clientSecret)atomicWrite(secretPath,safeStorage.encryptString(JSON.stringify({clientId,clientSecret})));
  let bank:BankAdapter|undefined;
  if(clientId&&clientSecret){const {PluggyClient}=await import('../src/bank/client');bank=new PluggyClient({clientId,clientSecret});}
  personalDatabase=await openDatabase(readDatabase(databasePath),bytes=>atomicWrite(databasePath,bytes));
  return new FinanceService(new FinanceRepository(personalDatabase),{environment:'personal',now:()=>new Date(),bank,bankConfigured:!!bank,itemIds:parseConfiguredIdentifiers(config.PLUGGY_ITEM_IDS),accountIds:parseOptionalAccountIdentifiers(config.PLUGGY_ACCOUNT_IDS)});
}
async function resetDemo(session:WindowSession):Promise<void>{
  const generation=++session.generation;session.service=undefined;session.database?.close();session.database=undefined;
  const database=await openDatabase();
  if(session.window.isDestroyed()||session.generation!==generation){database.close();return;}
  const service=new FinanceService(new FinanceRepository(database),{environment:'demo',now:()=>new Date('2026-12-02T15:00:00.000Z'),bank:new DemoBankAdapter(),itemIds:[DEMO_ITEM_ID],accountIds:[DEMO_ACCOUNT_ID,DEMO_CARD_ID]});
  await seedDemo(service);
  if(session.window.isDestroyed()||session.generation!==generation){database.close();return;}
  session.database=database;session.service=service;
}
function createWindow():BrowserWindow{
  const window=new BrowserWindow({width:1320,height:900,minWidth:480,minHeight:600,show:false,frame:false,title:APP_NAME,icon:join(__dirname,'../assets/icon.png'),backgroundColor:nativeTheme.shouldUseDarkColors?'#101010':'#F7F8F5',webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false,spellcheck:false,partition:environment==='demo'?'despesas-demo':undefined}});
  const contentsId=window.webContents.id;
  const session:WindowSession={window,generation:0,ready:Promise.resolve(),theme:'system'};
  sessions.set(contentsId,session);
  window.webContents.on('did-start-navigation',(_event,_url,inPlace,isMainFrame)=>{if(!isMainFrame||inPlace)return;if(environment==='demo')session.ready=resetDemo(session);else session.service=personalService;});
  if(environment==='personal')session.service=personalService;
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',(event,url)=>{if(!isTrustedDocumentUrl(url,rendererUrl))event.preventDefault();});
  window.webContents.on('will-attach-webview',event=>event.preventDefault());
  window.webContents.on('before-input-event',(event,input)=>{
    if(input.type!=='keyDown'||input.alt)return;
    const command=process.platform==='darwin'?input.meta:input.control,key=input.key.toLowerCase();
    if(key==='f11'&&!command){event.preventDefault();window.setFullScreen(!window.isFullScreen());return;}
    if(!command)return;
    if(key==='n'&&input.shift&&environment==='demo'){
      event.preventDefault();if(!input.isAutoRepeat)createWindow();
    }else if(key==='r'){
      event.preventDefault();if(input.shift)window.webContents.reloadIgnoringCache();else window.webContents.reload();
    }else if(key==='0'){
      event.preventDefault();window.webContents.setZoomLevel(0);
    }else if(key==='+'||key==='='||key==='-'){
      event.preventDefault();window.webContents.setZoomLevel(window.webContents.getZoomLevel()+(key==='-'?-.5:.5));
    }
  });
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  window.webContents.session.setPermissionCheckHandler(()=>false);
  window.webContents.session.on('will-download',event=>event.preventDefault());
  window.webContents.on('render-process-gone',()=>{session.generation++;session.service=undefined;session.database?.close();session.database=undefined;});
  window.on('closed',()=>{session.generation++;session.database?.close();sessions.delete(contentsId);});
  const sendWindowState=()=>{if(!window.webContents.isDestroyed())window.webContents.send('despesas:window-state',{maximized:window.isMaximized()});};
  window.on('maximize',sendWindowState);
  window.on('unmaximize',sendWindowState);
  window.on('focus',()=>applyNativeTheme(session));
  window.once('ready-to-show',()=>{applyNativeTheme(session);window.show();});
  void window.loadFile(rendererPath);
  return window;
}
ipcMain.handle('despesas:windowControl',(event,action:unknown)=>{
  try{
    const session=sessions.get(event.sender.id);
    if(!session||session.window.isDestroyed()||event.senderFrame!==event.sender.mainFrame||!isTrustedDocumentUrl(event.senderFrame.url,rendererUrl))throw new Error('Unauthorized IPC sender');
    const window=session.window;
    if(action==='getState')return {ok:true,value:{maximized:window.isMaximized()}};
    if(action==='minimize'){window.minimize();return {ok:true};}
    if(action==='toggleMaximize'){
      if(window.isMaximized())window.unmaximize();else window.maximize();
      return {ok:true,value:{maximized:window.isMaximized()}};
    }
    if(action==='close'){window.close();return {ok:true};}
    throw new Error('Unknown window control');
  }catch(error){return {ok:false,error:publicError(error)};}
});
const operations=['getSnapshot','interpretDescription','saveExpense','cancelExpense','savePerson','saveGroup','recordSettlement','cancelSettlement','savePreferences','importStatement','reviewMovement','configureBank','saveAccountSettings','saveBillSettings'] as const;
for(const operation of operations)ipcMain.handle(`despesas:${operation}`,async(event,input)=>{
  try{
    const session=sessions.get(event.sender.id);
    if(!session||session.window.isDestroyed()||event.senderFrame!==event.sender.mainFrame||!isTrustedDocumentUrl(event.senderFrame.url,rendererUrl))throw new Error('Unauthorized IPC sender');
    const generation=session.generation;
    await session.ready;
    if(generation!==session.generation||event.senderFrame!==event.sender.mainFrame||!isTrustedDocumentUrl(event.senderFrame.url,rendererUrl))throw new Error('Stale IPC document');
    if(!session.service)throw new Error('Session unavailable');
    if(operation==='getSnapshot'&&input!==undefined)throw new Error('Unexpected arguments');
    const value=await (session.service[operation] as (input?:unknown)=>Promise<unknown>).call(session.service,input);
    const theme=operation==='getSnapshot'?(value as Snapshot).preferences.theme:operation==='savePreferences'?(input as Preferences).theme:undefined;
    if(theme){session.theme=theme;if(session.window.isFocused()||!BrowserWindow.getFocusedWindow())applyNativeTheme(session);}
    return {ok:true,value};
  }catch(error){return {ok:false,error:publicError(error)};}
});
app.whenReady().then(async()=>{
  if(environment==='personal')personalService=await createPersonalService();
  Menu.setApplicationMenu(null);
  createWindow();
}).catch(error=>{dialog.showErrorBox('Despesas','Não foi possível abrir o aplicativo. Verifique a configuração e a cópia de segurança da base. '+publicError(error));app.exit(1);});
app.on('second-instance',()=>{if(environment==='demo')createWindow();else{const first=BrowserWindow.getAllWindows()[0];first?.show();first?.focus();}});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>{personalDatabase?.close();personalDatabase=undefined;});
