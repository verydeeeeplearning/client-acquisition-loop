import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServiceFromEnv} from '../packages/runtime/bootstrap.mjs';
import {recentFeedback} from '../packages/core/feedback-input.mjs';
import {selectAccounts} from '../packages/core/selection.mjs';

test('feedback uses latest attributed evidence beyond the first 200 and includes CRM notes',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'cal-feedback-input-'));t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
 const service=await createServiceFromEnv({env:{CAL_MODE:'fixture',CAL_FIXTURE_SUITE:'multi-industry'},dataDir,inMemory:true});t.after(()=>service.close());
 const {batch}=await service.batch();const member=(await service.db.query('SELECT * FROM members WHERE batch_id=$1 ORDER BY account_id LIMIT 1',[batch.id])).rows[0];
 const account=member.snapshot.account;
 await service.db.query("INSERT INTO packs(id,member_id,token,scenario_id,product_release_id,material_id,manifest,status,created_at) VALUES('p',$1,'long-test-token','s','r','m','{}','private',now())",[member.id]);
 await service.db.query(`INSERT INTO inbound_events(id,provider,provider_event_id,type,account_id,data,occurred_at,received_at)
  SELECT 'event-'||g,'portal','event-'||g,'demo_completed',$1,jsonb_build_object('pack_id','p','text','evidence-'||g),
  '2026-09-22T03:00:00Z'::timestamptz-(205-g)*interval '1 minute',now() FROM generate_series(1,205) g`,[account.id]);
 await service.db.query("INSERT INTO inbound_events(id,provider,provider_event_id,type,account_id,data,occurred_at,received_at) VALUES('foreign','portal','foreign','demo_completed',$1,'{}','2026-09-22T03:01:00Z',now())",[account.id]);
 await service.db.query("INSERT INTO outcomes(id,event_id,account_id,batch_id,status,note,actor,occurred_at) VALUES('crm','crm',$1,$2,'interested','현재 업무에 맞는 문구를 요청했습니다.','operator','2026-09-22T03:02:00Z')",[account.id,batch.id]);
 const events=await recentFeedback(service.db,{industryId:account.industry_id,campaignId:service.config.campaign_id});
 assert.equal(events.length,200);assert.ok(events.some(e=>e.id==='event-205'));assert.ok(!events.some(e=>e.id==='event-1'||e.id==='foreign'));
 assert.equal(events.at(-1).id,'outcome:crm');assert.match(events.at(-1).evidence.text,/문구/);
 assert.ok(events.every((e,i)=>!i||e.occurred_at>=events[i-1].occurred_at));
 assert.deepEqual(await recentFeedback(service.db,{industryId:account.industry_id,campaignId:'different-campaign'}),[]);
});

test('balanced allocation preserves per-category rank and caps without starving other SMB categories',()=>{
 const accounts=[{id:'a1',industry_id:'a',fit_score:100},{id:'a2',industry_id:'a',fit_score:99},{id:'a3',industry_id:'a',fit_score:98},{id:'b1',industry_id:'b',fit_score:2},{id:'c1',industry_id:'c',fit_score:1}];
 const selected=selectAccounts(accounts,{industry_ids:['a','b','c'],allocation:'balanced',max_new_accounts_per_week:4,category_limits:{a:{max_per_batch:1}}});
 assert.deepEqual(selected.map(a=>a.id),['a1','b1','c1']);
 assert.equal(new Set(selected.map(a=>a.id)).size,selected.length);
});
