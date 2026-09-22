import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServiceFromEnv} from '../packages/runtime/bootstrap.mjs';
import {createBatch,setPause} from '../packages/core/store.mjs';
import {researchSettings} from '../packages/research/settings.mjs';
import {createMonthlyResearch} from '../packages/research/workflow.mjs';
import {FixtureRoleRunner} from '../packages/agents/index.mjs';
import {runRecordedAgent} from '../packages/core/agent-journal.mjs';

const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const count=async(db,table) => Number((await one(db,`SELECT count(*) n FROM ${table}`)).n);
async function setup(t,start='2026-09-22T03:00:00Z') {
 const dataDir=await mkdtemp(join(tmpdir(),'cal-monthly-test-'));
 let current=new Date(start);
 const service=await createServiceFromEnv({env:{CAL_MODE:'fixture',CAL_FIXTURE_SUITE:'monthly-research'},dataDir,inMemory:true,clock:()=>current});
 t.after(async()=>{await service.close();await rm(dataDir,{recursive:true,force:true});});
 return {service,db:service.db,clock:()=>new Date(current),setTime:value=>{current=new Date(value);}};
}

test('monthly collection, classification and briefs are durable; weekly freezes qualified scores and briefs',async t=>{
 const {service,db}=await setup(t);
 const run=await service.monthly.run();
 assert.equal(run.period,'2026-09');assert.equal(run.reused,false);
 assert.equal(await count(db,'research_observations'),9);assert.equal(await count(db,'agent_runs'),13);assert.equal(await count(db,'research_category_briefs'),4);
 const saved=(await service.monthly.scores()).rows;
 assert.equal(saved.length,9);
 const low=saved.find(r=>r.account_id==='smb-low-service-fit');
 assert.equal(Number(low.fit_score),72);assert.equal(low.grade,'B');assert.equal(low.candidate,false);assert.equal(low.details.needs_research,false);
 const missing=saved.find(r=>r.account_id==='smb-information-gap');
 assert.equal(Number(missing.fit_score),34);assert.equal(Number(missing.coverage),.45);assert.equal(missing.details.needs_research,true);
 const conflict=saved.find(r=>r.account_id==='smb-category-conflict');assert.equal(conflict.industry_id,'unclassified');assert.equal(conflict.candidate,false);
 const suppressed=saved.find(r=>r.suppressed);assert.ok(suppressed);assert.equal(Number(suppressed.fit_score),81);assert.equal(suppressed.candidate,true);
 const before={sources:await count(db,'research_sources'),agents:await count(db,'agent_runs')};
 const repeated=await service.monthly.run();assert.equal(repeated.run_id,run.run_id);assert.equal(repeated.version_id,run.version_id);assert.equal(repeated.reused,true);
 const batch=await service.batch();
 assert.equal(await count(db,'research_sources'),before.sources);assert.equal(await count(db,'agent_runs'),before.agents);
 const members=(await db.query('SELECT * FROM members WHERE batch_id=$1 ORDER BY account_id',[batch.batch.id])).rows;
 assert.equal(members.length,4);assert.ok(!members.some(m=>m.account_id===suppressed.account_id));
 const briefs=await service.monthly.briefs();
 for(const m of members){
  assert.equal(m.snapshot.monthly_research.score_version_id,run.version_id);
  assert.deepEqual(m.snapshot.category_research,briefs.find(b=>b.industry_id===m.snapshot.account.industry_id).content);
  assert.equal(m.snapshot.monthly_research.score.candidate,true);
 }
 const policy=researchSettings(service.config).policy;policy.version='integration-reweight';policy.weights.service_fit=40;policy.weights.change_trigger=0;
 const preview=await service.monthly.rescore({policy,preview:true});assert.notEqual(preview.version_id,run.version_id);
 assert.equal((await one(db,'SELECT score_version_id FROM research_active')).score_version_id,run.version_id);
 assert.equal((await service.monthly.scores()).version_id,run.version_id,'preview must not change the default report');
 assert.equal((await service.monthly.scores({versionId:preview.version_id})).version_id,preview.version_id);
 assert.equal(await count(db,'agent_runs'),before.agents);assert.equal(await count(db,'research_sources'),before.sources);
 const activated=await service.monthly.rescore({policy});assert.equal(activated.version_id,preview.version_id);assert.equal(activated.reused,true);
 assert.equal((await one(db,'SELECT score_version_id FROM research_active')).score_version_id,preview.version_id);
 const frozen=(await db.query('SELECT * FROM members WHERE batch_id=$1 ORDER BY account_id',[batch.batch.id])).rows;
 assert.deepEqual(frozen,members);assert.equal(await count(db,'agent_runs'),before.agents);
 assert.equal((await service.batch()).batch.id,batch.batch.id);
 const changed=structuredClone(policy);changed.rubrics.service_fit.description+=' Meaning changed';
 await assert.rejects(service.monthly.rescore({policy:changed}),{code:'REASSESSMENT_REQUIRED'});
});

test('KST month boundary starts a new run while same local month reuses collection',async t=>{
 const {service,db,setTime}=await setup(t,'2026-09-30T14:59:59Z');
 const september=await service.monthly.run();assert.equal(september.period,'2026-09');
 assert.equal((await service.monthly.run()).run_id,september.run_id);
 setTime('2026-09-30T15:00:00Z');
 const october=await service.monthly.run();assert.equal(october.period,'2026-10');assert.notEqual(october.run_id,september.run_id);
 assert.equal(await count(db,'research_sources'),2);assert.equal(await count(db,'agent_runs'),26);
 assert.equal((await one(db,'SELECT run_id FROM research_active')).run_id,october.run_id);
 await assert.rejects(service.monthly.scores({period:'2026-09',versionId:october.version_id}),{code:'SCORE_VERSION_MISMATCH'});
 // Model a September owner that resumes after October has already published.
 await db.query("UPDATE research_runs SET status='interrupted',lease_until=NULL WHERE id=$1",[september.run_id]);
 setTime('2026-09-30T14:59:59Z');
 await service.monthly.run();
 assert.equal((await one(db,'SELECT run_id FROM research_active')).run_id,october.run_id);
 assert.equal((await service.monthly.scores({period:'2026-09'})).version_id,september.version_id);
 assert.equal(await count(db,'agent_runs'),26);
});

test('monthly pause stops the next category call and publication, then resumes existing checkpoints',async t=>{
 const {service,db,clock}=await setup(t),release=(await one(db,"SELECT data FROM releases WHERE kind='product'")).data;
 const fixture=new FixtureRoleRunner();let categories=0,calls=0;
 const agents={async run(input){calls++;const result=await fixture.run(input);if(input.role==='category_brainstorm'&&[1,4].includes(++categories))await setPause(db,service.config.campaign_id,true);return result;}};
 const monthly=createMonthlyResearch({db,config:service.config,release,agents,clock});
 await assert.rejects(monthly.run(),{code:'PAUSED'});
 assert.equal(calls,10);assert.equal(await count(db,'research_category_briefs'),1);assert.equal(await count(db,'research_active'),0);
 await setPause(db,service.config.campaign_id,false);
 await assert.rejects(monthly.run(),{code:'PAUSED'});
 assert.equal(calls,13);assert.equal(await count(db,'research_category_briefs'),4);assert.equal(await count(db,'research_active'),0);
 await setPause(db,service.config.campaign_id,false);
 await monthly.run();assert.equal(calls,13);assert.equal(await count(db,'research_active'),1);
});

test('monthly collection checks pause between configured sources without calling the next source',async t=>{
 const {service,db,clock}=await setup(t),release=(await one(db,"SELECT data FROM releases WHERE kind='product'")).data;
 const config=structuredClone(service.config);config.mode='dry_run';config.enabled=true;config.discovery={sources:[{id:'first'},{id:'second'}]};
 let collections=0;
 const collector=async()=>{collections++;if(collections===1)await setPause(db,config.campaign_id,true);return {accounts:[],rejected:[],complete:true,metrics:{pages:1}};};
 const monthly=createMonthlyResearch({db,config,release,agents:new FixtureRoleRunner(),env:{CAL_DEPLOYMENT_ROLE:'mac_mini_production_worker'},clock,collector});
 await assert.rejects(monthly.run(),{code:'PAUSED'});
 assert.equal(collections,1);assert.equal(await count(db,'research_sources'),1);assert.equal(await count(db,'research_active'),0);
 await setPause(db,config.campaign_id,false);await monthly.run();
 assert.equal(collections,2);assert.equal(await count(db,'research_sources'),2);
});

test('weekly selection holds a category whose brainstorming has no completed brief',async t=>{
 const {service,db,clock}=await setup(t);const run=await service.monthly.run();
 await db.query("UPDATE research_category_briefs SET status='held',content=NULL WHERE run_id=$1 AND industry_id='education'",[run.run_id]);
 const {batch}=await createBatch(db,service.config,{now:clock()});
 const members=(await db.query('SELECT snapshot FROM members WHERE batch_id=$1',[batch.id])).rows;
 assert.equal(members.length,3);assert.ok(members.every(m=>m.snapshot.account.industry_id!=='education'));
});

test('weekly selection rejects expired research even when scores exist',async t=>{
 const {service,db,clock}=await setup(t);const run=await service.monthly.run();
 await db.query('UPDATE research_runs SET completed_at=$2 WHERE id=$1',[run.run_id,new Date(clock().getTime()-46*86400000)]);
 await assert.rejects(createBatch(db,service.config,{now:clock()}),{code:'RESEARCH_EXPIRED'});
 assert.equal(await count(db,'batches'),0);assert.equal(await count(db,'members'),0);
});

test('active monthly lease rejects overlapping work; expired lease resumes persisted checkpoints',async t=>{
 const {service,db,clock}=await setup(t);const run=await service.monthly.run();
 await db.query("UPDATE research_runs SET status='running',owner='other-worker',lease_until=$2 WHERE id=$1",[run.run_id,new Date(clock().getTime()+60000)]);
 await assert.rejects(service.monthly.run(),{code:'RESEARCH_BUSY'});
 assert.equal(await count(db,'agent_runs'),13);
 await db.query('UPDATE research_runs SET lease_until=$2 WHERE id=$1',[run.run_id,new Date(clock().getTime()-1)]);
 const recovered=await service.monthly.run();assert.equal(recovered.run_id,run.run_id);
 assert.equal(Number((await one(db,'SELECT fence FROM research_runs WHERE id=$1',[run.run_id])).fence),2);
 assert.equal(await count(db,'agent_runs'),13);assert.equal(await count(db,'research_sources'),1);
});

test('a superseded monthly worker cannot commit an agent result or activate scores',async t=>{
 const {service,db,clock}=await setup(t);
 const release=(await one(db,"SELECT data FROM releases WHERE kind='product'")).data;
 const fixture=new FixtureRoleRunner();let invoked=0;
 const agents={async run(input){invoked++;await db.query("UPDATE research_runs SET fence=fence+1,owner='replacement-worker' WHERE status='running'");return fixture.run(input);}};
 const monthly=createMonthlyResearch({db,config:service.config,release,agents,clock});
 await assert.rejects(monthly.run(),{code:'FENCE_LOST'});
 assert.equal(invoked,1);assert.equal(await count(db,'research_assessments'),0);assert.equal(await count(db,'research_active'),0);
 const run=await one(db,'SELECT status,owner FROM research_runs');assert.equal(run.status,'running');assert.equal(run.owner,'replacement-worker');
 const agent=await one(db,'SELECT status FROM agent_runs');assert.equal(agent.status,'call_unknown');
});

test('monthly role calls reserve research and account budgets and stop before invoking over budget',async t=>{
 const {service,db,clock}=await setup(t);const completed=await service.monthly.run();
 await db.query("UPDATE research_runs SET status='running',owner='budget-test',lease_until=$2 WHERE id=$1",[completed.run_id,new Date(clock().getTime()+60000)]);
 const research=await one(db,'SELECT * FROM research_runs WHERE id=$1',[completed.run_id]);
 const original=await one(db,"SELECT input,subject_account_id FROM agent_runs WHERE role='lead_assessment' ORDER BY id LIMIT 1");
 const config=structuredClone(service.config);config.mode='dry_run';
 config.budgets={...config.budgets,max_monthly_variable_spend:10,max_research_ai_spend:.1,max_research_account_ai_spend:.2,max_generation_call_reservation:.1};
 config.agents.roles.lead_assessment={...config.agents.roles.lead_assessment,reservation_usd:.1};
 const fixture=new FixtureRoleRunner();let calls=0;
 const runner={async run(input){calls++;return fixture.run(input);}};
 const args={db,runner,role:'lead_assessment',input:original.input,config,research,subjectAccountId:original.subject_account_id,clock};
 await runRecordedAgent({...args,contextKey:'budget-first'});
 const reservations=(await db.query('SELECT scope,amount_usd,status FROM budget_reservations ORDER BY scope')).rows;
 assert.equal(reservations.length,3);
 assert.ok(reservations.some(r=>r.scope==='research:'+research.id));
 assert.ok(reservations.some(r=>r.scope==='research-account:'+research.id+':'+original.subject_account_id));
 assert.ok(reservations.every(r=>Number(r.amount_usd)===.1&&r.status==='reserved'));
 const replay=await runRecordedAgent({...args,contextKey:'budget-first'});assert.equal(replay.reused,true);assert.equal(calls,1);
 await assert.rejects(runRecordedAgent({...args,contextKey:'budget-second'}),{code:'BUDGET_EXHAUSTED'});
 assert.equal(calls,1);assert.equal(await count(db,'budget_reservations'),3);
 assert.equal(Number((await one(db,'SELECT reserved_usd FROM budgets WHERE scope=$1',['research:'+research.id])).reserved_usd),.1);
});
