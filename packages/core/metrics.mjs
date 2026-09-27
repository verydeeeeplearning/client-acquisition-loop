import {iso} from './util.mjs';
// Campaign results for work contract 3 (system design v0.7, 11), by hero card, segment
// and planned feature. Every count is a number of companies, not of events:
// - prepared: the company has a pack; sent: its first message was accepted.
// - demo_visits: a demo_started event on its pack after that acceptance, so the user's
//   own check of the pack does not count.
// - replies: an email.received event for the company after its batch started.
// - demo_requests, pilot_agreed, interested: outcomes recorded for the company in the
//   batch. 'won' counts as a pilot agreement; every positive outcome counts as interest.
// - planned_features: sent companies whose booklet proposed the feature, and how many of
//   them showed interest.
const COUNTS=['prepared','sent','demo_visits','replies','demo_requests','pilot_agreed','interested'];
const DEMO_REQUESTS=['consultation_booked','consultation_completed'];
const PILOT=['pilot_agreed','won'];
export const POSITIVE_OUTCOMES=Object.freeze(['interested','consultation_booked','consultation_completed','pilot_agreed','won']);
const empty=()=>Object.fromEntries(COUNTS.map(name=>[name,0]));

export async function campaignMetrics(db,{campaignId,now=new Date()}){
 const rows=(await db.query(`SELECT m.id,m.segment,m.booklet_plan->>'hero_card_id' hero_card_id,p.id pack_id,p.manifest,o.accepted_at,
   EXISTS(SELECT 1 FROM inbound_events e WHERE e.type='demo_started' AND e.data->>'pack_id'=p.id AND e.occurred_at>=o.accepted_at) demo_visit,
   EXISTS(SELECT 1 FROM inbound_events e WHERE e.type='email.received' AND e.account_id=m.account_id AND e.occurred_at>=b.created_at) replied,
   COALESCE((SELECT jsonb_agg(DISTINCT x.status) FROM outcomes x WHERE x.account_id=m.account_id AND (x.batch_id=m.batch_id OR (x.batch_id IS NULL AND x.occurred_at>=b.created_at))),'[]'::jsonb) outcomes
  FROM members m JOIN batches b ON b.id=m.batch_id LEFT JOIN packs p ON p.member_id=m.id
  LEFT JOIN outbound_messages o ON o.campaign_id=b.campaign_id AND o.account_id=m.account_id AND o.touch=1
  WHERE b.campaign_id=$1 AND m.booklet_plan IS NOT NULL ORDER BY m.id`,[campaignId])).rows;
 const companies=rows.map(row=>{
  const outcomes=new Set(row.outcomes);
  const flags={prepared:Boolean(row.pack_id),sent:Boolean(row.accepted_at),demo_visits:row.demo_visit===true,replies:row.replied===true,
   demo_requests:DEMO_REQUESTS.some(status=>outcomes.has(status)),pilot_agreed:PILOT.some(status=>outcomes.has(status)),interested:POSITIVE_OUTCOMES.some(status=>outcomes.has(status))};
  return {row,flags};
 });
 const add=(target,flags)=>{for(const name of COUNTS)if(flags[name])target[name]++;return target;};
 const group=(keyOf,labelOf)=>{
  const groups=new Map();
  for(const {row,flags} of companies){const key=keyOf(row);if(!groups.has(key))groups.set(key,{...labelOf(row),...empty()});add(groups.get(key),flags);}
  return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,value])=>value);
 };
 const segment=row=>({entity_role:row.segment?.entity_role??null,size_band:row.segment?.size_band??null,subsegment_id:row.segment?.subsegment_id??null});
 const features=new Map();
 for(const {row,flags} of companies){
  if(!flags.sent)continue;
  for(const featureId of row.manifest?.planned_feature_ids??[]){
   const item=features.get(featureId)??{feature_id:featureId,proposed:0,interested_replies:0};
   item.proposed++;if(flags.interested)item.interested_replies++;
   features.set(featureId,item);
  }
 }
 return {
  campaign_id:campaignId,generated_at:iso(now),companies:companies.length,
  by_card:group(row=>row.hero_card_id??'',row=>({card_id:row.hero_card_id})),
  by_segment:group(row=>Object.values(segment(row)).join('|'),segment),
  planned_features:[...features.values()].sort((a,b)=>a.feature_id.localeCompare(b.feature_id)),
  totals:companies.reduce((totals,{flags})=>add(totals,flags),empty()),
 };
}
