import {iso,requireValue} from './util.mjs';

export async function recentFeedback(db,{industryId,campaignId,limit=200}){
 requireValue(Number.isInteger(limit)&&limit>0&&limit<=500,'Feedback window must be 1..500 events');
 const rows=(await db.query(`SELECT * FROM (
  SELECT e.id,e.type,e.occurred_at,
   jsonb_build_object('text',left(COALESCE(e.data->>'text',o.note,''),3000),'subject',left(COALESCE(e.data->>'subject',''),200)) evidence
   FROM inbound_events e JOIN accounts a ON a.id=e.account_id LEFT JOIN outbound_messages m ON m.id=e.message_id
   LEFT JOIN outcomes o ON o.event_id='reply:'||e.id WHERE a.industry_id=$1 AND
   (m.campaign_id=$2 OR EXISTS(SELECT 1 FROM packs p JOIN members x ON x.id=p.member_id JOIN batches b ON b.id=x.batch_id WHERE p.id=e.data->>'pack_id' AND b.campaign_id=$2))
  UNION ALL
  SELECT 'outcome:'||o.id id,o.status type,o.occurred_at,jsonb_build_object('text',left(o.note,3000)) evidence
   FROM outcomes o JOIN accounts a ON a.id=o.account_id JOIN batches b ON b.id=o.batch_id
   WHERE a.industry_id=$1 AND b.campaign_id=$2 AND o.event_id NOT LIKE 'reply:%'
 ) events ORDER BY occurred_at DESC,id DESC LIMIT $3`,[industryId,campaignId,limit])).rows;
 return rows.reverse().map(e=>({...e,occurred_at:iso(e.occurred_at)}));
}
