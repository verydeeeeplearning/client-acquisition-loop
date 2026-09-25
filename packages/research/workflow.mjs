import {id,iso,hash,hours,requireValue,safeError,audit} from '../core/util.mjs';
import {configCampaign,upsertAccounts,lockWorkClaim,paused} from '../core/store.mjs';
import {runRecordedAgent} from '../core/agent-journal.mjs';
import {normalizeAccounts,collectSourceSnapshot,collectWebsite} from '../discovery/index.mjs';
import {loadEligibilityRegistry,applyEligibility} from '../core/eligibility.mjs';
import {scoreLead,validateScoringPolicy,classifyFromSource} from './scoring.mjs';
import {researchSettings,researchMonth} from './settings.mjs';
import painSeeds from '../../config/pain-hypotheses.default.json' with {type:'json'};
import {cardsForIndustry} from '../industries/messaging.mjs';

const terminal=status=>['completed','completed_with_holds'].includes(status);
const productInput=release=>({id:release.id,title:release.title,approved_at:release.approved_at,fixture_only:release.fixture_only,
 features:release.features,scenarios:release.scenarios.map(({demo_data,...scenario})=>scenario),industry_packs:release.industry_packs});
const accountInput=a=>Object.fromEntries(['id','name','industry_id','website','facts','website_text','business_description','source_category_code','source_category_name','store_count','employee_count','country','region','business_status'].filter(k=>a[k]!==undefined).map(k=>[k,a[k]]));
const observedAccount=a=>({...a,facts:[...new Map([...(a.facts??[]),...(a.research_facts??[])].map(f=>[f.id,f])).values()].slice(0,48)});

export function createMonthlyResearch({db,config,release,agents,env={},clock=()=>new Date(),collector=collectSourceSnapshot,websiteCollector=collectWebsite}){
 const now=()=>new Date(clock());
 const allowed=()=>requireValue(config.mode==='fixture'||env.CAL_DEPLOYMENT_ROLE==='mac_mini_production_worker','Monthly research requires the Mac worker role','WORKER_ROLE_REQUIRED');
 async function checkPause(tx=db){requireValue(!await paused(tx,config.campaign_id),'Monthly research paused','PAUSED');}
 async function fenced(run,fn,{claimGate=false}={}){
  return db.transaction(async tx=>{
   if(claimGate){await lockWorkClaim(tx);await checkPause(tx);}
   const valid=(await tx.query("SELECT id FROM research_runs WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$4 FOR UPDATE",[run.id,run.owner,run.fence,iso(now())])).rows[0];
   requireValue(valid,'Monthly research lease was lost','FENCE_LOST');return fn(tx);
  });
 }
 async function activateScore(tx,run,versionId){
  // Serialize publication even when this campaign has no active pointer yet.
  await tx.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE',[config.campaign_id]);
  const latest=(await tx.query('SELECT r.period FROM research_active a JOIN research_runs r ON r.id=a.run_id WHERE a.campaign_id=$1',[config.campaign_id])).rows[0];
  await tx.query("UPDATE research_runs SET summary=coalesce(summary,'{}'::jsonb)||$2::jsonb WHERE id=$1",[run.id,{active_score_version_id:versionId}]);
  if(!latest||latest.period<=run.period)await tx.query(`INSERT INTO research_active(campaign_id,run_id,score_version_id,updated_at) VALUES($1,$2,$3,$4)
   ON CONFLICT(campaign_id) DO UPDATE SET run_id=excluded.run_id,score_version_id=excluded.score_version_id,updated_at=excluded.updated_at`,[config.campaign_id,run.id,versionId,iso(now())]);
 }
 const resolveRunner=cfg=>typeof agents==='function'?agents(cfg):agents;
 async function collect(run,settings){
  const sources=run.config.mode==='fixture'?[{id:'fixture',type:'fixture'}]:run.config.discovery?.sources??[];
  requireValue(sources.length,'Configure at least one monthly data source','SOURCES_REQUIRED');
  for(const source of sources){
   if((await db.query('SELECT source_id FROM research_sources WHERE run_id=$1 AND source_id=$2',[run.id,source.id])).rows.length)continue;
   await checkPause();
   let snapshot,status;
   try{
    snapshot=source.type==='fixture'?{accounts:(await db.query('SELECT data FROM accounts ORDER BY id')).rows.map(r=>r.data),rejected:[],complete:true,metrics:{pages:0}}:await collector(source,{clock:now,env});
    status=snapshot.complete?'completed':'partial';
   }catch(error){snapshot={accounts:[],rejected:[],complete:false,error:safeError(error)};status='failed';}
   await fenced(run,tx=>tx.query('INSERT INTO research_sources(run_id,source_id,status,snapshot,collected_at) VALUES($1,$2,$3,$4,$5)',[run.id,source.id,status,snapshot,iso(now())]));
  }
  const saved=(await db.query('SELECT snapshot FROM research_sources WHERE run_id=$1 ORDER BY source_id',[run.id])).rows;
  const normalized=normalizeAccounts(saved.flatMap(r=>r.snapshot.accounts));
  const registry=await loadEligibilityRegistry(run.config.delivery.eligibility_registry_path);
  for(const incoming of normalized.accounts.slice(0,settings.max_accounts)){
   if((await db.query('SELECT account_id FROM research_observations WHERE run_id=$1 AND account_id=$2',[run.id,incoming.id])).rows.length)continue;
   await checkPause();
   const prior=(await db.query('SELECT data FROM accounts WHERE id=$1',[incoming.id])).rows[0]?.data;
   const same=prior&&prior.name===incoming.name&&prior.email===incoming.email&&prior.website===incoming.website;
   let account=applyEligibility({...incoming,eligibility:same?prior.eligibility:incoming.eligibility},registry,run.config.delivery.channel_policy_version,now());
   if(incoming.source_id)account.research_facts=Object.entries(incoming.observations??{}).map(([field,value])=>({id:'observation-'+hash([incoming.source_id,incoming.id,field,value,incoming.as_of_date]).slice(0,24),field,value,text:field+': '+String(value).slice(0,240),source_ref:'configured-source:'+incoming.source_id,as_of_date:incoming.as_of_date??null,observed_at:incoming.collected_at}));
   if(run.config.mode!=='fixture'&&account.website){
    try{account=await websiteCollector(account,{clock:now});}
    catch(error){account={...account,identity_verified:false,collection_error:safeError(error)};}
   }
   await fenced(run,async tx=>{
    await upsertAccounts({...tx,transaction:fn=>fn(tx)},[account],now());
    await tx.query('INSERT INTO research_observations(run_id,account_id,snapshot,collected_at) VALUES($1,$2,$3,$4)',[run.id,account.id,account,iso(now())]);
   });
  }
  await fenced(run,tx=>tx.query('UPDATE research_runs SET summary=$2 WHERE id=$1',[run.id,{source_accounts:normalized.accounts.length,selected_for_research:Math.min(settings.max_accounts,normalized.accounts.length),truncated:normalized.accounts.length>settings.max_accounts,rejected:normalized.rejected}]));
 }
 async function assess(run,settings,command){
  const observations=(await db.query('SELECT * FROM research_observations WHERE run_id=$1 ORDER BY account_id',[run.id])).rows;
  for(const observation of observations){
   if((await db.query('SELECT account_id FROM research_assessments WHERE run_id=$1 AND account_id=$2',[run.id,observation.account_id])).rows.length)continue;
   await checkPause();
   const account=observedAccount(observation.snapshot);
   try{
    const input={account:accountInput(account),release:productInput(run.release_snapshot),taxonomy:run.taxonomy,scoring_rubric:settings.policy.rubrics,source_classification:classifyFromSource(account,run.taxonomy)};
    const result=await runRecordedAgent({db,runner:resolveRunner(run.config),role:'lead_assessment',input,config:run.config,command,research:run,subjectAccountId:account.id,contextKey:hash([run.id,account.id,'assessment']),clock:now});
    // Validate references and numerical evidence before storing any usable assessment.
    scoreLead({account,assessment:result.output,release:run.release_snapshot,policy:settings.policy,taxonomy:run.taxonomy,now:now()});
    await fenced(run,tx=>tx.query("INSERT INTO research_assessments(run_id,account_id,status,assessment,agent_run_id,assessed_at) VALUES($1,$2,'completed',$3,$4,$5)",[run.id,account.id,result.output,result.run_id,iso(now())]));
   }catch(error){
    if(['FENCE_LOST','PAUSED'].includes(error.code))throw error;
    await fenced(run,tx=>tx.query("INSERT INTO research_assessments(run_id,account_id,status,error,assessed_at) VALUES($1,$2,'held',$3,$4)",[run.id,account.id,safeError(error),iso(now())]));
   }
  }
 }
 async function brainstorm(run,settings,command){
  const rows=(await db.query("SELECT a.account_id,a.assessment,o.snapshot FROM research_assessments a JOIN research_observations o USING(run_id,account_id) WHERE a.run_id=$1 AND a.status='completed' ORDER BY a.account_id",[run.id])).rows;
  const categories=[...new Set(rows.map(r=>r.assessment.classification.industry_id))].filter(c=>c!=='unclassified');
  for(const category of categories){
   if((await db.query('SELECT industry_id FROM research_category_briefs WHERE run_id=$1 AND industry_id=$2',[run.id,category])).rows.length)continue;
   await checkPause();
   const taxonomyEntry=run.taxonomy.categories.find(c=>c.id===category),pack=run.release_snapshot.industry_packs[category];
   const input={industry:{industry_id:category,label:taxonomyEntry.label,scenario_ids:pack?.scenario_ids??[]},release:productInput(run.release_snapshot),taxonomy:run.taxonomy,
    category_research:{seed_hypotheses:(run.config.monthly_research?.pain_hypotheses??painSeeds).categories[category]??[]},
    ...(run.config.releases.proposal_format==='category-v1'?{message_cards:cardsForIndustry(category)}:{}),
    observations:rows.filter(r=>r.assessment.classification.industry_id===category).slice(0,settings.category_sample_size).map(r=>({account_id:r.account_id,industry_id:category,facts:observedAccount(r.snapshot).facts,signals:r.assessment.signals}))};
   try{
    const result=await runRecordedAgent({db,runner:resolveRunner(run.config),role:'category_brainstorm',input,config:run.config,command,research:run,contextKey:hash([run.id,category,'brief']),clock:now});
    await fenced(run,tx=>tx.query("INSERT INTO research_category_briefs(run_id,industry_id,status,content,agent_run_id) VALUES($1,$2,'completed',$3,$4)",[run.id,category,result.output,result.run_id]));
   }catch(error){if(['FENCE_LOST','PAUSED'].includes(error.code))throw error;await fenced(run,tx=>tx.query("INSERT INTO research_category_briefs(run_id,industry_id,status,error) VALUES($1,$2,'held',$3)",[run.id,category,safeError(error)]));}
  }
 }
 async function scoreVersion(run,policy,{activate=true}={}){
  validateScoringPolicy(policy);const policyHash=hash(policy),versionId='scores-'+hash([run.id,policyHash]).slice(0,28);
  return db.transaction(async tx=>{
   const state=(await tx.query('SELECT * FROM research_runs WHERE id=$1 FOR UPDATE',[run.id])).rows[0];
   requireValue(state,'Research snapshot not found');
   if(state.status==='running')requireValue(state.owner===run.owner&&Number(state.fence)===Number(run.fence)&&new Date(state.lease_until)>now(),'Research scoring lost its fence','FENCE_LOST');
   else requireValue(terminal(state.status),'Research snapshot is incomplete');
   const current=(await tx.query('SELECT id FROM research_score_versions WHERE run_id=$1 AND policy_hash=$2',[run.id,policyHash])).rows[0];
   if(!current){
    await tx.query('INSERT INTO research_score_versions(id,run_id,policy_hash,policy,created_at) VALUES($1,$2,$3,$4,$5)',[versionId,run.id,policyHash,policy,iso(now())]);
    const rows=(await tx.query("SELECT a.*,o.snapshot FROM research_assessments a JOIN research_observations o USING(run_id,account_id) WHERE a.run_id=$1 AND a.status='completed' ORDER BY account_id",[run.id])).rows;
    for(const row of rows){const details=scoreLead({account:observedAccount(row.snapshot),assessment:row.assessment,release:run.release_snapshot,policy,taxonomy:run.taxonomy,now:now()});
     await tx.query('INSERT INTO research_scores(version_id,account_id,industry_id,fit_score,coverage,grade,candidate,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[versionId,row.account_id,details.classification.industry_id,details.fit_score,details.coverage,details.grade,details.candidate,details]);}
   }
   if(activate)await activateScore(tx,run,versionId);
   return {run_id:run.id,version_id:versionId,policy_hash:policyHash,reused:Boolean(current)};
  });
 }
 async function run({command}={}){
  allowed();requireValue(config.mode==='fixture'||config.enabled===true,'Campaign is disabled','CAMPAIGN_DISABLED');const settings=researchSettings(config);requireValue(settings.enabled,'Monthly research is disabled');
  await configCampaign(db,config);
  const period=researchMonth(now()),owner=id('research-');
  const claimed=await db.transaction(async tx=>{
   await lockWorkClaim(tx);requireValue(!await paused(tx,config.campaign_id),'Monthly research is paused','PAUSED');
   const existing=(await tx.query('SELECT * FROM research_runs WHERE campaign_id=$1 AND period=$2 FOR UPDATE',[config.campaign_id,period])).rows[0];
   if(existing&&terminal(existing.status))return {reused:true,row:existing};
   requireValue(!existing||!existing.lease_until||new Date(existing.lease_until)<=now(),'Another monthly run is active','RESEARCH_BUSY');
   if(existing)return {row:(await tx.query("UPDATE research_runs SET owner=$2,fence=fence+1,status='running',lease_until=$3,error=NULL WHERE id=$1 RETURNING *",[existing.id,owner,hours(now(),settings.lease_seconds/3600)])).rows[0]};
   const frozenConfig={...config,monthly_research:{...config.monthly_research,scoring_policy:settings.policy,taxonomy:settings.taxonomy,pain_hypotheses:config.monthly_research?.pain_hypotheses??painSeeds}};
   return {row:(await tx.query("INSERT INTO research_runs(id,campaign_id,period,config,release_snapshot,taxonomy,owner,lease_until,started_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",[id('research-'),config.campaign_id,period,frozenConfig,release,settings.taxonomy,owner,hours(now(),settings.lease_seconds/3600),iso(now())])).rows[0]};
  });
  const study=claimed.row;
  if(claimed.reused){
   const active=(await db.query('SELECT score_version_id FROM research_active WHERE campaign_id=$1 AND run_id=$2',[config.campaign_id,study.id])).rows[0];
   const published=active?.score_version_id??study.summary?.active_score_version_id;
   return {run_id:study.id,period,reused:true,status:study.status,...(published?{version_id:published}:await scoreVersion(study,researchSettings(study.config).policy))};
  }
  const frozen=researchSettings(study.config);
  let lost;
  const heartbeat=setInterval(()=>db.query("UPDATE research_runs SET lease_until=$4 WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id",[study.id,study.owner,study.fence,hours(now(),frozen.lease_seconds/3600),iso(now())]).then(r=>{if(!r.rows.length)lost=new Error('Monthly research lease lost');}).catch(e=>{lost=e;}),Math.max(1000,Math.floor(frozen.lease_seconds*1000/3)));heartbeat.unref();
  try{
   await collect(study,frozen);await assess(study,frozen,command);await brainstorm(study,frozen,command);if(lost)throw lost;
   const scores=await scoreVersion(study,frozen.policy,{activate:false});
   await fenced(study,async tx=>{
    const errors=Number((await tx.query("SELECT (SELECT count(*) FROM research_sources WHERE run_id=$1 AND status<>'completed')+(SELECT count(*) FROM research_assessments WHERE run_id=$1 AND status='held')+(SELECT count(*) FROM research_category_briefs WHERE run_id=$1 AND status='held') n",[study.id])).rows[0].n);
    await tx.query('UPDATE research_runs SET status=$2,completed_at=$3,lease_until=NULL WHERE id=$1',[study.id,errors?'completed_with_holds':'completed',iso(now())]);
    await activateScore(tx,study,scores.version_id);
    await audit(tx,'monthly_research_completed',{research_run_id:study.id,period,score_version_id:scores.version_id,holds:errors},now());
   },{claimGate:true});
   return {run_id:study.id,period,reused:false,...scores};
  }catch(error){await db.query("UPDATE research_runs SET status='interrupted',lease_until=NULL,error=$4 WHERE id=$1 AND owner=$2 AND fence=$3",[study.id,study.owner,study.fence,safeError(error)]);throw error;}
  finally{clearInterval(heartbeat);}
 }
 async function resolve(period){const study=(await db.query('SELECT * FROM research_runs WHERE campaign_id=$1 AND ($2::text IS NULL OR period=$2) ORDER BY period DESC LIMIT 1',[config.campaign_id,period??null])).rows[0];requireValue(study,'No monthly research snapshot','RESEARCH_REQUIRED');return study;}
 async function scores({period,industry,minScore=0,limit=1000,versionId}={}){
  requireValue(Number.isFinite(minScore)&&minScore>=0&&minScore<=100&&Number.isInteger(limit)&&limit>0&&limit<=5000,'Invalid score query');
  const study=await resolve(period);
  const active=(await db.query('SELECT score_version_id FROM research_active WHERE campaign_id=$1 AND run_id=$2',[config.campaign_id,study.id])).rows[0];
  const version=versionId??active?.score_version_id??study.summary?.active_score_version_id;
  if(version)requireValue((await db.query('SELECT id FROM research_score_versions WHERE id=$1 AND run_id=$2',[version,study.id])).rows.length,'Score version belongs to another research month','SCORE_VERSION_MISMATCH');
  const rows=(await db.query(`SELECT s.*,o.snapshot->>'name' name,coalesce(a.suppressed,false) suppressed,coalesce(a.reply_paused,false) reply_paused,
    a.data->'eligibility' eligibility FROM research_scores s JOIN research_observations o ON o.run_id=$1 AND o.account_id=s.account_id LEFT JOIN accounts a ON a.id=s.account_id
    WHERE s.version_id=$2 AND ($3::text IS NULL OR s.industry_id=$3) AND s.fit_score>=$4 ORDER BY s.fit_score DESC,s.account_id LIMIT $5`,[study.id,version??null,industry??null,minScore,limit])).rows;
  return {run:study,version_id:version,rows};
 }
 async function briefs({period}={}){const study=await resolve(period);return (await db.query('SELECT * FROM research_category_briefs WHERE run_id=$1 ORDER BY industry_id',[study.id])).rows;}
 async function rescore({period,policy,preview=false}={}){
  allowed();const study=await resolve(period);requireValue(terminal(study.status),'Finish collection and assessment before rescoring');
  const selected=policy??researchSettings(config).policy;
  requireValue(hash(selected.rubrics??{})===hash(researchSettings(study.config).policy.rubrics??{}),'Changed rubric meanings require new assessments; rescore changes weights, thresholds and numeric bands only','REASSESSMENT_REQUIRED');
  return scoreVersion(study,selected,{activate:!preview});
 }
 return {run,scores,briefs,rescore,resolve};
}
