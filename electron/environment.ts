import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { AppEnvironment } from '../src/shared/model';
export interface ConfigurationPaths {
  packaged:boolean;
  userDataDirectory:string;
  workingDirectory:string;
  executablePath:string;
  syntheticProfile?:boolean;
  explicitPath?:string;
}
export function resolveConfigurationPath(options:ConfigurationPaths):string{
  const profileFiles=[join(options.userDataDirectory,'.env'),join(options.userDataDirectory,'config.env')];
  const explicitPath=options.explicitPath?.trim();
  if(!options.syntheticProfile&&explicitPath){
    if(!isAbsolute(explicitPath)||!existsSync(explicitPath)||!statSync(explicitPath).isFile())throw new Error('DESPESAS_CONFIG_FILE deve ser um caminho absoluto para um arquivo existente.');
    return explicitPath;
  }
  // A test profile must never discover credentials in the checkout, install folder or inherited path.
  const candidates=options.syntheticProfile?profileFiles:options.packaged?[...profileFiles,join(dirname(options.executablePath),'.env')]:[join(options.workingDirectory,'.env')];
  for(const candidate of candidates){
    if(!existsSync(candidate))continue;
    if(!statSync(candidate).isFile())throw new Error('Configuração local inválida: informe um arquivo .env ou config.env.');
    return candidate;
  }
  return candidates[0];
}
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
