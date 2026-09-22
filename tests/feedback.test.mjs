import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase,migrate } from '../packages/db/index.mjs';
import { loadFixture,normalizeAccounts } from '../packages/discovery/index.mjs';
import { registerRelease,upsertAccounts,createBatch } from '../packages/core/store.mjs';
import { fisherGreater,proposeImprovement,evaluateExperiments } from '../packages/core/feedback.mjs';
import { hash } from '../packages/core/util.mjs';

const started=new Date('2026-09-22T03:00:00.000Z');
const day=n=>new Date(started.getTime()+n*86400000);
const row=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
async function seed(t) {
  // Real PostgreSQL syntax, migrations, constraints and transactions in PGlite.
  // This does not claim independent production PostgreSQL session/lock verification.
  const db=await openDatabase({mode:'fixture'});t.after(()=>db.close());await migrate(db);
  const {config,release,accounts:records}=await loadFixture({now:started});
  config.improvement.experiment_policy_version='fixed-horizon-test-v1';
  config.improvement.experiment_policy={min_per_variant:20,enrollment_days:2,outcome_window_days:2,alpha:.05,min_absolute_lift:.1};
  const accounts=normalizeAccounts(records).accounts;
  await registerRelease(db,release);await upsertAccounts(db,accounts,started);
  await db.query('INSERT INTO inbound_events(id,provider,provider_event_id,type,account_id,data,occurred_at,received_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)', ['feedback-seed','fixture','feedback-seed','email.replied','hq-alpine',{synthetic:true},started]);
  const context={db,config,release,accounts};
  context.propose=(validateCandidate=async()=>({passed:true,checks:['fixture QA']}))=>proposeImprovement(db,{release,industryId:'fitness',config,validateCandidate,now:started});
  return context;
}
async function populate(ctx,experimentId,{n=20,candidatePositive=15,controlPositive=1,unsafe=false}={}) {
  const {db,accounts}=ctx;const template=accounts.find(account=>account.id==='hq-alpine');
  const generated=[];
  for(const variant of ['control','candidate'])for(let i=0;i<n;i++)generated.push({...template,id:`test-${variant}-${i}`,name:`가상 ${variant} ${i}`,brands:[],email:`${variant}-${i}@example.com`});
  await upsertAccounts(db,generated,day(1));
  await db.transaction(async tx=>{
    for(const account of generated) {
      const [,variant,index]=account.id.split('-');const i=Number(index);
      await tx.query('INSERT INTO experiment_assignments(experiment_id,account_id,variant,assigned_at) VALUES($1,$2,$3,$4)',[experimentId,account.id,variant,day(1)]);
      if(i<(variant==='candidate'?candidatePositive:controlPositive))await tx.query('INSERT INTO outcomes(id,event_id,account_id,status,actor,occurred_at) VALUES($1,$1,$2,$3,$4,$5)',[`positive-${account.id}`,account.id,'interested','fixture',day(2)]);
    }
    if(unsafe)await tx.query('INSERT INTO inbound_events(id,provider,provider_event_id,type,account_id,data,occurred_at,received_at) VALUES($1,$2,$1,$3,$4,$5,$6,$6)',['unsafe-candidate','fixture','email.unsubscribed','test-candidate-0',{},day(2)]);
  });
  return generated;
}
const pointer=ctx=>row(ctx.db,'SELECT * FROM material_pointers WHERE product_id=$1 AND industry_id=$2 AND channel=$3',[ctx.release.product_id,'fitness','fixture']);

test('one-sided Fisher exact probabilities match small exact tables and known counts',()=>{
  assert.equal(fisherGreater(0,0,0,0),1);
  assert.ok(Math.abs(fisherGreater(3,0,0,3)-1/20)<1e-12);
  assert.ok(Math.abs(fisherGreater(1,0,0,1)-.5)<1e-12);
  assert.ok(Math.abs(fisherGreater(8,2,1,9)-.002738747320790663)<1e-12);
  assert.ok(Math.abs(fisherGreater(0,3,3,0)-1)<1e-12);
  assert.ok(fisherGreater(15,5,1,19)<.00001);
  assert.throws(()=>fisherGreater(-1,2,3,4),/nonnegative integers/);
  assert.throws(()=>fisherGreater(1.5,2,3,4),/nonnegative integers/);
});

test('failed candidate QA retains pointer and creates neither experiment nor candidate release',async t=>{
  const ctx=await seed(t);const before=await pointer(ctx);
  let candidateSeen;
  const result=await ctx.propose(async candidate=>{candidateSeen=candidate;return {passed:false,errors:['fixture overflow']};});
  assert.equal(result.decision,'keep');assert.equal(result.reason,'candidate_qa_failed');assert.deepEqual(result.errors,['fixture overflow']);
  assert.notEqual(candidateSeen.material.id,ctx.release.material.id);
  assert.equal((await pointer(ctx)).material_id,before.material_id);
  assert.equal(Number((await row(ctx.db,'SELECT count(*) n FROM experiments')).n),0);
  assert.equal(Number((await row(ctx.db,"SELECT count(*) n FROM releases WHERE kind='material'")).n),1);
});

test('an industry has at most one active experiment, enforced by logic and database constraint',async t=>{
  const ctx=await seed(t);
  const results=await Promise.all([ctx.propose(),ctx.propose()]);
  assert.equal(results.filter(result=>result.decision==='experiment').length,1);
  assert.equal(results.filter(result=>result.reason==='experiment_already_active').length,1);
  const active=await row(ctx.db,"SELECT * FROM experiments WHERE status='active'");
  assert.equal(Number((await row(ctx.db,"SELECT count(*) n FROM experiments WHERE status='active'")).n),1);
  await assert.rejects(ctx.db.query("INSERT INTO experiments(id,product_id,industry_id,control_id,candidate_id,policy,evidence,created_at) VALUES('illegal-second',$1,$2,$3,$4,$5,$6,$7)",[active.product_id,active.industry_id,active.control_id,active.candidate_id,active.policy,{},started]),/one_active_experiment|duplicate key/);
});

test('strong early signal waits for the fixed horizon without changing experiment or pointer',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id);
  const result=(await evaluateExperiments(ctx.db,day(3)))[0];
  assert.equal(result.decision,'keep');assert.equal(result.reason,'observation_incomplete');
  assert.equal((await row(ctx.db,'SELECT status FROM experiments WHERE id=$1',[experiment.experiment_id])).status,'active');
  assert.equal((await pointer(ctx)).material_id,ctx.release.material.id);
});

test('a matured experiment with too few assigned headquarters keeps the existing release',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id,{n:19,candidatePositive:19,controlPositive:0});
  const result=(await evaluateExperiments(ctx.db,day(5)))[0];
  assert.equal(result.reason,'insufficient_sample');assert.equal(result.decision,'keep');assert.equal(result.counts.candidate.n,19);
  assert.equal((await pointer(ctx)).material_id,ctx.release.material.id);
  assert.equal((await row(ctx.db,'SELECT status FROM experiments WHERE id=$1',[experiment.experiment_id])).status,'kept');
});

test('supported 15/20 versus 1/20 promotes the pointer while old batch snapshots remain frozen',async t=>{
  const ctx=await seed(t);const before=await pointer(ctx);
  const oldBatch=(await createBatch(ctx.db,ctx.config,{now:started,period:started})).batch;
  const oldMembers=(await ctx.db.query('SELECT id,snapshot FROM members WHERE batch_id=$1 ORDER BY id',[oldBatch.id])).rows;
  const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id);
  // Repeated positive events and positives outside the declared outcome window
  // must not inflate the headquarters-level numerator.
  await ctx.db.query('INSERT INTO outcomes(id,event_id,account_id,status,actor,occurred_at) VALUES($1,$1,$2,$3,$4,$5)',['repeat-positive','test-candidate-0','won','fixture',day(2)]);
  await ctx.db.query('INSERT INTO outcomes(id,event_id,account_id,status,actor,occurred_at) VALUES($1,$1,$2,$3,$4,$5)',['late-positive','test-control-1','won','fixture',day(4)]);
  const result=(await evaluateExperiments(ctx.db,day(5)))[0];
  assert.equal(result.decision,'promote');assert.equal(result.reason,'predeclared_fixed_horizon_passed');
  assert.deepEqual(result.counts,{control:{n:20,positive:1,unsafe:0},candidate:{n:20,positive:15,unsafe:0}});
  const after=await pointer(ctx);assert.equal(after.material_id,experiment.candidate_id);assert.equal(Number(after.generation),Number(before.generation)+1);
  assert.deepEqual((await row(ctx.db,'SELECT release_snapshot FROM batches WHERE id=$1',[oldBatch.id])).release_snapshot,oldBatch.release_snapshot);
  assert.deepEqual((await ctx.db.query('SELECT id,snapshot FROM members WHERE batch_id=$1 ORDER BY id',[oldBatch.id])).rows,oldMembers);
  const next=(await createBatch(ctx.db,ctx.config,{now:day(5),period:day(7)})).batch;
  assert.equal(next.release_snapshot.industries.fitness.material_id,experiment.candidate_id);
  const nextMembers=(await ctx.db.query('SELECT snapshot FROM members WHERE batch_id=$1',[next.id])).rows;assert.ok(nextMembers.length>0);assert.ok(nextMembers.every(member=>member.snapshot.material_id===experiment.candidate_id));
  assert.deepEqual(await evaluateExperiments(ctx.db,day(6)),[]);
  assert.equal(Number((await row(ctx.db,"SELECT count(*) n FROM audit_events WHERE type='experiment_evaluated'")).n),1);
});

test('candidate safety violation stops a statistically strong variant without changing pointer',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id,{unsafe:true});
  const result=(await evaluateExperiments(ctx.db,day(5)))[0];
  assert.equal(result.decision,'stop');assert.equal(result.reason,'safety_guardrail');assert.equal(result.counts.candidate.unsafe,1);
  assert.equal((await pointer(ctx)).material_id,ctx.release.material.id);
  assert.equal((await row(ctx.db,'SELECT status FROM experiments WHERE id=$1',[experiment.experiment_id])).status,'stopped');
});

test('safety violation is not hidden by an insufficient sample',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id,{n:1,candidatePositive:1,controlPositive:0,unsafe:true});
  const result=(await evaluateExperiments(ctx.db,day(5)))[0];
  assert.equal(result.decision,'stop');assert.equal(result.reason,'safety_guardrail');
  assert.equal((await pointer(ctx)).material_id,ctx.release.material.id);
});

test('candidate safety violation stops enrollment before the fixed observation horizon',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id,{n:1,candidatePositive:1,controlPositive:0,unsafe:true});
  const result=(await evaluateExperiments(ctx.db,day(2.5)))[0];
  assert.equal(result.decision,'stop');assert.equal(result.reason,'safety_guardrail');
  assert.equal((await row(ctx.db,'SELECT status FROM experiments WHERE id=$1',[experiment.experiment_id])).status,'stopped');
  assert.equal((await pointer(ctx)).material_id,ctx.release.material.id);
});

test('promotion compare-and-set keeps a pointer independently changed since enrollment',async t=>{
  const ctx=await seed(t);const experiment=await ctx.propose();await populate(ctx,experiment.experiment_id);
  const alternate={...ctx.release.material,id:'independently-approved-material'};
  await ctx.db.query("INSERT INTO releases(id,kind,product_id,data,content_hash) VALUES($1,'material',$2,$3,$4)",[alternate.id,ctx.release.product_id,alternate,hash(alternate)]);
  await ctx.db.query('UPDATE material_pointers SET material_id=$1,generation=generation+1 WHERE product_id=$2 AND industry_id=$3',[alternate.id,ctx.release.product_id,'fitness']);
  const before=await pointer(ctx);const result=(await evaluateExperiments(ctx.db,day(5)))[0];
  assert.equal(result.decision,'keep');assert.equal(result.reason,'pointer_changed');
  assert.deepEqual(await pointer(ctx),before);
  assert.equal((await row(ctx.db,'SELECT status FROM experiments WHERE id=$1',[experiment.experiment_id])).status,'kept');
});
