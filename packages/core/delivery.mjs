import {randomBytes} from 'node:crypto';
import {id,hash,iso,hours,requireValue,audit,escaped,safeError} from './util.mjs';
import {kstParts,inWindow,nextWindow,businessDaysAfter} from './time.mjs';
import {paused,enqueueJob,lockWorkClaim} from './store.mjs';
import {calibrationDue} from './calibration.mjs';

const token=()=>randomBytes(24).toString('base64url');
export async function enqueueMessage(db,{member,pack,config,baseUrl,env={},touch=1,now=new Date(),runAfter}) {
 const account=member.snapshot.account;
 const msgId=id('msg-'),reply=token(),optout=token();
 const link=baseUrl.replace(/\/$/,'')+'/p/'+pack.token;
 const unsubscribe=baseUrl.replace(/\/$/,'')+'/u/'+optout;
 const outreach=member.outreach;
 const opening=outreach?(touch>1?outreach.followup_opening:outreach.opening):'공개 맥락을 바탕으로 검토할 업무와 체험 자료를 정리했습니다.';
 const cta=outreach?.call_to_action??'맞춤 요약·기능 카탈로그·데모 보기';
 // Booklet mail (contract 3): summary lines and the pilot line follow the first sentence.
 const lines=touch>1?[]:(outreach?.lines??[]);
 const sixPage=pack.manifest?.format==='booklet-6p';
 const files=pack.manifest?.files??[];
 const brochure=sixPage?files.find(file=>file.kind==='catalogue_pdf'):null;
 if(sixPage&&config.booklet?.product_brochure_version)requireValue(brochure&&pack.manifest.catalogue?.format==='product-brochure-10p'&&pack.manifest.catalogue.version===config.booklet.product_brochure_version,'The mail pack needs its pinned product brochure','PRODUCT_BROCHURE_REQUIRED');
 if(sixPage&&config.booklet?.product_brochure_version)requireValue(brochure.sha256===config.booklet.product_brochure_sha256,'The mail brochure differs from the frozen campaign digest','PRODUCT_BROCHURE_VERSION_CHANGED');
 const brochureUrl=brochure?link+'/files/'+encodeURIComponent(brochure.name):null;
 let images='';
 if(sixPage&&touch===1){
  const pages=files.filter(file=>file.kind==='booklet_page').map(file=>({...file,page:Number(file.name.match(/(?:^|-)page-(\d{2})\.png$/)?.[1])})).sort((a,b)=>a.page-b.page);
  requireValue(pages.length===6&&pages.every((file,index)=>file.page===index+1),'Expected six ordered catalogue images','BOOKLET_IMAGES_INVALID');
  images='<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:620px;border-collapse:collapse">'+pages.map(file=>'<tr><td style="padding:0 0 16px"><a href="'+escaped(link)+'"><img src="'+escaped(link+'/files/'+encodeURIComponent(file.name))+'" alt="'+escaped(account.name)+' 업종별 맞춤 카탈로그 '+file.page+'쪽" width="620" style="display:block;width:100%;max-width:620px;height:auto;border:0"></a></td></tr>').join('')+'</table>';
 }
 const brochureText=brochureUrl?'\n제품 기능 설명 브로슈어 (10쪽): '+brochureUrl:'';
 const brochureHtml=brochureUrl?'<p><a href="'+escaped(brochureUrl)+'">제품 기능 설명 브로슈어 (10쪽) 열기</a></p>':'';
 const payload={
  to:account.email,from:env.CAL_FROM_EMAIL??'Fixture <fixture@example.invalid>',
  subject:outreach?(touch>1?outreach.followup_subject:outreach.subject):(touch>1?'자료 확인 안내 · ':'업무 적용 제안 · ')+account.name,
  text:account.name+' 담당자님,\n'+[opening,...lines].join('\n')+'\n'+cta+'\n'+link+brochureText+'\n수신거부: '+unsubscribe,
  html:'<p>'+escaped(account.name)+' 담당자님,</p>'+[opening,...lines].map(line=>'<p>'+escaped(line)+'</p>').join('')+'<p><a href="'+escaped(link)+'">'+escaped(cta)+'</a></p>'+brochureHtml+images+'<p><a href="'+escaped(unsubscribe)+'">수신거부</a></p>',
  headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
  ...(env.CAL_REPLY_DOMAIN?{replyTo:'reply+'+reply+'@'+env.CAL_REPLY_DOMAIN}:{})
 };
 return db.transaction(async tx=>{
  const batch=(await tx.query('SELECT created_at FROM batches WHERE id=$1',[member.batch_id])).rows[0];
  const expires=hours(batch.created_at,24*config.delivery.first_send_max_calendar_days_after_batch);
  const existing=(await tx.query('SELECT * FROM outbound_messages WHERE campaign_id=$1 AND account_id=$2 AND touch=$3',[config.campaign_id,account.id,touch])).rows[0];
  if(existing)return existing;
  // The first sends of a campaign wait for the user check (initial calibration).
  const check=touch===1&&config.mode!=='dry_run'&&await calibrationDue(tx,config);
  const result=await tx.query(`INSERT INTO outbound_messages(id,campaign_id,batch_id,account_id,pack_id,touch,status,payload,payload_hash,reply_token,optout_token,run_after,expires_at,idempotency_key,provider,simulated,created_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
   ON CONFLICT(campaign_id,account_id,touch) DO NOTHING RETURNING *`,
   [msgId,config.campaign_id,member.batch_id,account.id,pack.id,touch,config.mode==='dry_run'?'dry_run':check?'awaiting_user_check':'pending',payload,hash(payload),reply,optout,iso(runAfter??now),expires,hash([config.campaign_id,account.id,touch]),config.delivery.provider??'dry-run',config.mode==='fixture',iso(now)]);
  const message=result.rows[0]??(await tx.query('SELECT * FROM outbound_messages WHERE campaign_id=$1 AND account_id=$2 AND touch=$3',[config.campaign_id,account.id,touch])).rows[0];
  if(result.rows.length&&check)await tx.query('INSERT INTO calibration_checks(message_id,campaign_id,created_at) VALUES($1,$2,$3)',[message.id,config.campaign_id,iso(now)]);
  await tx.query('UPDATE members SET status=$2 WHERE id=$1',[member.id,config.mode==='dry_run'?'prepared':message.status==='awaiting_user_check'?'awaiting_user_check':'ready']);
  return message;
 });
}
async function reason(tx,message,config,account,now,{final=false}={}) {
 if(config.mode!=='fixture'&&config.enabled!==true)return 'campaign_disabled';
 if(hash(message.payload)!==message.payload_hash)return 'payload_changed';
 if(await paused(tx,config.campaign_id))return 'paused';
 if(account.suppressed||account.reply_paused)return 'suppressed_or_replied';
 if(new Date(message.expires_at)<=new Date(now))return 'expired';
 const a=account.data;
 if(!a.identity_verified||!a.eligibility?.allowed||!a.eligibility.evidence_ref||!Number.isFinite(Date.parse(a.eligibility.valid_until))||new Date(a.eligibility.valid_until)<=new Date(now)||a.eligibility.policy_version!==config.delivery.channel_policy_version)return 'eligibility_missing_or_expired';
 if(a.email!==message.payload.to)return 'contact_changed';
 if(!Number.isFinite(Date.parse(a.collected_at))||new Date(a.collected_at)>new Date(now)||new Date(now)-new Date(a.collected_at)>config.audience.company_evidence_ttl_days*86400000)return 'evidence_expired';
 if(!inWindow(now,config.delivery))return 'outside_window';
 if(config.mode!=='fixture'){
  if(!Number.isFinite(Date.parse(config.delivery.calendar_verified_until))||new Date(config.delivery.calendar_verified_until)<=new Date(now))return 'calendar_expired';
  const freshness=(await tx.query("SELECT value FROM controls WHERE key='inbox_freshness'")).rows[0]?.value?.verified_at;
  if(!Number.isFinite(Date.parse(freshness))||new Date(freshness)>new Date(now)||new Date(now)-new Date(freshness)>config.delivery.max_inbox_verification_age_minutes*60000)return 'inbox_unverified';
 }
 if((await tx.query("SELECT id FROM outbound_messages WHERE account_id=$1 AND id<>$2 AND status IN ('dispatching','send_unknown') LIMIT 1",[message.account_id,message.id])).rows.length)return 'unresolved_account_contact';
 if(message.touch>1) {
  const first=(await tx.query("SELECT accepted_at FROM outbound_messages WHERE campaign_id=$1 AND account_id=$2 AND touch=1",[message.campaign_id,message.account_id])).rows[0];
  if(!first?.accepted_at)return 'first_contact_not_confirmed';
  if(new Date(now)<new Date(businessDaysAfter(first.accepted_at,config.delivery.min_business_days_between_touches,config.delivery)))return 'follow_up_not_due';
 }
 if(message.touch>config.delivery.max_touches_per_account_per_campaign)return 'touch_limit';
 const recentOther=(await tx.query("SELECT id FROM outbound_messages WHERE account_id=$1 AND campaign_id<>$2 AND accepted_at>$3 LIMIT 1",[message.account_id,message.campaign_id,hours(now,-24*config.delivery.new_campaign_cooldown_days)])).rows[0];
 if(recentOther)return 'new_campaign_cooldown';
 const pack=(await tx.query('SELECT status FROM packs WHERE id=$1',[message.pack_id])).rows[0];
 if(pack?.status!=='published')return 'pack_not_published';
 if(final&&Number(account.contact_generation)!==Number(message.dispatch_generation))return 'contact_generation_changed';
 return null;
}
export async function dispatchOne(db,provider,{now=new Date(),env={},owner=id('sender-'),beforeFinalGate,campaignId,mode}={}) {
 let work=await db.transaction(async tx=>{
  await lockWorkClaim(tx);
  const row=(await tx.query(`SELECT m.*,b.config FROM outbound_messages m JOIN batches b ON b.id=m.batch_id
   WHERE m.status IN ('pending','deferred') AND m.run_after<=$1
   AND ($2::text IS NULL OR b.campaign_id=$2) AND ($3::text IS NULL OR b.config->>'mode'=$3)
   ORDER BY m.run_after,m.id FOR UPDATE OF m SKIP LOCKED LIMIT 1`,[iso(now),campaignId??null,mode??null])).rows[0];
  if(!row)return null;
  const account=(await tx.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE',[row.account_id])).rows[0];
  const why=await reason(tx,row,row.config,account,now);
  if(why){
   const wait=['paused','outside_window','inbox_unverified','unresolved_account_contact','follow_up_not_due'].includes(why);
   await tx.query('UPDATE outbound_messages SET status=$2,last_error=$3,run_after=$4 WHERE id=$1',[row.id,wait?'deferred':'cancelled',why,why==='outside_window'?nextWindow(now,row.config.delivery):hours(now,5/60)]);
   if(!wait)await tx.query("UPDATE members SET status='cancelled',reason=$2 WHERE batch_id=$3 AND account_id=$1",[row.account_id,why,row.batch_id]);
   return {deferred:true,reason:why,message:row};
  }
  requireValue(row.config.mode==='fixture'||env.CAL_DEPLOYMENT_ROLE==='mac_mini_production_worker','Live dispatch requires the Mac worker role','WORKER_ROLE_REQUIRED');
  const day=kstParts(now).date,sender=row.config.delivery.sender_identity_id;
  const capacityKey='capacity:'+sender+':'+day;
  await tx.query('INSERT INTO controls(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING',[capacityKey,{}]);
  await tx.query('SELECT key FROM controls WHERE key=$1 FOR UPDATE',[capacityKey]);
  const count=Number((await tx.query("SELECT count(*)::integer n FROM delivery_reservations WHERE sender_id=$1 AND operational_date=$2 AND status IN ('reserved','accepted')",[sender,day])).rows[0].n);
  if(count>=row.config.delivery.max_messages_per_day){
   await tx.query("UPDATE outbound_messages SET status='deferred',run_after=$2,last_error='daily_capacity' WHERE id=$1",[row.id,nextWindow(hours(now,24),row.config.delivery)]);
   return {deferred:true,reason:'daily_capacity',message:row};
  }
  const attempts=Number((await tx.query('SELECT count(*)::integer n FROM delivery_attempts WHERE message_id=$1',[row.id])).rows[0].n);
  if(attempts>=row.config.runtime.transient_max_attempts){
   await tx.query("UPDATE outbound_messages SET status='failed',last_error='Delivery attempt limit' WHERE id=$1",[row.id]);
   await tx.query("UPDATE members SET status='held',reason='Delivery attempt limit' WHERE account_id=$1 AND batch_id=$2",[row.account_id,row.batch_id]);
   return {deferred:true,reason:'attempt_limit',message:row};
  }
  await tx.query("INSERT INTO delivery_reservations(message_id,operational_date,sender_id) VALUES($1,$2,$3) ON CONFLICT(message_id,operational_date) DO UPDATE SET status='reserved' WHERE delivery_reservations.status='released'",[row.id,day,sender]);
  const msg=(await tx.query("UPDATE outbound_messages SET status='dispatching',dispatch_generation=$2,dispatch_owner=$3,last_error=NULL WHERE id=$1 RETURNING *",[row.id,account.contact_generation,owner])).rows[0];
  await tx.query("INSERT INTO delivery_attempts(id,message_id,status,created_at) VALUES($1,$2,'prepared',$3)",[id(),row.id,iso(now)]);
  return {message:msg,config:row.config};
 });
 if(!work||work.deferred)return work;
 if(beforeFinalGate)await beforeFinalGate(work.message);
 const allowed=await db.transaction(async tx=>{
  await lockWorkClaim(tx);
  const msg=(await tx.query('SELECT * FROM outbound_messages WHERE id=$1 FOR UPDATE',[work.message.id])).rows[0];
  if(msg.status!=='dispatching'||msg.dispatch_owner!==owner)return false;
  const a=(await tx.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE',[msg.account_id])).rows[0];
  const why=await reason(tx,msg,work.config,a,now,{final:true});
  if(why){
   await tx.query("UPDATE outbound_messages SET status='cancelled',last_error=$2 WHERE id=$1",[msg.id,why]);
   await tx.query("UPDATE delivery_reservations SET status='released' WHERE message_id=$1 AND status='reserved'",[msg.id]);
   return false;
  }
  await tx.query('UPDATE outbound_messages SET call_intent_at=$2 WHERE id=$1',[msg.id,iso(now)]);
  return true;
 });
 if(!allowed)return {cancelled:true,message:work.message};
 const msg=work.message;
 try {
  const result=await provider.send({...msg.payload,idempotencyKey:msg.idempotency_key,tags:[{name:'cal_message_id',value:msg.id}]});
  requireValue(result?.status==='accepted'&&result.provider_id,'Provider did not confirm acceptance','PROVIDER_UNKNOWN');
  await acceptMessage(db,msg.id,result.provider_id,result.accepted_at??now,now);
  return {accepted:true,message_id:msg.id};
 }catch(error){
  const certain=error.certainty==='not_accepted';
  await db.transaction(async tx=>{
   const current=(await tx.query('SELECT status FROM outbound_messages WHERE id=$1 FOR UPDATE',[msg.id])).rows[0];
   if(current.status==='accepted')return;
   await tx.query("UPDATE outbound_messages SET status=$2,last_error=$3,run_after=$4 WHERE id=$1",[msg.id,certain?(error.retryable?'deferred':'failed'):'send_unknown',safeError(error),hours(now,5/60)]);
   if(certain)await tx.query("UPDATE delivery_reservations SET status='released' WHERE message_id=$1 AND status='reserved'",[msg.id]);
   await audit(tx,certain?'send_rejected':'send_unknown',{account_id:msg.account_id,batch_id:msg.batch_id,message_id:msg.id},now);
  });
  return {unknown:!certain,rejected:certain,message_id:msg.id};
 }
}
export async function acceptMessage(db,messageId,providerId,acceptedAt,now=new Date()) {
 return db.transaction(async tx=>{
  const msg=(await tx.query('SELECT m.*,b.config FROM outbound_messages m JOIN batches b ON b.id=m.batch_id WHERE m.id=$1 FOR UPDATE OF m',[messageId])).rows[0];
  if(!msg)return false;
  if(msg.status==='accepted')return true;
  requireValue(['dispatching','send_unknown','held'].includes(msg.status),'Acceptance has no corresponding dispatch intent');
  requireValue(msg.call_intent_at,'Acceptance has no persisted provider intent');
  await tx.query("UPDATE outbound_messages SET status='accepted',provider_id=$2,accepted_at=$3,last_error=NULL WHERE id=$1",[messageId,providerId,iso(acceptedAt)]);
  await tx.query("UPDATE delivery_reservations SET status='accepted' WHERE message_id=$1 AND status='reserved'",[messageId]);
  await tx.query("UPDATE members SET status='sent',reason=NULL WHERE batch_id=$1 AND account_id=$2",[msg.batch_id,msg.account_id]);
  await audit(tx,'send_accepted',{account_id:msg.account_id,batch_id:msg.batch_id,message_id:messageId,simulated:msg.simulated},now);
  return true;
 });
}
export async function ingestEvent(db,event,{provider='resend',now=new Date()}={}) {
 requireValue(event?.provider_event_id&&event.type,'Verified event ID and type are required');
 return db.transaction(async tx=>{
  const prior=(await tx.query('SELECT id FROM inbound_events WHERE provider=$1 AND provider_event_id=$2',[provider,event.provider_event_id])).rows[0];
  if(prior)return {deduplicated:true,event_id:prior.id};
  const data=event.data??{};
  const semanticKey=provider==='resend'&&data.email_id?event.type+':'+data.email_id:null;
  if(semanticKey){const previous=(await tx.query('SELECT id FROM inbound_events WHERE provider=$1 AND semantic_key=$2',[provider,semanticKey])).rows[0];if(previous)return {deduplicated:true,event_id:previous.id};}
  let message=null;
  if(data.email_id)message=(await tx.query('SELECT * FROM outbound_messages WHERE provider_id=$1',[data.email_id])).rows[0];
  const tags=Array.isArray(data.tags)?Object.fromEntries(data.tags.map(x=>[x.name,x.value])):data.tags??{};
  if(!message&&typeof tags.cal_message_id==='string')message=(await tx.query('SELECT * FROM outbound_messages WHERE id=$1',[tags.cal_message_id])).rows[0];
  if(!message&&event.type==='email.received'){
   const recipients=Array.isArray(data.to)?data.to:[data.to];
   for(const recipient of recipients){
    const match=String(recipient??'').match(/reply\+([A-Za-z0-9_-]{16,})@/);
    if(match){message=(await tx.query('SELECT * FROM outbound_messages WHERE reply_token=$1',[match[1]])).rows[0];if(message)break;}
   }
  }
  const portalAccount=provider==='portal'&&data.pack_id?(await tx.query('SELECT m.account_id FROM packs p JOIN members m ON m.id=p.member_id WHERE p.id=$1',[data.pack_id])).rows[0]?.account_id:null;
  const eventId=id('event-');
  const inserted=await tx.query(`INSERT INTO inbound_events(id,provider,provider_event_id,semantic_key,type,message_id,account_id,data,occurred_at,received_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
   [eventId,provider,event.provider_event_id,semanticKey,event.type,message?.id??null,message?.account_id??portalAccount??null,data,iso(event.created_at??now),iso(now)]);
  if(!inserted.rows.length)return {deduplicated:true};
  if(message){
   if(['email.sent','email.delivered'].includes(event.type)&&data.email_id&&message.call_intent_at&&['dispatching','send_unknown','held'].includes(message.status)){
    await tx.query("UPDATE outbound_messages SET status='accepted',provider_id=$2,accepted_at=$3,last_error=NULL WHERE id=$1",[message.id,data.email_id,iso(event.created_at??now)]);
    await tx.query("UPDATE delivery_reservations SET status='accepted' WHERE message_id=$1 AND status='reserved'",[message.id]);
    await tx.query("UPDATE members SET status='sent',reason=NULL WHERE account_id=$1 AND batch_id=$2",[message.account_id,message.batch_id]);
   }
   const isReply=event.type==='email.received';
   const suppress=['email.bounced','email.complained','email.unsubscribed'].includes(event.type);
   if(isReply||suppress){
    await tx.query(`UPDATE accounts SET reply_paused=reply_paused OR $2,suppressed=suppressed OR $3,contact_generation=contact_generation+1 WHERE id=$1`,[message.account_id,isReply,suppress]);
    await tx.query("UPDATE outbound_messages SET status='cancelled',last_error='Inbound stop' WHERE account_id=$1 AND status IN ('pending','deferred','awaiting_user_check')",[message.account_id]);
    await tx.query("UPDATE members SET status='cancelled',reason='Inbound stop' WHERE account_id=$1 AND status='awaiting_user_check'",[message.account_id]);
    if(isReply){
     const pack=(await tx.query('SELECT member_id FROM packs WHERE id=$1',[message.pack_id])).rows[0];
     await enqueueJob(tx,{memberId:pack.member_id,batchId:message.batch_id,stage:'classify_reply',input:{event_id:eventId},now});
    }
   }
  }
  await audit(tx,message?'inbound_correlated':'inbound_unmatched',{account_id:message?.account_id,batch_id:message?.batch_id,event_id:eventId,event_type:event.type},now);
  return {event_id:eventId,message_id:message?.id,account_id:message?.account_id,deduplicated:false};
 });
}
export async function optOut(db,opaqueToken,now=new Date()) {
 return db.transaction(async tx=>{
  const msg=(await tx.query('SELECT * FROM outbound_messages WHERE optout_token=$1',[opaqueToken])).rows[0];
  requireValue(msg,'Unknown unsubscribe token','NOT_FOUND');
  const changed=await tx.query('UPDATE accounts SET suppressed=true,contact_generation=contact_generation+1 WHERE id=$1 AND suppressed=false RETURNING id',[msg.account_id]);
  await tx.query("UPDATE outbound_messages SET status='cancelled',last_error='Unsubscribed' WHERE account_id=$1 AND status IN ('pending','deferred','awaiting_user_check')",[msg.account_id]);
  await tx.query("UPDATE members SET status='cancelled',reason='Unsubscribed' WHERE account_id=$1 AND status='awaiting_user_check'",[msg.account_id]);
  if(changed.rows.length){
   await tx.query("INSERT INTO inbound_events(id,provider,provider_event_id,type,message_id,account_id,data,occurred_at,received_at) VALUES($1,'portal',$2,'email.unsubscribed',$3,$4,$5,$6,$6) ON CONFLICT DO NOTHING",[id('event-'),'unsubscribe:'+msg.account_id,msg.id,msg.account_id,{source:'unsubscribe_link'},iso(now)]);
   await audit(tx,'unsubscribed',{account_id:msg.account_id,batch_id:msg.batch_id},now);
  }
  return {unsubscribed:true};
 });
}
export async function reconcileMessages(db,provider,{now=new Date()}={}) {
 const interrupted=(await db.query("UPDATE outbound_messages SET status='send_unknown',last_error='Interrupted dispatch' WHERE status='dispatching' AND call_intent_at IS NOT NULL AND call_intent_at<$1 RETURNING id",[hours(now,-5/60)])).rows;
 const noCall=(await db.query("SELECT m.id FROM outbound_messages m JOIN delivery_attempts a ON a.message_id=m.id WHERE m.status='dispatching' AND m.call_intent_at IS NULL AND a.created_at<$1",[hours(now,-5/60)])).rows;
 for(const row of noCall)await db.transaction(async tx=>{
  const changed=await tx.query("UPDATE outbound_messages SET status='pending',dispatch_owner=NULL WHERE id=$1 AND status='dispatching' AND call_intent_at IS NULL RETURNING id",[row.id]);
  if(changed.rows.length)await tx.query("UPDATE delivery_reservations SET status='released' WHERE message_id=$1 AND status='reserved'",[row.id]);
 });
 let confirmed=0;
 for(const msg of (await db.query("SELECT * FROM outbound_messages WHERE status='send_unknown' AND provider_id IS NOT NULL")).rows){
  try{const result=await provider.lookup(msg.provider_id);if(result?.provider_id===msg.provider_id){await acceptMessage(db,msg.id,msg.provider_id,result.created_at??msg.call_intent_at,now);confirmed++;}}catch{/* No writes/replays when lookup is inconclusive. */}
 }
 return {interrupted:interrupted.length,no_call_recovered:noCall.length,confirmed};
}
