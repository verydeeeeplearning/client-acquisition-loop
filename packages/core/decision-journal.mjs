import {hash,iso,requireValue,safeError} from './util.mjs';
import {reserveBudget,settleBudget} from './budget.mjs';
import {kstParts} from './time.mjs';

export async function recordedDecision({db,job,client,state,questions,kind='scenario',clock=()=>new Date()}){
 const cfg=job.config,decisionId='decision-'+hash([job.id,kind,cfg.models.decision_policy_version]).slice(0,32),inputHash=hash({state,questions});
 const assertLease=async tx=>requireValue((await tx.query("SELECT id FROM jobs WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$4 FOR UPDATE",[job.id,job.owner,job.fence,iso(clock())])).rows.length===1,'Decision lost its job fence','FENCE_LOST');
 const cached=await db.transaction(async tx=>{
  await assertLease(tx);
  const previous=(await tx.query('SELECT * FROM decisions WHERE id=$1 FOR UPDATE',[decisionId])).rows[0];
  if(previous){
   requireValue(previous.input_hash===inputHash,'Decision checkpoint input changed','DECISION_INPUT_CHANGED');
   requireValue(previous.response.answers,'Previous decision call needs reconciliation','DECISION_CALL_UNRESOLVED');return previous.response;
  }
  await reserveBudget({...tx,transaction:fn=>fn(tx)},decisionId,[
   {id:'account:'+job.batch_id+':'+job.member_id,limit:cfg.budgets.max_account_ai_spend},
   {id:'batch:'+job.batch_id,limit:cfg.budgets.max_batch_ai_spend},
   {id:'month:'+kstParts(clock()).date.slice(0,7),limit:cfg.budgets.max_monthly_variable_spend}
  ],cfg.budgets.max_decision_call_reservation);
  await tx.query('INSERT INTO decisions(id,member_id,kind,model,policy_version,input_hash,response,shadow,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[decisionId,job.member_id,kind,client.model,cfg.models.decision_policy_version,inputHash,{state:'call_intent'},cfg.models.jev_rollout!=='enabled',iso(clock())]);
  return null;
 });
 if(cached)return cached;
 try{
  const result=await client.decide({state,questions});
  requireValue(result?.answers&&result?.usage,'Malformed typed decision response');
  await db.transaction(async tx=>{await assertLease(tx);await tx.query('UPDATE decisions SET response=$2 WHERE id=$1',[decisionId,result]);});
  const p=cfg.models.decision_pricing;
  const priced=p?.evidence_ref&&Number.isFinite(p.input_usd_per_million)&&p.input_usd_per_million>=0&&Number.isFinite(p.output_usd_per_million)&&p.output_usd_per_million>=0;
  await settleBudget(db,decisionId,priced?(result.usage.input_tokens*p.input_usd_per_million+result.usage.output_tokens*p.output_usd_per_million)/1000000:undefined);
  return result;
 }catch(error){await db.query("UPDATE decisions SET response=$2 WHERE id=$1 AND response->>'state'='call_intent'",[decisionId,{state:'call_unknown',error:safeError(error)}]);throw error;}
}
