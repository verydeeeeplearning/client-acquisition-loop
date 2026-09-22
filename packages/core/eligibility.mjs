import fs from 'node:fs/promises';
import {requireValue} from './util.mjs';

// The registry is policy input maintained outside Git. A discovered public
// address, a model answer, or website text can never create this permission.
export async function loadEligibilityRegistry(file){
 if(!file)return new Map();
 requireValue((await fs.stat(file)).size<=1024*1024,'Eligibility registry exceeds 1 MiB');
 const rows=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
 requireValue(Array.isArray(rows),'Eligibility registry must be an array');
 const registry=new Map();
 for(const row of rows){
  requireValue(row&&typeof row.account_id==='string'&&typeof row.email==='string'&&typeof row.allowed==='boolean','Invalid eligibility record');
  requireValue(!registry.has(row.account_id),'Duplicate eligibility account: '+row.account_id);
  requireValue(typeof row.policy_version==='string'&&typeof row.evidence_ref==='string'&&row.evidence_ref.length>0&&Number.isFinite(Date.parse(row.valid_until)),'Eligibility needs policy, evidence and expiry');
  registry.set(row.account_id,row);
 }
 return registry;
}
export function applyEligibility(account,registry,policyVersion,now=new Date()){
 const record=registry.get(account.id);if(!record)return account;
 const allowed=record.allowed&&record.email===account.email&&record.policy_version===policyVersion&&new Date(record.valid_until)>new Date(now);
 return {...account,eligibility:{allowed:Boolean(allowed),policy_version:record.policy_version,evidence_ref:record.evidence_ref,valid_until:record.valid_until}};
}
