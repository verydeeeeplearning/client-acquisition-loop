import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {loadEligibilityRegistry,applyEligibility} from '../packages/core/eligibility.mjs';

test('contact evidence never transfers to a different email, policy or expired permission',()=>{
 const account={id:'hq-a',email:'contact@example.com',eligibility:{allowed:false}},now=new Date('2026-09-22T03:00:00Z');
 const record={account_id:'hq-a',email:account.email,allowed:true,policy_version:'policy-1',evidence_ref:'permission:123',valid_until:'2026-10-01T00:00:00Z'};
 const registry=new Map([[account.id,record]]);
 assert.equal(applyEligibility(account,registry,'policy-1',now).eligibility.allowed,true);
 assert.equal(applyEligibility({...account,email:'other@example.com'},registry,'policy-1',now).eligibility.allowed,false);
 assert.equal(applyEligibility(account,registry,'policy-2',now).eligibility.allowed,false);
 assert.equal(applyEligibility(account,registry,'policy-1',new Date('2026-11-01')).eligibility.allowed,false);
 record.allowed=false;assert.equal(applyEligibility(account,registry,'policy-1',now).eligibility.allowed,false);
});
test('registry rejects ambiguous duplicates and malformed evidence',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cal-permission-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'permissions.json');const record={account_id:'hq-a',email:'contact@example.com',allowed:true,policy_version:'v1',evidence_ref:'record:1',valid_until:'2027-01-01'};
 await fs.writeFile(file,JSON.stringify([record]));assert.equal((await loadEligibilityRegistry(file)).size,1);
 await fs.writeFile(file,JSON.stringify([record,record]));await assert.rejects(loadEligibilityRegistry(file),/Duplicate/);
 await fs.writeFile(file,JSON.stringify([{...record,valid_until:'invalid'}]));await assert.rejects(loadEligibilityRegistry(file),/expiry/);
});
