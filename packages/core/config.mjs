import fs from 'node:fs/promises';
import { requireValue } from './util.mjs';
import {researchSettings} from '../research/settings.mjs';
import {cardsForIndustry} from '../industries/messaging.mjs';
import {HERMES_STAGES} from './store.mjs';
import {CARD_ID} from '../booklet/domain/card-draft.mjs';
export async function readConfig(file) {const config=JSON.parse(await fs.readFile(file,'utf8'));validateConfig(config);return config;}
export function validateConfig(c) {
 requireValue(c && typeof c==='object','Campaign config must be an object');
 requireValue(typeof c.campaign_id==='string'&&c.campaign_id.length>0,'campaign_id is required');
 requireValue(['fixture','dry_run','live'].includes(c.mode),'mode must be fixture, dry_run or live');
 requireValue(c.timezone==='Asia/Seoul','Only the specified Asia/Seoul operating calendar is supported');
 requireValue(c.schedule_owner==='hermes','Hermes must own the business schedule');
 const proposalFormat=c.releases?.proposal_format??'legacy-v1';
 requireValue(['legacy-v1','category-v1','booklet-v1','booklet-6p'].includes(proposalFormat),'Unsupported proposal format');
 requireValue(c.releases?.summary_total_pages===(proposalFormat==='legacy-v1'?3:6),'Summary page count does not match proposal format');
 if(c.booklet?.product_brochure_version!==undefined)requireValue(proposalFormat==='booklet-6p'&&typeof c.booklet.product_brochure_version==='string'&&/^\d+\.\d+$/.test(c.booklet.product_brochure_version),'A pinned product brochure version requires booklet-6p');
 if(c.booklet?.product_brochure_version!==undefined)requireValue(/^[a-f0-9]{64}$/.test(c.booklet.product_brochure_sha256??''),'booklet.product_brochure_sha256 must pin the approved PDF');
 if(proposalFormat==='booklet-v1'||proposalFormat==='booklet-6p'){
  // Work contract 3: outside fixture mode the Hermes stages run only through MCP claims.
  requireValue(['fixture','hermes_mcp'].includes(c.agents?.executor??'fixture'),'agents.executor must be fixture or hermes_mcp');
  requireValue(c.mode==='fixture'||c.agents?.executor==='hermes_mcp','Booklet preparation outside fixture mode requires agents.executor=hermes_mcp');
  requireValue(['per_commit','per_customer'].includes(c.orchard?.repository_analysis??'per_commit'),'orchard.repository_analysis must be per_commit or per_customer');
  const reservation=c.budgets?.hermes_stage_reservation;
  requireValue((reservation===undefined&&c.mode==='fixture')||(Number.isFinite(reservation)&&reservation>=0&&(c.mode==='fixture'||reservation>0)),'budgets.hermes_stage_reservation is required outside fixture mode');
  for(const field of ['max_booklet_reviews','max_booklet_versions','hermes_claim_lease_seconds'])if(c.runtime?.[field]!==undefined)requireValue(Number.isInteger(c.runtime[field])&&c.runtime[field]>0&&c.runtime[field]<=(field==='hermes_claim_lease_seconds'?86400:5),'Invalid runtime.'+field);
 }
 if(proposalFormat==='booklet-6p'&&c.mode!=='fixture'){
  requireValue(Boolean(c.booklet?.sender?.company?.trim()&&c.booklet?.sender?.contact?.trim()),'booklet.sender company and contact are required for booklet-6p');
  for(const industry of c.audience?.industry_ids??[]){
   const cards=c.booklet?.approved_cards?.[industry];
   requireValue(Array.isArray(cards)&&cards.length>0&&cards.every(id=>typeof id==='string'&&CARD_ID.test(id))&&new Set(cards).size===cards.length,'booklet.approved_cards.'+industry+' is required');
  }
 }
 requireValue(c.releases.catalogue_min_pages<=c.releases.catalogue_target_pages&&c.releases.catalogue_target_pages<=c.releases.catalogue_max_pages,'Catalogue page bounds are inconsistent');
 for(const [label,value] of Object.entries({weekly:c.audience?.max_new_accounts_per_week,daily:c.delivery?.max_messages_per_day,touches:c.delivery?.max_touches_per_account_per_campaign,lease:c.runtime?.job_lease_seconds,attempts:c.runtime?.transient_max_attempts})){
   requireValue(Number.isInteger(value)&&value>0,label+' must be a positive integer');
 }
 requireValue(c.runtime.heartbeat_seconds<c.runtime.job_lease_seconds,'Heartbeat must be shorter than lease');
 for(const field of ['worker_concurrency','browser_concurrency','heartbeat_seconds'])requireValue(Number.isInteger(c.runtime[field])&&c.runtime[field]>0&&c.runtime[field]<=100,'Invalid runtime.'+field);
 requireValue(c.delivery.stop_on_any_correlated_reply===true,'Correlated replies must pause follow-ups');
 if(c.delivery.initial_user_check_sends!==undefined)requireValue(Number.isInteger(c.delivery.initial_user_check_sends)&&c.delivery.initial_user_check_sends>=0&&c.delivery.initial_user_check_sends<=1000,'delivery.initial_user_check_sends must be an integer 0..1000');
 requireValue(c.models.allow_jev_to_authorize_sending===false,'JEV cannot authorize delivery');
 if(c.agents?.enabled){
  requireValue(c.agents.workflow_version==='smb-acquisition-v1','Unsupported agent workflow version');
  requireValue(c.agents.roles&&Object.keys(c.agents.roles).every(role=>['research','strategy','proposal','review','outreach','feedback','lead_assessment','category_brainstorm'].includes(role)),'Unknown workflow role');
  requireValue(Number.isInteger(c.runtime.max_content_repairs)&&c.runtime.max_content_repairs>=0&&c.runtime.max_content_repairs<=3,'max_content_repairs must be 0..3');
 }
 if(c.publication.target)requireValue(['local','cloud'].includes(c.publication.target),'publication.target must be local or cloud');
 if(c.releases.proposal_harness_enabled===true&&c.mode!=='fixture'){
  requireValue(Number.isInteger(c.budgets?.max_harness_ai_calls)&&c.budgets.max_harness_ai_calls>0&&c.budgets.max_harness_ai_calls<=180,'budgets.max_harness_ai_calls must be 1..180');
  requireValue(Number.isFinite(c.budgets?.max_harness_customer_reservation)&&c.budgets.max_harness_customer_reservation>0,'budgets.max_harness_customer_reservation is required');
 }
 if(c.monthly_research?.enabled){researchSettings(c);requireValue(c.agents?.enabled,'Monthly research requires role agents');}
 return c;
}
export function readiness(c,env=process.env,{release,now=new Date()}={}) {
 const issues=[];
 const need=(condition,message)=>{if(!condition)issues.push(message);};
 try{validateConfig(c);}catch(e){issues.push(e.message);}
 if(c.mode==='fixture')return {ready:issues.length===0,mode:'fixture',issues,external_delivery:false};
 if(c.monthly_research?.enabled){
  need(Number.isFinite(c.budgets.max_research_ai_spend)&&c.budgets.max_research_ai_spend>0,'budgets.max_research_ai_spend');
  need(Array.isArray(c.discovery?.sources)&&c.discovery.sources.length>0,'Configure monthly discovery.sources');
 }
 need(c.enabled===true,'Campaign is disabled');
 need(Boolean(env.DATABASE_URL),'DATABASE_URL');
 for(const field of ['max_batch_ai_spend','max_account_ai_spend','max_monthly_variable_spend'])need(Number.isFinite(c.budgets?.[field])&&c.budgets[field]>0,'budgets.'+field);
 need(c.audience.industry_ids.length>0,'audience.industry_ids');
 need(Boolean(c.releases.product_release_id),'product_release_id');
 for(const industry of c.audience.industry_ids)need(Boolean(c.releases.industry_pack_release_ids[industry]),'industry pack: '+industry);
 need(Boolean(c.quality.policy_version),'quality.policy_version');
 need(Boolean(c.operations.retention_policy_version),'retention_policy_version');
 need(Boolean(c.models.primary_generation_provider==='hermes'),'Set primary_generation_provider=hermes');
 need(Boolean(env.HERMES_PROFILE),'HERMES_PROFILE');
 need(typeof c.models.primary_generation_model==='string'&&c.models.primary_generation_model.length>0,'Pin primary_generation_model');
 need(Number.isFinite(c.budgets.max_generation_call_reservation)&&c.budgets.max_generation_call_reservation>0&&c.budgets.max_generation_call_reservation<=c.budgets.max_account_ai_spend,'budgets.max_generation_call_reservation within account budget');
 need(Boolean(c.budgets.cost_bound_evidence_ref),'budgets.cost_bound_evidence_ref (provider spending policy or documented model cost bound)');
 const cloud=c.publication.target!=='local';
 if(cloud)for(const key of ['CAL_S3_BUCKET','CAL_S3_REGION','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'])need(Boolean(env[key]),key);
 need(Boolean(env.CAL_LINK_SECRET)&&env.CAL_LINK_SECRET.length>=32,'CAL_LINK_SECRET (at least 32 characters)');
 if(c.releases.proposal_harness_enabled===true){
  need(Boolean(env.OPENAI_API_KEY&&env.OPENAI_MODEL),'Orchard OpenAI API key and pinned model');
  need(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(release?.source_repository?.url??'')&&/^[a-f0-9]{40}$/i.test(release?.source_repository?.commit??''),'Approved product release must pin source_repository URL and commit');
  need(c.budgets.max_harness_customer_reservation<=c.budgets.max_account_ai_spend,'Orchard reservation must fit account budget');
  need(c.agents?.enabled===true,'Orchard proposal review requires Hermes agents');
 }
 if(c.releases.proposal_format==='booklet-v1'||c.releases.proposal_format==='booklet-6p'){
  need(Boolean(env.OPENAI_API_KEY&&env.OPENAI_MODEL),'Orchard OpenAI API key and pinned model');
  need(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(release?.source_repository?.url??'')&&/^[a-f0-9]{40}$/i.test(release?.source_repository?.commit??''),'Approved product release must pin source_repository URL and commit');
  need(Boolean(c.booklet?.sender?.company&&c.booklet?.sender?.contact),'booklet.sender company and contact');
  // The operator states how many first sends wait for the user check (10 for a first campaign, 0 for none).
  need(Number.isInteger(c.delivery.initial_user_check_sends),'delivery.initial_user_check_sends');
  need(Number.isFinite(c.budgets.max_harness_customer_reservation)&&c.budgets.max_harness_customer_reservation>0,'budgets.max_harness_customer_reservation');
  // One pass claims every Hermes stage once; repairs need more room than this minimum.
  need(c.budgets.hermes_stage_reservation*HERMES_STAGES.length+(c.budgets.max_harness_customer_reservation??0)<=c.budgets.max_account_ai_spend,'Hermes stage and Orchard reservations must fit the account budget');
 }
 if(c.releases.proposal_format==='category-v1')for(const industryId of c.audience.industry_ids){
  try{cardsForIndustry(industryId);}catch{need(false,`Category message cards are missing: ${industryId}`);}
  const pack=release?.industry_packs?.[industryId];
  const supported=(release?.scenarios??[]).some(s=>pack?.scenario_ids?.includes(s.id)&&['revenue_repeat','customer_care','operations_economics'].includes(s.pain_area)&&(s.feature_ids??[]).some(id=>pack.feature_ids?.includes(id)&&(release.features??[]).some(f=>f.id===id&&['released','configurable'].includes(f.status))));
  need(supported,`Approved category proposal needs a mapped available scenario: ${industryId}`);
 }
 if(cloud)need(Boolean(env.CAL_PUBLIC_BASE_URL?.startsWith('https://')),'HTTPS CAL_PUBLIC_BASE_URL');
 if(c.agents?.enabled){
  const minimum=['research','strategy','proposal','review','outreach','review'].reduce((sum,role)=>sum+(c.agents.roles[role]?.reservation_usd??c.budgets.max_generation_call_reservation),0)+(c.models.jev_rollout==='disabled'?0:c.budgets.max_decision_call_reservation);
  const harness=c.releases.proposal_harness_enabled===true?c.budgets.max_harness_customer_reservation+(c.agents.roles.review?.reservation_usd??c.budgets.max_generation_call_reservation):0;
  need(Number.isFinite(minimum+harness)&&minimum+harness<=c.budgets.max_account_ai_spend,'Agent and Orchard path reservations must fit account budget');
 }
 if(release)need(!release.fixture_only&&Boolean(release.approved_at),'An approved non-fixture product release is required');
 if(c.models.jev_rollout!=='disabled'){
  need(Boolean(env.JEV_API_KEY),'JEV_API_KEY');
  need(Boolean(c.models.decision_policy_version),'models.decision_policy_version');
  need(/^jev-\d+\.\d+\.\d+$/.test(c.models.jev_model),'Pin models.jev_model');
  need(Number.isFinite(c.budgets.max_decision_call_reservation)&&c.budgets.max_decision_call_reservation>0&&c.budgets.max_decision_call_reservation+c.budgets.max_generation_call_reservation<=c.budgets.max_account_ai_spend,'Decision and generation reservations must fit account budget');
 }
 if(c.models.jev_rollout==='enabled'){
  need(Boolean(c.models.decision_policy_version),'models.decision_policy_version');
  need(Number.isFinite(c.models.decision_thresholds?.scenario)&&c.models.decision_thresholds.scenario>0&&c.models.decision_thresholds.scenario<=1,'models.decision_thresholds.scenario');
 }
 if(c.mode==='live') {
   need(cloud,'Live delivery requires publication.target=cloud');
   need(env.CAL_ENVIRONMENT==='production','CAL_ENVIRONMENT=production');
   need(Boolean(env.CAL_ADMIN_TOKEN)&&env.CAL_ADMIN_TOKEN.length>=32,'CAL_ADMIN_TOKEN (at least 32 characters)');
   need(c.delivery.provider==='resend','A supported live delivery provider is required (resend)');
   for(const key of ['RESEND_API_KEY','RESEND_WEBHOOK_SECRET','CAL_FROM_EMAIL','CAL_REPLY_DOMAIN','CAL_S3_BUCKET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'])need(Boolean(env[key]),key);
   for(const field of ['sender_identity_id','channel_policy_version','holiday_calendar_version'])need(Boolean(c.delivery[field]),'delivery.'+field);
   need(Array.isArray(c.delivery.holidays),'delivery.holidays must explicitly declare the approved calendar');
   need(Number.isFinite(Date.parse(c.delivery.calendar_verified_until))&&new Date(c.delivery.calendar_verified_until)>new Date(now),'delivery.calendar_verified_until must be valid and in the future');
   need(Boolean(env.CAL_PUBLIC_BASE_URL?.startsWith('https://')),'HTTPS CAL_PUBLIC_BASE_URL');
   need(c.publication.enabled===true,'Public publication must be enabled for live');
 }
 return {ready:issues.length===0,mode:c.mode,issues,external_delivery:c.mode==='live'};
}
