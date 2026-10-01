import {id,hash,iso,hours,requireValue,audit,safeError} from './util.mjs';
import {weekStart} from './time.mjs';
import {selectAccounts} from './selection.mjs';
import {researchSettings} from '../research/settings.mjs';

export async function registerRelease(db,release) {
 requireValue(release?.id&&release.approved_at&&release.features?.length&&release.scenarios?.length,'Release needs approval, features and scenarios');
 return db.transaction(async tx=>{
  for(const [key,kind,data] of [[release.id,'product',release],[release.material.id,'material',release.material]]){
   const existing=(await tx.query('SELECT content_hash FROM releases WHERE id=$1',[key])).rows[0];
   requireValue(!existing||existing.content_hash===hash(data),'An existing release is immutable: '+key,'IMMUTABLE_RELEASE');
   await tx.query('INSERT INTO releases(id,kind,product_id,data,content_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[key,kind,release.product_id,data,hash(data)]);
   requireValue((await tx.query('SELECT content_hash FROM releases WHERE id=$1',[key])).rows[0].content_hash===hash(data),'Concurrent release identity conflict','IMMUTABLE_RELEASE');
  }
  for(const industry of Object.keys(release.industry_packs)){
   await tx.query('INSERT INTO material_pointers(product_id,industry_id,material_id,channel) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[release.product_id,industry,release.material.id,release.fixture_only?'fixture':'production']);
  }
 });
}
export async function upsertAccounts(db,accounts,now=new Date()) {
 return db.transaction(async tx=>{
  for(const account of accounts){
   requireValue(account.id&&account.name&&account.industry_id,'Account identity missing');
   const old=(await tx.query('SELECT name,data FROM accounts WHERE id=$1 FOR UPDATE',[account.id])).rows[0];
   requireValue(!old||old.name===account.name,'Conflicting headquarters identity: '+account.id,'IDENTITY_CONFLICT');
   const written=await tx.query(`INSERT INTO accounts(id,name,industry_id,data,suppressed,updated_at) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,industry_id=excluded.industry_id,data=excluded.data,
    suppressed=accounts.suppressed OR excluded.suppressed,updated_at=excluded.updated_at
    WHERE accounts.name=excluded.name RETURNING id`,
    [account.id,account.name,account.industry_id,account,Boolean(account.suppressed),iso(now)]);
   requireValue(written.rows.length===1,'Concurrent headquarters identity conflict','IDENTITY_CONFLICT');
  }
  return accounts.length;
 });
}
export async function setPause(db,key,active,reason='operator',now=new Date()) {
 return db.transaction(async tx=>{
 await lockWorkClaim(tx);
 await tx.query(`INSERT INTO controls(key,value,updated_at) VALUES($1,$2,$3)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,generation=controls.generation+1,updated_at=excluded.updated_at`,
  ['pause:'+key,{active,reason},iso(now)]);
 await audit(tx,active?'paused':'resumed',{scope:key,reason},now);
 });
}
export async function lockWorkClaim(tx){
 await tx.query("INSERT INTO controls(key,value) VALUES('work_claim_gate','{}') ON CONFLICT DO NOTHING");
 await tx.query("SELECT key FROM controls WHERE key='work_claim_gate' FOR UPDATE");
}
export async function paused(tx,campaignId) {
 const rows=(await tx.query("SELECT key,value FROM controls WHERE key LIKE 'pause:%' AND value->>'active'='true'")).rows;
 return rows.some(x=>x.key==='pause:global'||x.key==='pause:'+campaignId||x.key.startsWith('pause:deployment:'));
}
export async function configCampaign(db,config) {
 await db.query(`INSERT INTO campaigns(id,config,config_hash) VALUES($1,$2,$3) ON CONFLICT(id)
  DO UPDATE SET config=excluded.config,config_hash=excluded.config_hash`,[config.campaign_id,config,hash(config)]);
}
// Work contract 3 (booklet-v1, system design v0.7 section 6.1). With agents.executor
// hermes_mcp the Hermes stages wait for MCP claims; otherwise the worker runs them
// through the fixture executor.
export const HERMES_STAGES=Object.freeze(['research','classify','orchard_analysis','booklet_write','render','review','outreach']);
const BOOKLET_NEXT={enrich:'research',research:'classify',classify:'orchard_analysis',orchard_analysis:'booklet_write',booklet_write:'render',render:'review',review:'outreach',outreach:'publish',publish:'outbox'};
export const contractFor=config=>['booklet-v1','booklet-6p'].includes(config.releases?.proposal_format)?'3':config.agents?.enabled?'2':'1';
export const stageExecutor=(config,stage,contractVersion)=>contractVersion==='3'&&HERMES_STAGES.includes(stage)&&config.agents?.executor==='hermes_mcp'?'hermes':'worker';
async function addJob(tx,{memberId,batchId,stage,input,now,expiryHours=72,contractVersion='1',executor='worker'}) {
 const key=hash({memberId,batchId,stage,input,version:contractVersion});
 const jobId='job-'+key.slice(0,24);
 await tx.query(`INSERT INTO jobs(id,unique_key,batch_id,member_id,stage,input,run_after,expires_at,contract_version,implementation_version,executor)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) ON CONFLICT(unique_key) DO NOTHING`,
 [jobId,key,batchId,memberId,stage,input,iso(now),hours(now,expiryHours),contractVersion,executor]);
 return jobId;
}
export async function createBatch(db,config,{now=new Date(),period=weekStart(now)}={}) {
 requireValue(config.mode==='fixture'||config.enabled===true,'Campaign is disabled','CAMPAIGN_DISABLED');
 await configCampaign(db,config);
 return db.transaction(async tx=>{
  await tx.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE',[config.campaign_id]);
  await tx.query("INSERT INTO controls(key,value) VALUES('batch_selection_lock','{}') ON CONFLICT DO NOTHING");
  await tx.query("SELECT key FROM controls WHERE key='batch_selection_lock' FOR UPDATE");
  const existing=(await tx.query('SELECT * FROM batches WHERE campaign_id=$1 AND period_start=$2',[config.campaign_id,iso(period)])).rows[0];
  if(existing)return {batch:existing,reused:true};
  requireValue(!await paused(tx,config.campaign_id),'Campaign is paused','PAUSED');
  const product=(await tx.query("SELECT data FROM releases WHERE id=$1 AND kind='product'",[config.releases.product_release_id])).rows[0]?.data;
  requireValue(product,'Product release is not registered','RELEASE_MISSING');
  requireValue(config.mode==='fixture'||!product.fixture_only,'Fixture product cannot be used outside fixture mode','FIXTURE_ONLY');
  const snapshot={product_id:product.id,industries:{}};
  const scored=new Map(),briefs=new Map();
  if(config.monthly_research?.enabled){
   const active=(await tx.query("SELECT a.*,r.completed_at,r.release_snapshot,r.status,v.policy,v.policy_hash FROM research_active a JOIN research_runs r ON r.id=a.run_id JOIN research_score_versions v ON v.id=a.score_version_id WHERE a.campaign_id=$1",[config.campaign_id])).rows[0];
   requireValue(active&&['completed','completed_with_holds'].includes(active.status),'A completed monthly research snapshot is required','RESEARCH_REQUIRED');
   requireValue(new Date(active.completed_at)<=new Date(now)&&new Date(now)-new Date(active.completed_at)<=researchSettings(config).max_age_days*86400000,'Monthly research snapshot expired','RESEARCH_EXPIRED');
   requireValue(active.release_snapshot.id===product.id,'Monthly research belongs to another product release','RESEARCH_PRODUCT_MISMATCH');
   snapshot.monthly_research={run_id:active.run_id,score_version_id:active.score_version_id,policy_hash:active.policy_hash,policy:active.policy};
   for(const row of (await tx.query('SELECT * FROM research_scores WHERE version_id=$1',[active.score_version_id])).rows)scored.set(row.account_id,row);
   for(const row of (await tx.query("SELECT industry_id,content FROM research_category_briefs WHERE run_id=$1 AND status='completed'",[active.run_id])).rows)briefs.set(row.industry_id,row.content);
  }
  for(const industry of config.audience.industry_ids){
   const pack=product.industry_packs[industry];
   requireValue(pack?.id===config.releases.industry_pack_release_ids[industry],'Industry pack mismatch: '+industry);
   const materialId=config.releases.material_selection.mode==='pinned'
    ?config.releases.material_selection.pinned_release_ids[industry]
    :(await tx.query('SELECT material_id FROM material_pointers WHERE product_id=$1 AND industry_id=$2 AND channel=$3',[product.product_id,industry,config.releases.material_selection.channel])).rows[0]?.material_id;
   requireValue(materialId,'No released compatible material: '+industry,'RELEASE_MISSING');
   const material=(await tx.query("SELECT data FROM releases WHERE id=$1 AND kind='material' AND product_id=$2",[materialId,product.product_id])).rows[0]?.data;
   requireValue(material,'Material/product mismatch');
   snapshot.industries[industry]={industry_pack_id:pack.id,material_id:materialId};
  }
  const batchId=id('batch-');
  await tx.query('INSERT INTO batches(id,campaign_id,period_start,config,release_snapshot,created_at) VALUES($1,$2,$3,$4,$5,$6)',[batchId,config.campaign_id,iso(period),config,snapshot,iso(now)]);
  const rows=(await tx.query('SELECT * FROM accounts ORDER BY id')).rows;
  const eligible=[];
  const excluded=[];
  for(const row of rows){
   const score=scored.get(row.id);
   const a=config.monthly_research?.enabled&&score?{...row.data,industry_id:score.industry_id,fit_score:Number(score.fit_score)}:row.data;
   let reason=null;
   if(config.monthly_research?.enabled&&!score)reason='no_monthly_assessment';
   else if(config.monthly_research?.enabled&&!score.candidate)reason=score.details.needs_research?'monthly_evidence_insufficient':'monthly_fit_below_policy';
   else if(config.monthly_research?.enabled&&!briefs.has(score.industry_id))reason='monthly_category_brief_missing';
   else if(config.monthly_research?.enabled&&config.mode!=='fixture'&&!score.details.production_ready)reason='industry_product_not_ready';
   else if(!config.audience.industry_ids.includes(a.industry_id))reason='unsupported_industry';
   else if(row.suppressed||row.reply_paused)reason='suppressed_or_replied';
   else if(!a.identity_verified)reason='identity_unverified';
   else if(!a.eligibility?.allowed||!a.eligibility.evidence_ref||!Number.isFinite(Date.parse(a.eligibility.valid_until))||new Date(a.eligibility.valid_until)<=new Date(now)||a.eligibility.policy_version!==config.delivery.channel_policy_version)reason='not_contactable';
   else if(!a.email)reason='no_contact';
   else {
    const prior=(await tx.query(`SELECT id FROM outbound_messages WHERE account_id=$1 AND
     (campaign_id=$2 OR status IN ('pending','deferred','dispatching','send_unknown','awaiting_user_check') OR accepted_at>$3) LIMIT 1`,
     [a.id,config.campaign_id,hours(now,-24*config.delivery.new_campaign_cooldown_days)])).rows[0];
    const preparing=(await tx.query("SELECT id FROM members WHERE account_id=$1 AND status IN ('queued','running','ready','awaiting_user_check') LIMIT 1",[a.id])).rows[0];
    if(prior||preparing)reason='already_contacted_or_reserved';
   }
   if(reason){excluded.push({account_id:a.id,reason});continue;}
   eligible.push(a);
  }
  const selected=selectAccounts(eligible,config.audience);
  for(const a of selected){
   const memberId=id('member-');
   const memberSnapshot={account:a,product_id:product.id,material_id:snapshot.industries[a.industry_id].material_id,
    ...(snapshot.monthly_research?{monthly_research:{...snapshot.monthly_research,score:scored.get(a.id).details},category_research:briefs.get(a.industry_id)??null}:{})};
   const exp=(await tx.query("SELECT * FROM experiments WHERE product_id=$1 AND industry_id=$2 AND status='active'",[product.product_id,a.industry_id])).rows[0];
   if(config.releases.proposal_format!=='booklet-6p'&&exp&&new Date(now)<new Date(exp.policy.enrollment_ends_at)){
    const variant=parseInt(hash(exp.id+':'+a.id).slice(0,8),16)%2?'candidate':'control';
    await tx.query('INSERT INTO experiment_assignments(experiment_id,account_id,variant,assigned_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[exp.id,a.id,variant,iso(now)]);
    const allocation=(await tx.query('SELECT variant FROM experiment_assignments WHERE experiment_id=$1 AND account_id=$2',[exp.id,a.id])).rows[0].variant;
    memberSnapshot.material_id=allocation==='candidate'?exp.candidate_id:exp.control_id;
    memberSnapshot.experiment_id=exp.id;memberSnapshot.variant=allocation;
   }
   await tx.query('INSERT INTO members(id,batch_id,account_id,snapshot) VALUES($1,$2,$3,$4)',[memberId,batchId,a.id,memberSnapshot]);
   await addJob(tx,{memberId,batchId,stage:'enrich',input:memberSnapshot,now,expiryHours:config.runtime.company_job_expiry_hours,contractVersion:contractFor(config)});
  }
  if(!selected.length)await tx.query("UPDATE batches SET status='completed_empty' WHERE id=$1",[batchId]);
  await audit(tx,'batch_created',{batch_id:batchId,selected:selected.length,by_industry:Object.fromEntries(config.audience.industry_ids.map(industry=>[industry,selected.filter(a=>a.industry_id===industry).length])),excluded},now);
  return {batch:(await tx.query('SELECT * FROM batches WHERE id=$1',[batchId])).rows[0],reused:false};
 });
}
export async function claimJob(db,owner,now=new Date(),{campaignId,mode}={}) {
 return db.transaction(async tx=>{
  await lockWorkClaim(tx);
  const jobs=(await tx.query(`SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id
    WHERE j.executor='worker' AND j.status IN ('queued','retry_wait') AND j.run_after<=$1 AND j.expires_at>$1
    AND ($2::text IS NULL OR b.campaign_id=$2) AND ($3::text IS NULL OR b.config->>'mode'=$3)
    ORDER BY j.run_after,j.id FOR UPDATE OF j SKIP LOCKED LIMIT 10`,[iso(now),campaignId??null,mode??null])).rows;
  for(const job of jobs){
   if(await paused(tx,job.config.campaign_id))continue;
   const updated=(await tx.query(`UPDATE jobs SET status='running',owner=$2,fence=fence+1,attempts=attempts+1,lease_until=$3 WHERE id=$1 RETURNING *`,
    [job.id,owner,hours(now,job.config.runtime.job_lease_seconds/3600)])).rows[0];
   return {...updated,config:job.config};
  }
  return null;
 });
}
export async function renewJob(db,job,now=new Date()) {
 const r=await db.query("UPDATE jobs SET lease_until=$4 WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id",
 [job.id,job.owner,job.fence,hours(now,job.config.runtime.job_lease_seconds/3600),iso(now)]);
 requireValue(r.rows.length===1,'Job lease was lost','FENCE_LOST');
}
const NEXT={enrich:'plan',plan:'render',render:'publish',publish:'outbox'};
const AGENT_NEXT={enrich:'research',research:'strategy',strategy:'plan',plan:'outreach',outreach:'render',render:'publish',publish:'outbox'};
export async function completeJob(db,job,output,now=new Date()) {
 return db.transaction(async tx=>{
  const changed=await tx.query(`UPDATE jobs SET status='succeeded',output=$4,completed_at=$5,lease_until=NULL
   WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id`,
   [job.id,job.owner,job.fence,output,iso(now)]);
  requireValue(changed.rows.length===1,'Job completion lost its fence','FENCE_LOST');
  // Contract 3 stages may choose their next stage (a review sends the booklet back).
  const chosen=job.contract_version==='3'&&output&&Object.hasOwn(output,'next_stage');
  const next=chosen?output.next_stage:(job.contract_version==='3'?BOOKLET_NEXT:job.contract_version==='2'?AGENT_NEXT:NEXT)[job.stage];
  requireValue(!chosen||next===null||Object.hasOwn(BOOKLET_NEXT,next),'Unknown next stage: '+next);
  let jobId=null;
  if(next){
   await tx.query('UPDATE members SET stage=$2,status=$3 WHERE id=$1',[job.member_id,next,'queued']);
   jobId=await addJob(tx,{memberId:job.member_id,batchId:job.batch_id,stage:next,input:{previous:job.id,output_hash:hash(output)},now,expiryHours:job.config.runtime.company_job_expiry_hours,contractVersion:job.contract_version,executor:stageExecutor(job.config,next,job.contract_version)});
  }
  await audit(tx,'stage_completed',{batch_id:job.batch_id,job_id:job.id,stage:job.stage},now);
  return {next:next??null,job_id:jobId};
 });
}
// Sends a company to user review without retrying (system design v0.7, section 6.4).
export async function holdJob(db,job,{code,message},now=new Date()) {
 return db.transaction(async tx=>{
  const reason=code+': '+message;
  const held=await tx.query("UPDATE jobs SET status='held',error=$4,lease_until=NULL WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id",[job.id,job.owner,job.fence,reason,iso(now)]);
  requireValue(held.rows.length===1,'Job hold lost its fence','FENCE_LOST');
  await tx.query("UPDATE members SET status='held',reason=$2 WHERE id=$1",[job.member_id,reason]);
  await audit(tx,'stage_held',{batch_id:job.batch_id,job_id:job.id,stage:job.stage,code},now);
 });
}
export async function failJob(db,job,error,now=new Date()) {
 const retry=Boolean(error.retryable)&&job.attempts<job.config.runtime.transient_max_attempts;
 const status=retry?'retry_wait':'held';
 const delay=job.config.runtime.retry_backoff_seconds[Math.min(job.attempts-1,1)]??300;
 await db.transaction(async tx=>{
 const result=await tx.query("UPDATE jobs SET status=$4,error=$5,run_after=$6,lease_until=NULL WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$7 RETURNING id",
 [job.id,job.owner,job.fence,status,safeError(error),hours(now,delay/3600),iso(now)]);
 if(result.rows.length&&!retry)await tx.query("UPDATE members SET status='held',reason=$2 WHERE id=$1",[job.member_id,safeError(error)]);
 });
 return status;
}
export {addJob as enqueueJob};
export async function reconcileJobs(db,now=new Date()) {
 return db.transaction(async tx=>{
  const recovered=await tx.query("UPDATE jobs SET status='retry_wait',owner=NULL,lease_until=NULL,run_after=$1,error='Recovered expired lease' WHERE status='running' AND lease_until<=$1 RETURNING id",[iso(now)]);
  const expired=await tx.query("UPDATE jobs SET status='held',error='Generation job expired' WHERE status IN ('queued','retry_wait') AND expires_at<=$1 RETURNING member_id",[iso(now)]);
  for(const row of expired.rows)await tx.query("UPDATE members SET status='held',reason='Generation job expired' WHERE id=$1",[row.member_id]);
  return {recovered:recovered.rows.length,expired:expired.rows.length};
 });
}
export async function refreshBatchStatus(db,batchId) {
 const members=(await db.query('SELECT status FROM members WHERE batch_id=$1',[batchId])).rows;
 const terminal=new Set(['sent','prepared','held','cancelled','failed']);
 if(members.length&&members.every(x=>terminal.has(x.status))){
  const status=members.some(x=>['held','failed'].includes(x.status))?'completed_with_holds':'completed';
  await db.query('UPDATE batches SET status=$2 WHERE id=$1',[batchId,status]);
 }
}
export async function snapshot(db) {
 const [batches,members,events,experiments,counts]=await Promise.all([
  db.query('SELECT * FROM batches ORDER BY created_at DESC LIMIT 30'),
  db.query('SELECT m.*,a.name,p.token FROM members m JOIN accounts a ON a.id=m.account_id LEFT JOIN packs p ON p.member_id=m.id ORDER BY m.id LIMIT 150'),
  db.query('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 30'),
  db.query('SELECT * FROM experiments ORDER BY created_at DESC LIMIT 30'),
  db.query("SELECT status,count(*)::integer count FROM outbound_messages GROUP BY status")
 ]);
 return {overview:{accounts:Number((await db.query('SELECT count(*)::integer n FROM accounts')).rows[0].n),batches:batches.rows.length,messages:Object.fromEntries(counts.rows.map(x=>[x.status,x.count]))},batches:batches.rows,members:members.rows,events:events.rows,experiments:experiments.rows};
}
