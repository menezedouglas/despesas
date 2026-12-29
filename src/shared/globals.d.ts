import type { DespesasApi, DesktopWindowApi } from './model';
declare global { interface Window { despesas?: DespesasApi; despesasWindow?: DesktopWindowApi } }
declare module 'sql.js/dist/sql-asm.js' { export { default } from 'sql.js'; }
