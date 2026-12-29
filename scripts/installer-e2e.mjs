import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { mkdtemp, mkdir, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { UUID } from 'builder-util-runtime';

if(process.platform!=='win32')throw new Error('Installer verification requires Windows.');
const root=resolve('.'),manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
assert.equal(manifest.build.win.target,'nsis');
assert.equal(manifest.build.nsis.oneClick,false);
assert.equal(manifest.build.nsis.deleteAppDataOnUninstall,false,'Installer QA must preserve app data.');
const guid=manifest.build.nsis.guid??UUID.v5(manifest.build.appId,UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'));
assert.match(guid,/^[\da-f-]{36}$/i);
const product=manifest.build.productName;
assert.match(manifest.name,/^[a-z0-9._-]+$/i);
const installer=resolve(process.argv[2]??join('release',`Despesas-Setup-${manifest.version}-Windows-x64.exe`));
assert.ok(existsSync(installer),'Build the Windows installer first.');
const quotePs=value=>"'"+value.replaceAll("'","''")+"'";
const env={...process.env};
delete env.ELECTRON_RUN_AS_NODE;delete env.APP_ENV;delete env.DESPESAS_TEST_USER_DATA;
for(const key of Object.keys(env))if(key.startsWith('PLUGGY_'))delete env[key];

function state(){
  const script=`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$setupGuid=${quotePs(guid)}
$setupProduct=${quotePs(product)}
$setupCacheName=${quotePs(manifest.name.toLowerCase()+'-updater')}
$setupEntries=@()
foreach($setupHive in @([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryHive]::LocalMachine)){
  foreach($setupView in @([Microsoft.Win32.RegistryView]::Registry32,[Microsoft.Win32.RegistryView]::Registry64)){
    $setupBase=[Microsoft.Win32.RegistryKey]::OpenBaseKey($setupHive,$setupView)
    try{
      foreach($setupPath in @("Software\\$setupGuid","Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\$setupGuid")){
        $setupKey=$setupBase.OpenSubKey($setupPath)
        if($null -ne $setupKey){
          try{$setupEntries+=@{hive=$setupHive.ToString();view=$setupView.ToString();key=$setupPath;location=$setupKey.GetValue('InstallLocation');uninstall=$setupKey.GetValue('UninstallString')}}finally{$setupKey.Dispose()}
        }
      }
    }finally{$setupBase.Dispose()}
  }
}
$setupLinks=@()
foreach($setupFolder in @('Programs','CommonPrograms','DesktopDirectory','CommonDesktopDirectory')){
  $setupDirectory=[Environment]::GetFolderPath([Environment+SpecialFolder]::$setupFolder,[Environment+SpecialFolderOption]::DoNotVerify)
  if($setupDirectory){
    $setupLink=Join-Path $setupDirectory "$setupProduct.lnk"
    $setupLinks+=@{kind=$setupFolder;path=$setupLink;exists=(Test-Path -LiteralPath $setupLink)}
  }
}
$setupLocalData=[Environment]::GetFolderPath('LocalApplicationData',[Environment+SpecialFolderOption]::DoNotVerify)
$setupCacheDirectory=Join-Path $setupLocalData $setupCacheName
$setupCacheFile=Join-Path $setupCacheDirectory 'installer.exe'
@{entries=@($setupEntries);shortcuts=@($setupLinks);processCount=@(Get-Process -Name $setupProduct -ErrorAction SilentlyContinue).Count;localData=$setupLocalData;cacheDirectory=$setupCacheDirectory;cacheFile=$setupCacheFile;cacheExists=(Test-Path -LiteralPath $setupCacheFile);cacheDirectoryExists=(Test-Path -LiteralPath $setupCacheDirectory)}|ConvertTo-Json -Depth 5 -Compress`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,env,timeout:15000});
  if(result.status!==0)throw new Error('Could not inspect installer registration safely. '+(result.stderr??''));
  return JSON.parse(result.stdout.trim().replace(/^\uFEFF/,''));
}
const baseline=state();
assert.deepEqual(baseline.entries,[],'An existing Despesas installation was found; refusing to replace it for QA.');
assert.ok(baseline.shortcuts.every(link=>!link.exists),'Existing Despesas shortcuts found; refusing to replace them for QA.');
assert.equal(baseline.processCount,0,'Close running Despesas executables before installer verification.');
assert.equal(baseline.cacheExists,false,'An existing installer cache was found; refusing to overwrite it for QA.');
if(baseline.cacheDirectoryExists)assert.ok(!lstatSync(baseline.cacheDirectory).isSymbolicLink(),'Installer cache must not be a link.');

const temporary=await mkdtemp(join(tmpdir(),'despesas-e2e-installer-'));
const installDirectory=join(temporary,'application',product);
const installedExecutable=join(installDirectory,`${product}.exe`);
const uninstaller=join(installDirectory,`Uninstall ${product}.exe`);
const output=join(root,'test-results');await mkdir(output,{recursive:true});
const report={timestamp:new Date().toISOString(),installer,temporary,installDirectory,syntheticProfilesOnly:true,realBankingAccess:false,results:[]};
const pass=name=>{report.results.push(name);console.log('PASS '+name);};
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const normalized=path=>resolve(path).toLowerCase();
function assertInside(parent,target){
  const child=relative(realpathSync(parent),resolve(target));
  assert.ok(child&&!child.startsWith('..')&&!isAbsolute(child),'Installer target must stay within its intended temporary directory.');
}
assertInside(tmpdir(),temporary);assertInside(temporary,installDirectory);
assertInside(baseline.localData,baseline.cacheDirectory);
assert.ok(!/["\r\n]/.test(installDirectory),'Unsupported character in temporary installer path.');

async function run(executable,args,verbatim=false){
  await new Promise((resolveRun,reject)=>{
    const child=spawn(executable,args,{cwd:root,env,windowsHide:true,windowsVerbatimArguments:verbatim,stdio:'inherit'});
    child.once('error',reject);
    child.once('exit',code=>code===0?resolveRun():reject(new Error('Installer verification process exited with code '+code)));
  });
}
async function until(check,timeout=30000){
  const deadline=Date.now()+timeout;
  while(!check()){if(Date.now()>deadline)throw new Error('Installer verification timed out.');await new Promise(resolveWait=>setTimeout(resolveWait,250));}
}
function registeredHere(current){
  assert.ok(current.entries.length>0,'Installer registration was not created.');
  assert.ok(current.entries.every(entry=>entry.hive==='CurrentUser'),'QA installation must remain per-user.');
  const installEntry=current.entries.find(entry=>entry.key.toLowerCase()===`software\\${guid}`.toLowerCase());
  assert.equal(typeof installEntry?.location,'string');
  assert.equal(normalized(installEntry.location),normalized(installDirectory),'Refusing cleanup outside the exact temporary installation.');
  const uninstallEntry=current.entries.find(entry=>entry.uninstall);
  assert.ok(uninstallEntry?.uninstall.toLowerCase().includes(normalized(uninstaller)),'Unexpected uninstaller registration.');
}
let installationStarted=false,uninstalled=false,syntheticDatabase,syntheticDatabaseHash;
try{
  pass('Existing installation, shortcuts and running-process guards passed');
  installationStarted=true;
  await run(installer,['/S','/currentuser','--no-desktop-shortcut',`/D=${installDirectory}`],true);
  await until(()=>existsSync(installedExecutable)&&existsSync(uninstaller));
  assertInside(temporary,realpathSync(installDirectory));
  const installedState=state();registeredHere(installedState);
  assert.ok(installedState.shortcuts.some(link=>link.kind==='Programs'&&link.exists),'Start menu shortcut was not created.');
  assert.ok(installedState.shortcuts.filter(link=>link.kind.includes('Desktop')).every(link=>!link.exists));
  pass('NSIS installed in the explicit temporary directory with per-user registration, Start menu shortcut and uninstaller');
  report.payloadSha256=hash(join(installDirectory,'resources','app.asar'));
  assert.equal(report.payloadSha256,hash(join(root,'release','win-unpacked','resources','app.asar')));
  pass('Installed application payload matches the audited packaged application');
  await run(process.execPath,[join(root,'scripts','packaged-e2e.mjs'),installedExecutable]);
  const packaged=JSON.parse(readFileSync(join(output,'packaged-results.json'),'utf8'));
  assert.equal(normalized(packaged.executable),normalized(installedExecutable));
  assert.equal(packaged.results.length,7);
  report.packagedRuntimeCases=packaged.results;
  syntheticDatabase=join(packaged.temporary,'personal','personal','finance.sqlite');
  assertInside(tmpdir(),packaged.temporary);assertInside(packaged.temporary,syntheticDatabase);
  assert.equal(readFileSync(syntheticDatabase).subarray(0,16).toString(),'SQLite format 3\0');
  syntheticDatabaseHash=hash(syntheticDatabase);
  pass('All seven runtime, persistence and recovery groups passed using the installed executable and synthetic profiles');
}catch(error){report.failure=error.message;throw error;}
finally{
  try{
    if(installationStarted&&existsSync(uninstaller)){
      await until(()=>state().processCount===0,10000);
      registeredHere(state());
      assertInside(temporary,realpathSync(uninstaller));
      await run(uninstaller,['/S','/currentuser']);
      await until(()=>!existsSync(installedExecutable)&&state().entries.length===0);
      const after=state();
      assert.ok(after.shortcuts.every(link=>!link.exists),'Test-created shortcuts were not removed.');
      if(existsSync(installDirectory)){
        assertInside(temporary,realpathSync(installDirectory));
        assert.deepEqual(await readdir(installDirectory),[],'Uninstaller left application files behind.');
        await rmdir(installDirectory);
        report.emptyInstallDirectoryRemovedByQa=true;
      }
      uninstalled=true;
      pass('Uninstaller removed application files, its registration and shortcuts; QA removed any empty temporary directory');
      if(syntheticDatabase){assert.equal(hash(syntheticDatabase),syntheticDatabaseHash);pass('Synthetic personal SQLite history remains unchanged after uninstall');}
      if(existsSync(baseline.cacheFile)){
        assertInside(baseline.localData,realpathSync(baseline.cacheFile));
        assert.ok(!lstatSync(baseline.cacheFile).isSymbolicLink());
        assert.equal(hash(baseline.cacheFile),hash(installer),'Refusing to remove an unrelated installer cache.');
        await unlink(baseline.cacheFile);
      }
      if(!baseline.cacheDirectoryExists&&existsSync(baseline.cacheDirectory)){
        assert.deepEqual(await readdir(baseline.cacheDirectory),[]);
        await rmdir(baseline.cacheDirectory);
      }
      report.testCreatedCacheRemoved=true;
      pass('Test-created installer cache was verified against the setup hash and removed');
    }
  }catch(error){report.cleanupFailure=error.message;throw error;}
  finally{
    report.uninstalled=uninstalled;
    report.status=!report.failure&&!report.cleanupFailure&&uninstalled?'passed':'failed';
    await writeFile(join(output,'installer-results.json'),JSON.stringify(report,null,2));
  }
}
