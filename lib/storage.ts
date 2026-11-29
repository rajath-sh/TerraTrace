import type {Receipt} from './proof';
import {readCloudRecord,writeCloudRecord} from './cloud/browser-storage';
import {isInstitutionWorkspace} from './cloud/workspace-mode';
function useCloud() {
 return process.env.NEXT_PUBLIC_TERRATRACE_CLOUD === '1' &&
  typeof window !== 'undefined' && isInstitutionWorkspace(window.location.search);
}
export async function readPlanningRecord(key:string):Promise<unknown>{if(useCloud())return readCloudRecord(key);const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('records','readonly'),r=tx.objectStore('records').get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(Error('Saved planning data is unavailable.'));tx.oncomplete=()=>db.close();tx.onabort=()=>{db.close();reject(Error('Saved planning data is unavailable.'))}})}
export async function writePlanningRecord(key:string,value:unknown):Promise<void>{if(useCloud())return writeCloudRecord(key,value);const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put(value,key);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(Error('Planning could not be saved on this device. Export a copy instead.'))};tx.onabort=()=>{db.close();reject(Error('Planning storage is full or unavailable. Export a copy instead.'))}})}
function valid(value:unknown):Receipt[]{if(!Array.isArray(value))return [];return value.filter((r):r is Receipt=>!!r&&typeof r==='object'&&!!r.payload&&typeof r.payload==='object'&&/^0x[0-9a-f]{64}$/.test(r.digest)&&/^0x[0-9a-f]{64}$/.test(r.observationId)&&r.algorithm==='SHA-256'&&r.canonicalization==='TerraTrace sorted-key JSON v1'&&typeof r.createdAt==='string'&&Number.isFinite(Date.parse(r.createdAt)))}
function open():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open('terratrace-evidence',1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('Evidence storage is unavailable. Export your scenario instead.'))})}
export async function readReceipts():Promise<Receipt[]>{
 if(useCloud())return valid(await readCloudRecord('receipts'));
 try{const db=await open();const value=await new Promise<Receipt[]|undefined>((resolve,reject)=>{const tx=db.transaction('records','readonly'),r=tx.objectStore('records').get('receipts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);tx.oncomplete=()=>db.close()});if(Array.isArray(value))return valid(value);}catch{}
 try{return valid(JSON.parse(localStorage.getItem('terratrace-receipts-v1')??'[]'))}catch{return []}
}
export async function writeReceipts(receipts:Receipt[]){if(useCloud())return writeCloudRecord('receipts',receipts);const db=await open();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put(receipts,'receipts');tx.oncomplete=()=>{db.close();try{localStorage.removeItem('terratrace-receipts-v1')}catch{}resolve()};tx.onerror=()=>{db.close();reject(Error('Evidence could not be saved. Export your scenario to keep a copy.'))};tx.onabort=()=>{db.close();reject(Error('Evidence storage is full or unavailable. Export your scenario instead.'))}})}
