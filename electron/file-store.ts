import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
export function readDatabase(path:string):Uint8Array|undefined{return existsSync(path)?new Uint8Array(readFileSync(path)):undefined;}
export function atomicWrite(path:string,bytes:Uint8Array):void{
  mkdirSync(dirname(path),{recursive:true});
  const temporary=path+'.tmp';let descriptor:number|undefined;
  try{descriptor=openSync(temporary,'w',0o600);writeFileSync(descriptor,bytes);fsyncSync(descriptor);closeSync(descriptor);descriptor=undefined;renameSync(temporary,path);}
  catch(error){if(descriptor!==undefined)closeSync(descriptor);if(existsSync(temporary))unlinkSync(temporary);throw error;}
}
