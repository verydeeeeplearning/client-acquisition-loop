import {hash,id,iso,requireValue,safeError,audit} from './util.mjs';
import {reserveBudget,settleBudget} from './budget.mjs';
import {kstParts} from './time.mjs';
import {PROMPT_VERSIONS,validateAgentOutput} from '../agents/index.mjs';
import {lockWorkClaim,paused} from './store.mjs';

async function assertLease(tx,job,command,now,research){
 for(const [table,lease] of [[job?'jobs':'commands',job??command],['research_runs',research]]){
  if(!lease)continue;
  const row=(await tx.query(`SELECT id FROM ${table} WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$4 FOR UPDATE`,[lease.id,lease.owner,lease.fence,iso(now)])).rows[0];
  requireValue(row,'Agent execution lost its job lease','FENCE_LOST');
 }
}

// A result is durably checkpointed before the next role. Interrupted calls keep
// their budget reservation and never silently become successful zero-cost calls.
export async function runRecordedAgent({db,runner,role,input,config,job,command,research,subjectAccountId,contextKey,iteration=0,clock=()=>new Date()}){
 requireValue(runner&&PROMPT_VERSIONS[role],'Configured role runner is required: '+role);
 const promptVersion=PROMPT_VERSIONS[role];
 const runKey=hash({context:job?.id??contextKey,role,iteration,promptVersion});
 const inputHash=hash(input),started=new Date(clock());
 const start=await db.transaction(async tx=>{
  if(research){
   await lockWorkClaim(tx);
   requireValue(!await paused(tx,config.campaign_id),'Monthly agent execution is paused','PAUSED');
  }
  await assertLease(tx,job,command,started,research);
  await tx.query("INSERT INTO controls(key,value) VALUES($1,'{}') ON CONFLICT DO NOTHING",['agent:'+runKey]);
  await tx.query('SELECT key FROM controls WHERE key=$1 FOR UPDATE',['agent:'+runKey]);
  const existing=(await tx.query('SELECT * FROM agent_runs WHERE run_key=$1 FOR UPDATE',[runKey])).rows[0];
  if(existing){
   requireValue(existing.input_hash===inputHash,'Agent checkpoint input changed','AGENT_INPUT_CHANGED');
   if(existing.status==='completed')return {reused:true,row:existing};
   throw Object.assign(new Error(existing.error??('Previous '+role+' call is '+existing.status+'; inspect its trace before replay')),{code:existing.status==='failed'?'INVALID_AGENT_OUTPUT':'AGENT_CALL_UNRESOLVED'});
  }
  const runId=id('agent-');
  let reservation=null;
  if(config.mode!=='fixture'){
   const amount=config.agents?.roles?.[role]?.reservation_usd??config.budgets.max_generation_call_reservation;
   reservation=runId;
   const scopes=[{id:'month:'+kstParts(started).date.slice(0,7),limit:config.budgets.max_monthly_variable_spend}];
   if(job){scopes.push({id:'account:'+job.batch_id+':'+job.member_id,limit:config.budgets.max_account_ai_spend},{id:'batch:'+job.batch_id,limit:config.budgets.max_batch_ai_spend});}
   else if(research){
    scopes.push({id:'research:'+research.id,limit:config.budgets.max_research_ai_spend});
    if(subjectAccountId)scopes.push({id:'research-account:'+research.id+':'+subjectAccountId,limit:config.budgets.max_research_account_ai_spend??config.budgets.max_account_ai_spend});
   }else scopes.push({id:'improvement:'+config.campaign_id+':'+kstParts(started).date,limit:config.budgets.max_improvement_ai_spend??config.budgets.max_batch_ai_spend});
   await reserveBudget({...tx,transaction:fn=>fn(tx)},reservation,scopes,amount);
  }
  const row=(await tx.query(`INSERT INTO agent_runs(id,run_key,campaign_id,batch_id,member_id,job_id,role,iteration,prompt_version,input_hash,input,owner,fence,status,simulated,budget_reservation_id,started_at,research_run_id,subject_account_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'running',$14,$15,$16,$17,$18) RETURNING *`,
   [runId,runKey,config.campaign_id,job?.batch_id??null,job?.member_id??null,job?.id??null,role,iteration,promptVersion,inputHash,input,job?.owner??command?.owner??research?.owner??runId,job?.fence??command?.fence??research?.fence??1,config.mode==='fixture',reservation,iso(started),research?.id??null,subjectAccountId??null])).rows[0];
  return {row,reused:false};
 });
 if(start.reused){validateAgentOutput(role,start.row.output,input);return {output:start.row.output,run_id:start.row.id,reused:true,usage:start.row.usage};}
 try{
  const result=await runner.run({role,input});
  validateAgentOutput(role,result.output,input);
  await db.transaction(async tx=>{
   await assertLease(tx,job,command,new Date(clock()),research);
   await tx.query("UPDATE agent_runs SET status='completed',output=$2,usage=$3,model=$4,profile=$5,session_id=$6,completed_at=$7 WHERE id=$1 AND status='running'",[start.row.id,result.output,result.usage??null,result.model??null,result.profile??null,result.session_id??null,iso(clock())]);
   await audit(tx,'agent_completed',{account_id:input.account?.id,batch_id:job?.batch_id,agent_run_id:start.row.id,role,prompt_version:promptVersion,simulated:config.mode==='fixture'},new Date(clock()));
  });
  if(start.row.budget_reservation_id)await settleBudget(db,start.row.budget_reservation_id,undefined);
  return {...result,run_id:start.row.id,reused:false};
 }catch(error){
  const status=error.code==='INVALID_AGENT_OUTPUT'?'failed':'call_unknown';
  await db.query("UPDATE agent_runs SET status=$2,error=$3,usage=$4,completed_at=$5 WHERE id=$1 AND status='running'",[start.row.id,status,safeError(error),error.usage??null,iso(clock())]);
  throw error;
 }
}
