import type { DespesasApi } from './model';
declare global { interface Window { despesas?: DespesasApi } }
declare module 'sql.js/dist/sql-asm.js' { export { default } from 'sql.js'; }
