import {id,hash,iso,hours,requireValue,audit} from './util.mjs';
import {validateMaterialPatch} from '../artifacts/index.mjs';
export function fisherGreater(a,b,c,d) {
 for(const n of [a,b,c,d])requireValue(Number.isInteger(n)&&n>=0,'Contingency counts must be nonnegative integers');
 const logFact=[0];for(let i=1;i<=a+b+c+d;i++)logFact[i]=logFact[i-1]+Math.log(i);
 const choose=(n,k)=>k<0||k>n?-Infinity:logFact[n]-logFact[k]-logFact[n-k];
 const n1=a+b,n2=c+d,total=a+c;let p=0;
 for(let x=a;x<=Math.min(n1,total);x++)p+=Math.exp(choose(n1,x)+choose(n2,total-x)-choose(n1+n2,total));
 return Math.min(1,p);
}
export async function proposeImprovement(db,{release,industryId,config,validateCandidate,proposal,now=new Date()}) {
 requireValue(config.releases.proposal_format!=='booklet-6p','Six-page material changes require the approval inbox','FORMAT_REQUIRES_APPROVAL_INBOX');
 const active=(await db.query("SELECT * FROM experiments WHERE industry_id=$1 AND status='active'",[industryId])).rows[0];
 if(active)return {decision:'keep',reason:'experiment_already_active',experiment_id:active.id};
 if(proposal?.decision==='keep')return {decision:'keep',reason:proposal.reason,agent_recommendation:proposal};
 const policy=config.improvement.experiment_policy;
 if(!config.improvement.experiment_policy_version||!policy)return {decision:'keep',reason:'experiment_policy_missing'};
 for(const key of ['min_per_variant','enrollment_days','outcome_window_days'])requireValue(Number.isInteger(policy[key])&&policy[key]>0,'Invalid experiment policy: '+key);
 requireValue(policy.alpha>0&&policy.alpha<=.05,'Experiment alpha must be in (0,0.05]');
 const events=(await db.query('SELECT id,type,data FROM inbound_events WHERE account_id IN (SELECT id FROM accounts WHERE industry_id=$1) ORDER BY id',[industryId])).rows;
 if(!events.length)return {decision:'keep',reason:'no_feedback'};
 const pointer=(await db.query('SELECT * FROM material_pointers WHERE product_id=$1 AND industry_id=$2 AND channel=$3',[release.product_id,industryId,config.releases.material_selection.channel])).rows[0];
 const base=(await db.query('SELECT data FROM releases WHERE id=$1',[pointer.material_id])).rows[0].data;
 const variant=proposal?(base.variants??release.material.variants??[]).find(v=>v.id===proposal.variant_id):null;
 if(proposal){requireValue(variant&&config.improvement.allowed_change_types.includes(variant.change_type),'Agent selected an unapproved material change');validateMaterialPatch(variant.patch,release.scenarios.map(s=>s.id));}
 const patch=variant?.patch??{accent:base.accent==='#254d79'?'#175b48':'#254d79'};
 const amended={...base,...patch};
 if(hash(amended)===hash(base))return {decision:'keep',reason:'candidate_has_no_effect'};
 const candidate={...amended,id:'material-'+hash([base.id,variant?.id??'accent',events.map(e=>e.id),config.improvement.experiment_policy_version]).slice(0,24)};
 if((await db.query('SELECT id FROM experiments WHERE candidate_id=$1 LIMIT 1',[candidate.id])).rows.length)return {decision:'keep',reason:'candidate_already_evaluated'};
 const qa=await validateCandidate({...release,material:candidate});
 if(!qa?.passed)return {decision:'keep',reason:'candidate_qa_failed',errors:qa?.errors??[]};
 return db.transaction(async tx=>{
  await tx.query('SELECT * FROM material_pointers WHERE product_id=$1 AND industry_id=$2 AND channel=$3 FOR UPDATE',[release.product_id,industryId,config.releases.material_selection.channel]);
  const concurrent=(await tx.query("SELECT id FROM experiments WHERE industry_id=$1 AND status='active'",[industryId])).rows[0];
  if(concurrent)return {decision:'keep',reason:'experiment_already_active',experiment_id:concurrent.id};
  await tx.query("INSERT INTO releases(id,kind,product_id,data,content_hash) VALUES($1,'material',$2,$3,$4) ON CONFLICT DO NOTHING",[candidate.id,release.product_id,candidate,hash(candidate)]);
  const expId=id('experiment-');
  const frozen={...policy,policy_version:config.improvement.experiment_policy_version,channel:config.releases.material_selection.channel,enrollment_ends_at:hours(now,policy.enrollment_days*24),evaluate_after:hours(now,(policy.enrollment_days+policy.outcome_window_days)*24)};
  await tx.query('INSERT INTO experiments(id,product_id,industry_id,control_id,candidate_id,policy,evidence,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[expId,release.product_id,industryId,base.id,candidate.id,frozen,{change:variant?.change_type??'approved_accent_variant',variant_id:variant?.id,agent_recommendation:proposal,event_ids:events.map(x=>x.id),qa},iso(now)]);
  await audit(tx,'improvement_candidate',{experiment_id:expId,candidate_id:candidate.id},now);
  return {decision:'experiment',experiment_id:expId,candidate_id:candidate.id};
 });
}
export async function evaluateExperiments(db,now=new Date()) {
 const results=[];
 for(const exp of (await db.query("SELECT * FROM experiments WHERE status='active' ORDER BY id")).rows){
  const policy=exp.policy;
  const rows=(await db.query(`SELECT a.*,
   EXISTS(SELECT 1 FROM outcomes o WHERE o.account_id=a.account_id AND o.occurred_at>=a.assigned_at AND o.occurred_at<=a.assigned_at+($2::integer*interval '1 day')
    AND o.status IN ('interested','consultation_booked','consultation_completed','pilot_agreed','won')) positive,
   EXISTS(SELECT 1 FROM inbound_events e WHERE e.account_id=a.account_id AND e.received_at>=a.assigned_at AND e.type IN ('email.complained','email.unsubscribed')) unsafe
   FROM experiment_assignments a WHERE a.experiment_id=$1`,[exp.id,policy.outcome_window_days])).rows;
  const counts={control:{n:0,positive:0,unsafe:0},candidate:{n:0,positive:0,unsafe:0}};
  for(const row of rows){const group=counts[row.variant];group.n++;group.positive+=Number(row.positive);group.unsafe+=Number(row.unsafe);}
  const a=counts.candidate,c=counts.control;
  let decision='keep',reason='insufficient_sample',pValue=null;
  if(a.unsafe>0){decision='stop';reason='safety_guardrail';}
  else if(new Date(now)<new Date(policy.evaluate_after)){results.push({id:exp.id,decision:'keep',reason:'observation_incomplete'});continue;}
  else if(a.n>=policy.min_per_variant&&c.n>=policy.min_per_variant){
   pValue=fisherGreater(a.positive,a.n-a.positive,c.positive,c.n-c.positive);
   const lift=a.positive/a.n-c.positive/c.n;
   if(lift>=(policy.min_absolute_lift??0.05)&&pValue<=policy.alpha){decision='promote';reason='predeclared_fixed_horizon_passed';}
   else reason='no_supported_improvement';
  }
  await db.transaction(async tx=>{
   const row=(await tx.query('SELECT status FROM experiments WHERE id=$1 FOR UPDATE',[exp.id])).rows[0];
   if(row.status!=='active')return;
   if(decision==='promote'){
    const result=await tx.query('UPDATE material_pointers SET material_id=$4,generation=generation+1 WHERE product_id=$1 AND industry_id=$2 AND channel=$3 AND material_id=$5 RETURNING product_id',[exp.product_id,exp.industry_id,policy.channel,exp.candidate_id,exp.control_id]);
    if(!result.rows.length){decision='keep';reason='pointer_changed';}
   }
   await tx.query('UPDATE experiments SET status=$2,evidence=evidence||$3::jsonb WHERE id=$1',[exp.id,decision==='promote'?'promoted':decision==='stop'?'stopped':'kept',{decision,reason,counts,p_value:pValue,evaluated_at:iso(now)}]);
   await audit(tx,'experiment_evaluated',{experiment_id:exp.id,decision,reason,counts,p_value:pValue},now);
  });
  results.push({id:exp.id,decision,reason,counts,p_value:pValue});
 }
 return results;
}
