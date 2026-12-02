import { contextBridge, ipcRenderer } from 'electron';
import type { DespesasApi } from '../src/shared/model';
const invoke=async(operation:string,input?:unknown)=>{const result=await ipcRenderer.invoke(`despesas:${operation}`,input);if(!result.ok)throw new Error(result.error);return result.value;};
const api:DespesasApi={
  getSnapshot:()=>invoke('getSnapshot'),
  interpretDescription:input=>invoke('interpretDescription',input),
  saveExpense:input=>invoke('saveExpense',input),
  cancelExpense:input=>invoke('cancelExpense',input),
  savePerson:input=>invoke('savePerson',input),
  saveGroup:input=>invoke('saveGroup',input),
  recordSettlement:input=>invoke('recordSettlement',input),
  cancelSettlement:input=>invoke('cancelSettlement',input),
  savePreferences:input=>invoke('savePreferences',input),
  importStatement:input=>invoke('importStatement',input),
  reviewMovement:input=>invoke('reviewMovement',input),
  configureBank:input=>invoke('configureBank',input),
  saveAccountSettings:input=>invoke('saveAccountSettings',input),
  saveBillSettings:input=>invoke('saveBillSettings',input)
};
contextBridge.exposeInMainWorld('despesas',Object.freeze(api));
