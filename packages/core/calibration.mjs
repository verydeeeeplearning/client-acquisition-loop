import {iso,requireValue,audit} from './util.mjs';
// Initial user check (system design v0.7, 10). The first delivery.initial_user_check_sends
// first-touch messages of a campaign wait as awaiting_user_check until the user approves
// or rejects them. Approved checks keep their place; rejected ones and messages cancelled
// while waiting (reply, unsubscribe, outcome) free it for the next message.
const WAITING="c.decision='waiting' AND m.status='awaiting_user_check'";
const limitOf=config=>Number(config.delivery?.initial_user_check_sends??0);

// Runs in the transaction that queues the message. The campaign row lock keeps two
// workers from taking the last place together.
export async function calibrationDue(tx,config){
 const limit=limitOf(config);
 if(!(limit>0))return false;
 await tx.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE',[config.campaign_id]);
 const used=Number((await tx.query(`SELECT count(*)::integer n FROM calibration_checks c JOIN outbound_messages m ON m.id=c.message_id WHERE c.campaign_id=$1 AND (c.decision='approved' OR (${WAITING}))`,[config.campaign_id])).rows[0].n);
 return used<limit;
}
export async function calibrationCounts(db,config){
 const row=(await db.query(`SELECT count(*) FILTER (WHERE ${WAITING})::integer waiting,count(*) FILTER (WHERE c.decision='approved')::integer approved,count(*) FILTER (WHERE c.decision='rejected')::integer rejected
  FROM calibration_checks c JOIN outbound_messages m ON m.id=c.message_id WHERE c.campaign_id=$1`,[config.campaign_id])).rows[0];
 return {limit:limitOf(config),waiting:Number(row.waiting),approved:Number(row.approved),rejected:Number(row.rejected)};
}
// The waiting messages with the text and pack link the customer would receive.
export async function calibrationList(db,{config,baseUrl}){
 const rows=(await db.query(`SELECT c.message_id,c.created_at,m.account_id,m.payload,a.name account_name,p.token,p.manifest
  FROM calibration_checks c JOIN outbound_messages m ON m.id=c.message_id JOIN accounts a ON a.id=m.account_id JOIN packs p ON p.id=m.pack_id
  WHERE c.campaign_id=$1 AND ${WAITING} ORDER BY c.created_at,c.message_id`,[config.campaign_id])).rows;
 const base=String(baseUrl??'').replace(/\/$/,'');
 return {...await calibrationCounts(db,config),messages:rows.map(row=>({message_id:row.message_id,account_id:row.account_id,account_name:row.account_name,to:row.payload.to,subject:row.payload.subject,text:row.payload.text,pack_url:base+'/p/'+row.token,booklet_version:row.manifest.booklet_version??null,hero_card_id:row.manifest.hero_card_id??null,queued_at:iso(row.created_at)}))};
}
// Approval queues the message for the normal send checks; rejection cancels it and the
// company, and records the reason for the improvement review.
export async function decideCalibration(db,{config,messageId,approve,actor='operator',note,now=new Date()}){
 requireValue(typeof messageId==='string'&&messageId.length>0&&messageId.length<=100,'message_id is required','INVALID_INPUT');
 const text=String(note??'').trim().slice(0,1000);
 requireValue(approve||text,'A rejection needs a reason','INVALID_INPUT');
 return db.transaction(async tx=>{
  const row=(await tx.query('SELECT c.decision,m.status,m.account_id,m.batch_id FROM calibration_checks c JOIN outbound_messages m ON m.id=c.message_id WHERE c.message_id=$1 AND c.campaign_id=$2 FOR UPDATE OF c,m',[messageId,config.campaign_id])).rows[0];
  requireValue(row,'No user check for message '+messageId,'NOT_FOUND');
  requireValue(row.decision==='waiting'&&row.status==='awaiting_user_check','The message is no longer waiting: '+(row.decision==='waiting'?row.status:row.decision),'CALIBRATION_DECIDED');
  const decision=approve?'approved':'rejected';
  await tx.query('UPDATE calibration_checks SET decision=$2,actor=$3,note=$4,decided_at=$5 WHERE message_id=$1',[messageId,decision,actor,text||null,iso(now)]);
  if(approve){
   await tx.query("UPDATE outbound_messages SET status='pending',run_after=$2 WHERE id=$1",[messageId,iso(now)]);
   await tx.query("UPDATE members SET status='ready',reason=NULL WHERE batch_id=$1 AND account_id=$2 AND status='awaiting_user_check'",[row.batch_id,row.account_id]);
  }else{
   await tx.query("UPDATE outbound_messages SET status='cancelled',last_error='user_rejected' WHERE id=$1",[messageId]);
   await tx.query("UPDATE members SET status='cancelled',reason=$3 WHERE batch_id=$1 AND account_id=$2",[row.batch_id,row.account_id,'USER_REJECTED: '+text]);
  }
  await audit(tx,'calibration_'+decision,{account_id:row.account_id,batch_id:row.batch_id,message_id:messageId,actor,note:text||null},now);
  return {message_id:messageId,batch_id:row.batch_id,decision,status:approve?'pending':'cancelled'};
 });
}
