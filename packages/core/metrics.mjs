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
 const rows=(await db.query(`SELECT m.id,m.segment,m.snapshot->>'product_id' product_id,m.booklet_plan->>'hero_card_id' hero_card_id,p.id pack_id,p.manifest,r.data product,o.accepted_at,
   EXISTS(SELECT 1 FROM inbound_events e WHERE e.type='demo_started' AND e.data->>'pack_id'=p.id AND e.occurred_at>=o.accepted_at) demo_visit,
   EXISTS(SELECT 1 FROM inbound_events e WHERE e.type='email.received' AND e.account_id=m.account_id AND e.occurred_at>=b.created_at) replied,
   COALESCE((SELECT jsonb_agg(DISTINCT x.status) FROM outcomes x WHERE x.account_id=m.account_id AND (x.batch_id=m.batch_id OR (x.batch_id IS NULL AND x.occurred_at>=b.created_at))),'[]'::jsonb) outcomes
  FROM members m JOIN batches b ON b.id=m.batch_id LEFT JOIN packs p ON p.member_id=m.id
  LEFT JOIN releases r ON r.id=m.snapshot->>'product_id' AND r.kind='product'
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
 const cardRef=row=>{
  const input=row.product?.master?.pack_inputs?.find(input=>input.card_id===row.hero_card_id);
  return {release_id:row.product_id,card_version:input?.card_version??row.manifest?.card_ref?.card_version??null,pack_content_hash:row.product?.master?.pack_content_hash??row.manifest?.card_ref?.pack_content_hash??null};
 };
 const features=new Map(),unverified=new Map();
 for(const {row,flags} of companies){
  if(!flags.sent)continue;
  const frozenPlanned=new Set(row.product?.features?.filter(feature=>feature.status==='planned').map(feature=>feature.id)??[]);
  for(const featureId of new Set(row.manifest?.planned_feature_ids??[])){
   if(!row.product?.features?.some(feature=>feature.id===featureId)){
    const item=unverified.get(featureId)??{feature_id:featureId,companies:0};item.companies++;unverified.set(featureId,item);
   }
   if(!frozenPlanned.has(featureId))continue;
   const item=features.get(featureId)??{feature_id:featureId,proposed:0,interested_replies:0};
   item.proposed++;if(flags.interested)item.interested_replies++;
   features.set(featureId,item);
  }
 }
 return {
  campaign_id:campaignId,generated_at:iso(now),companies:companies.length,
  by_card:group(row=>row.hero_card_id??'',row=>({card_id:row.hero_card_id})),
  by_card_version:group(row=>[row.hero_card_id,...Object.values(cardRef(row))].join('|'),row=>({card_id:row.hero_card_id,...cardRef(row)})),
  unverified_planned_features:[...unverified.values()].sort((a,b)=>a.feature_id.localeCompare(b.feature_id)),
  by_segment:group(row=>Object.values(segment(row)).join('|'),segment),
  planned_features:[...features.values()].sort((a,b)=>a.feature_id.localeCompare(b.feature_id)),
  totals:companies.reduce((totals,{flags})=>add(totals,flags),empty()),
 };
}
