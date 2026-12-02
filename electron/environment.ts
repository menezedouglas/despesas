import { existsSync, readFileSync } from 'node:fs';
import type { AppEnvironment } from '../src/shared/model';
export function parseConfiguredIdentifiers(value:string|undefined):string[]|undefined{
  if(value===undefined)return undefined;
  return [...new Set(value.split(',').map(identifier=>identifier.trim()).filter(Boolean))];
}
export function parseOptionalAccountIdentifiers(value:string|undefined):string[]|undefined{
  const identifiers=parseConfiguredIdentifiers(value);
  return identifiers?.length?identifiers:undefined;
}
export function parseEnvironment(value:string|undefined):AppEnvironment{
  const environment=value??'demo';
  if(environment!=='demo'&&environment!=='personal')throw new Error(`APP_ENV inválido: ${environment}. Use demo ou personal. Nenhuma base pessoal foi aberta.`);
  return environment;
}
export function readConfiguration(path:string,keys?:string[]):Record<string,string>{
  if(!existsSync(path))return {};
  const values:Record<string,string>={};
  for(const line of readFileSync(path,'utf8').split(/\r?\n/)){
    const match=line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);if(!match||keys&&!keys.includes(match[1]))continue;
    let value=match[2];if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);
    values[match[1]]=value;
  }
  return values;
}
