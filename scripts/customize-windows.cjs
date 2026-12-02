const { spawnSync } = require('node:child_process');
const { join, resolve } = require('node:path');
module.exports = async context => {
  if(context.electronPlatformName!=='win32')return;
  const executable=join(context.appOutDir,'Despesas.exe');
  const tool=resolve('node_modules/electron-winstaller/vendor/rcedit.exe');
  const result=spawnSync(tool,[executable,'--set-icon',resolve('assets/icon.ico'),'--set-version-string','ProductName','Despesas','--set-version-string','FileDescription','Despesas','--set-file-version','1.0.0','--set-product-version','1.0.0'],{stdio:'inherit',windowsHide:true});
  if(result.status!==0)throw new Error('Unable to apply the Windows app icon');
};
