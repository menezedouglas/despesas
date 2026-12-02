import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
await mkdir('build',{recursive:true});
await build({entryPoints:['electron/main.ts'],bundle:true,platform:'node',format:'cjs',target:'node22',outfile:'build/main.cjs',external:['electron','sql.js/dist/sql-asm.js'],splitting:false});
await build({entryPoints:['electron/preload.ts'],bundle:true,platform:'node',format:'cjs',target:'node22',outfile:'build/preload.cjs',external:['electron']});
await copyFile('dist/index.html','dist/Despesas.html');
try{await copyFile('THIRD_PARTY_NOTICES.md','dist/THIRD_PARTY_NOTICES.md');}catch{ /* Notices are added before delivery. */ }
