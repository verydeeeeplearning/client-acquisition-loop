import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createServiceFromEnv} from '../packages/runtime/bootstrap.mjs';
import {openDatabase,migrate} from '../packages/db/index.mjs';
import {readConfig,readiness} from '../packages/core/config.mjs';
import {iso,safeError,requireValue} from '../packages/core/util.mjs';
import {researchSettings} from '../packages/research/settings.mjs';
import {FilePackProposalRepository} from '../packages/booklet/infrastructure/file-pack-repository.mjs';
import {approvePackDraft} from '../packages/booklet/infrastructure/pack-approval.mjs';
import {FileRunRepository} from '../packages/booklet/infrastructure/file-run-repository.mjs';

function options(args){
 const out={};for(let i=0;i<args.length;i++){requireValue(args[i].startsWith('--'),'Unexpected argument: '+args[i]);const key=args[i].slice(2);out[key]=args[i+1]&&!args[i+1].startsWith('--')?args[++i]:true;}return out;
}
const print=value=>console.log(JSON.stringify(value,null,2));
function scoreSummary(result){return {run_id:result.run.id,month:result.run.period,score_version_id:result.version_id,rows:result.rows.map(r=>({account_id:r.account_id,name:r.name,category:r.industry_id,score:Number(r.fit_score),grade:r.grade,evidence_coverage:Number(r.coverage),candidate:r.candidate,needs_research:r.details.needs_research,production_ready:r.details.production_ready,suppressed:r.suppressed,reply_paused:r.reply_paused,hold_reasons:r.details.hold_reasons,exclusion_reasons:r.details.exclusion_reasons,score_range:r.details.score_range,classification:r.details.classification,criteria:r.details.criteria}))};}
async function writeJson(file,value){await fs.mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+process.pid+'.tmp';await fs.writeFile(tmp,JSON.stringify(value,null,2)+'\n',{mode:0o600});await fs.rename(tmp,file);}

export async function runFixture(service){
 const selected=await service.batch();
 const run=await service.drain();
 const messages=(await service.db.query("SELECT * FROM outbound_messages WHERE touch=1 ORDER BY account_id")).rows;
 requireValue(messages.length===2&&messages.every(x=>x.status==='accepted'&&x.simulated),'Fixture expected two simulated first contacts; inspect report for held stages');
 const [first,second]=messages;
 const reply={provider_event_id:'fixture-reply:'+first.id,type:'email.received',data:{email_id:'fixture-received-'+first.id,to:['reply+'+first.reply_token+'@reply.example.invalid'],text:'관심 있습니다. 상담 일정을 문의합니다.'}};
 const receipt=await service.ingestEvent(reply,{provider:'fixture'});
 const duplicate=await service.ingestEvent(reply,{provider:'fixture'});
 requireValue(duplicate.deduplicated,'Duplicate fixture reply was not deduplicated');
 await service.optOut(second.optout_token);
 await service.drain({send:false});
 const feedback=await service.feedback();
 const repeat=await service.batch();
 requireValue(repeat.reused&&repeat.batch.id===selected.batch.id,'Batch idempotency failed');
 const report=await service.report();
 requireValue(report.members.every(x=>x.status==='sent'),'Fixture contains incomplete members');
 const result={fixture:true,external_calls:false,batch_id:selected.batch.id,run,reply:receipt,duplicate_reply:duplicate,feedback,report};
 const reportFile=path.join(service.dataDir,'fixture-report.json');await writeJson(reportFile,result);
 return {fixture:true,external_calls:false,accounts:report.overview.accounts,selected:report.members.length,packs:report.members.filter(x=>x.pack_token).length,simulated_accepted:report.overview.accepted,reply_deduplicated:true,batch_reused:true,feedback,report_file:reportFile};
}

export async function runWorkflowFixture(service){
 requireValue(service.config.mode==='fixture'&&service.config.agents?.enabled,'Headless verification requires the multi-industry agent fixture');
 await service.discover();
 const selection=await service.batch();
 const run=await service.drain({maxJobs:1000});
 const members=(await service.db.query('SELECT m.*,a.industry_id FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.batch_id=$1',[selection.batch.id])).rows;
 requireValue(new Set(members.map(m=>m.industry_id)).size>=3,'At least three SMB industries must traverse the workflow');
 requireValue(members.every(m=>m.status==='sent'&&m.research&&m.strategy&&m.outreach),'Agent workflow has an incomplete or held account: '+JSON.stringify(members.filter(m=>m.status!=='sent').map(m=>({account:m.account_id,stage:m.stage,reason:m.reason}))));
 const messages=(await service.db.query('SELECT * FROM outbound_messages WHERE batch_id=$1 AND touch=1 ORDER BY account_id',[selection.batch.id])).rows;
 requireValue(messages.length===members.length&&messages.every(m=>m.status==='accepted'&&m.simulated),'Every selected account requires one simulated receipt');
 const [replyTarget,optoutTarget]=messages;
 const reply={provider_event_id:'workflow-fixture-reply:'+replyTarget.id,type:'email.received',data:{email_id:'received-'+replyTarget.id,to:['reply+'+replyTarget.reply_token+'@reply.example.invalid'],text:'관심 있습니다. 현재 업무와 맞는지 상담하고 싶습니다.'}};
 await service.ingestEvent(reply,{provider:'fixture'});
 const dedup=await service.ingestEvent(reply,{provider:'fixture'});requireValue(dedup.deduplicated,'Reply deduplication failed');
 await service.optOut(optoutTarget.optout_token);await service.drain({maxJobs:100,send:false});
 const feedback=await service.feedback();
 const repeated=await service.batch();requireValue(repeated.reused&&repeated.batch.id===selection.batch.id,'Repeated schedule created another batch');
 const trace=await service.trace();
 for(const member of members){for(const role of ['research','strategy','proposal','review','outreach'])requireValue(trace.some(r=>r.member_id===member.id&&r.role===role&&r.status==='completed'),'Missing agent checkpoint: '+role+' / '+member.account_id);}
 requireValue(trace.some(r=>r.role==='feedback'&&r.status==='completed'),'Feedback analyst was not executed');
 const report=await service.report();
 const result={workflow:'smb-acquisition-v1',fixture:true,external_delivery:false,git_updates_during_batch:false,batch_id:selection.batch.id,industries:report.industries,accounts:members.length,simulated_accepted:messages.length,agent_calls:trace.length,agent_summary:report.agent_summary,batch_reused:true,reply_deduplicated:true,run,feedback};
 await writeJson(path.join(service.dataDir,'workflow-report.json'),result);
 await fs.writeFile(path.join(service.dataDir,'agent-trace.jsonl'),trace.map(record=>JSON.stringify(record)).join('\n')+'\n',{mode:0o600});
 return {...result,report_file:path.join(service.dataDir,'workflow-report.json'),trace_file:path.join(service.dataDir,'agent-trace.jsonl')};
}

export async function runMonthlyFixture(service){
 requireValue(service.config.mode==='fixture'&&service.config.monthly_research?.enabled,'Use monthly-research fixture');
 const first=await service.monthly.run();
 const count=async()=>Number((await service.db.query('SELECT count(*)::integer n FROM agent_runs WHERE research_run_id=$1',[first.run_id])).rows[0].n);
 const before=await count(),repeat=await service.monthly.run();requireValue(repeat.reused&&before===await count(),'Monthly replay invoked another model');
 const scores=scoreSummary(await service.monthly.scores()),briefs=await service.monthly.briefs();
 requireValue(scores.rows.length>=8&&scores.rows.some(r=>r.needs_research),'Monthly fixture must include partial/uncertain data');
 const changed=researchSettings(service.config).policy;changed.version+='-weight-preview';changed.weights.service_fit+=10;changed.weights.workflow_burden-=10;
 const preview=await service.monthly.rescore({policy:changed,preview:true});
 requireValue(before===await count(),'Weight recalculation invoked a model');
 const previewRows=scoreSummary(await service.monthly.scores({versionId:preview.version_id})).rows;
 const {batch}=await service.batch();
 const members=(await service.db.query('SELECT account_id,snapshot FROM members WHERE batch_id=$1',[batch.id])).rows;
 requireValue(members.length===4&&members.every(m=>m.snapshot.monthly_research&&m.snapshot.category_research),'Weekly cohort must use qualified scores and category briefs');
 const result={fixture:true,external_calls:false,monthly_reused:true,weight_change_model_calls:0,research_agent_calls:before,...scores,
  pain_briefs:briefs.map(b=>({category:b.industry_id,status:b.status,content:b.content})),weight_preview:{weights:changed.weights,rows:previewRows},weekly_batch_id:batch.id,weekly_selected:members.map(m=>m.account_id)};
 const folder=path.join(service.dataDir,'reports');await writeJson(path.join(folder,'monthly-research.json'),result);
 const lines=['# 월간 SMB 조사·점수 — 합성 데이터 검증','',`기간: ${scores.month} · 점수는 구매 확률이 아닙니다.`, '', '| 사업자 | 카테고리 | 점수 | 등급 | 근거 충족 | 적합 후보 | 연락 제외 |','|---|---|---:|---|---:|---|---|',...scores.rows.map(r=>`| ${r.name} | ${r.category} | ${r.score} | ${r.grade} | ${Math.round(r.evidence_coverage*100)}% | ${r.candidate?'예':r.needs_research?'추가 조사':'아니오'} | ${r.suppressed?'예':'아니오'} |`),'','## 카테고리별 Pain Point 가설','',...briefs.flatMap(b=>[...((b.content?.pain_points??[]).flatMap(p=>[`- **${b.industry_id} / ${p.title}**: ${p.hypothesis}`,`  - 확인 질문: ${p.validation_questions.join(' / ')}`,`  - 반증 조건: ${p.disconfirming_signals.join(' / ')}`]))])];
 await fs.writeFile(path.join(folder,'monthly-research.md'),lines.join('\n')+'\n');
 return {...result,report_file:path.join(folder,'monthly-research.md'),json_file:path.join(folder,'monthly-research.json')};
}

async function serve(service,env){
 const {createApp}=await import('../apps/portal/app.mjs');
 const port=Number(env.CAL_PORT??4318);requireValue(Number.isInteger(port)&&port>0&&port<=65535,'Invalid CAL_PORT');
 const app=createApp({service,mode:service.config.mode,adminToken:env.CAL_ADMIN_TOKEN,webhookSecret:env.RESEND_WEBHOOK_SECRET,publicBaseUrl:env.CAL_PUBLIC_BASE_URL??'http://127.0.0.1:'+port});
 const server=await new Promise((resolve,reject)=>{const listening=app.listen(port,'127.0.0.1',()=>resolve(listening));listening.on('error',reject);});
 print({listening:'http://127.0.0.1:'+port,mode:service.config.mode});
 await new Promise(resolve=>{const stop=()=>server.close(resolve);process.once('SIGINT',stop);process.once('SIGTERM',stop);});
}

async function worker(service,env,{once=false}={}){
 requireValue(service.config.mode==='fixture'||(process.platform==='darwin'&&process.arch==='arm64'&&env.CAL_DEPLOYMENT_ROLE==='mac_mini_production_worker'),'Production worker requires the configured Apple Silicon Mac role');
 const readinessResult=service.readiness();requireValue(readinessResult.ready,'Worker readiness: '+readinessResult.issues.join(', '));
 if(env.CAL_RUNTIME_ROOT)await writeJson(path.join(env.CAL_RUNTIME_ROOT,'state','worker-evidence.json'),{pid:process.pid,sha:env.CAL_RELEASE_SHA,release:env.CAL_RELEASE_PATH,startedAt:iso(new Date())});
 let stopping=false,lastReconcile=0;
 process.once('SIGTERM',()=>{stopping=true;});process.once('SIGINT',()=>{stopping=true;});
 do{
  try{
   const deploying=(await service.db.query("SELECT id FROM deployments WHERE phase NOT IN ('preparing','prepared','completed','aborted') LIMIT 1")).rows.length>0;
   if(!deploying){
    const gate=service.readiness();requireValue(gate.ready,'Worker readiness changed: '+gate.issues.join(', '));
    const command=await service.processCommand();if(command&&!command.deferred)print({command});
    if(Date.now()-lastReconcile>service.config.schedules.reconciliation_interval_minutes*60000){print({reconciled:await service.reconcile()});lastReconcile=Date.now();}
    const work=await service.drain({maxJobs:Math.max(1,service.config.runtime.worker_concurrency)});if(work.completed||work.dispatched)print({work});
   }
  }catch(error){console.error(safeError(error));if(once)throw error;}
  if(!once&&!stopping)await delay(2000);
 }while(!once&&!stopping);
}

export async function main(args=process.argv.slice(2),env=process.env){
 if(args[0]==='booklet-runs-prune'){
  const opt=options(args.slice(1)),dataDir=opt['data-dir']??env.CAL_DATA_DIR;
  requireValue(typeof dataDir==='string'&&dataDir.length>0,'booklet-runs-prune needs --data-dir or CAL_DATA_DIR');
  requireValue(opt.apply===undefined||opt.apply===true,'Use --apply without a value');
  print(await new FileRunRepository({dir:path.join(dataDir,'booklet-runs')}).pruneOld({apply:opt.apply===true}));
  return;
 }
 if(['pack-proposals','pack-approve'].includes(args[0])){
  const [command,...rest]=args,opt=options(rest);
  const dataDir=opt['data-dir']??env.CAL_DATA_DIR;
  requireValue(typeof dataDir==='string'&&dataDir.length>0,'Pack commands need --data-dir or CAL_DATA_DIR');
  if(command==='pack-proposals'){
   print({proposals:await new FilePackProposalRepository({dir:path.join(dataDir,'pack-proposals')}).list()});
   return;
  }
  requireValue(typeof opt['draft-id']==='string'&&Number.isInteger(Number(opt['expected-version']))&&typeof opt.note==='string','pack-approve needs --draft-id, --expected-version and --note');
  const reviewedWarnings=opt['reviewed-warnings']?JSON.parse(await fs.readFile(opt['reviewed-warnings'],'utf8')):[];
  const previewRunIds=typeof opt['preview-run-ids']==='string'?opt['preview-run-ids'].split(',').filter(Boolean):[];
  print(await approvePackDraft({root:fileURLToPath(new URL('../',import.meta.url)),dataDir,draftId:opt['draft-id'],expectedVersion:Number(opt['expected-version']),approvalNote:opt.note,reviewedWarnings,previewRunIds,confirmScenes:opt['confirm-scenes']===true,browserExecutable:env.CAL_BROWSER_EXECUTABLE}));
  return;
 }
 requireValue(Number(process.versions.node.split('.')[0])===24,'Node 24 is required (see .node-version)');
 if(env===process.env&&!env.VERCEL){try{process.loadEnvFile('.env');}catch(error){if(error.code!=='ENOENT')throw error;}}
 const [command='help',...rest]=args,opt=options(rest);
 if(command==='help'){print({commands:['verify-workflow --suite multi-industry','verify-monthly','research-monthly [--once]','research-scores [--month YYYY-MM] [--category ID] [--min-score N] [--version-id ID]','research-briefs [--month YYYY-MM]','research-rescore --policy PATH [--month YYYY-MM] [--preview] [--once]','workflow [--once]','run-once','worker [--once]','status','trace [--batch-id ID]','metrics','calibration-list','calibration-approve --message-id ID [--note TEXT]','calibration-reject --message-id ID --reason TEXT','outcome --account-id ID --status STATUS [--batch-id ID] [--note TEXT] [--event-id ID]','pack-proposals --data-dir PATH','pack-approve --data-dir PATH --draft-id ID --expected-version N --note TEXT --confirm-scenes --preview-run-ids ID[,ID] [--reviewed-warnings PATH]','booklet-runs-prune --data-dir PATH [--apply]','pause','resume','migrate','init','discover','reconcile','feedback','report','check','serve (optional preview)'],options:['--config PATH','--release PATH','--accounts PATH','--data-dir PATH'],default:'Headless SMB agent workflow. Git updates are separate operator commands.'});return;}
 if(command==='migrate'){
  requireValue(env.DATABASE_URL,'DATABASE_URL is required for explicit PostgreSQL migration');
  const db=await openDatabase({mode:'live',url:env.DATABASE_URL});try{await migrate(db);print({migrated:true});}finally{await db.close();}return;
 }
 if(['readiness','check'].includes(command)&&opt.config){
  const config=await readConfig(opt.config);let release;
  if(opt.release??env.CAL_RELEASE_FILE)release=JSON.parse(await fs.readFile(opt.release??env.CAL_RELEASE_FILE,'utf8'));
  const result=readiness(config,env,{release});print(result);if(!result.ready)process.exitCode=1;return;
 }
 const fixture=['fixture','verify-workflow','verify-monthly'].includes(command);
 const suite=opt.suite??(command==='verify-monthly'?'monthly-research':command==='verify-workflow'?'multi-industry':env.CAL_FIXTURE_SUITE);
 requireValue(suite===undefined||['legacy','multi-industry','monthly-research'].includes(suite),'Unknown fixture suite');
 const effective=fixture?{...env,CAL_MODE:'fixture',CAL_FIXTURE_SUITE:command==='fixture'?'legacy':suite,CAL_PUBLIC_BASE_URL:env.CAL_PUBLIC_BASE_URL||'http://127.0.0.1:'+String(env.CAL_PORT??4318)}:{...env,...(suite?{CAL_FIXTURE_SUITE:suite}:{})};
 const service=await createServiceFromEnv({env:effective,configPath:opt.config,releasePath:opt.release,accountsPath:opt.accounts,dataDir:opt['data-dir']??(command==='verify-monthly'?'runtime/research':command==='verify-workflow'?(env.CAL_DATA_DIR||'runtime/workflow'):undefined),initialize:command==='init'});
 try{
  if(command==='verify-monthly')print(await runMonthlyFixture(service));
  else if(command==='verify-workflow')print(await runWorkflowFixture(service));
  else if(command==='fixture')print(await runFixture(service));
  else if(command==='serve')await serve(service,effective);
  else if(command==='worker')await worker(service,effective,{once:opt.once===true});
  else if(command==='init')print({initialized:true,campaign:service.config.campaign_id,readiness:service.readiness()});
  else if(command==='report'){const report=await service.report();await writeJson(path.join(service.dataDir,'latest-report.json'),report);print(report);}
  else if(['readiness','check'].includes(command)){const result=service.readiness();print(result);if(!result.ready)process.exitCode=1;}
  else if(command==='status')print(await service.status());
  else if(command==='trace')print(await service.trace({batchId:opt['batch-id']}));
  else if(['metrics','calibration-list'].includes(command))print(await service.command(command));
  else if(['calibration-approve','calibration-reject'].includes(command))print(await service.command(command,{message_id:opt['message-id'],note:opt.note,reason:opt.reason}));
  else if(command==='outcome'){
   requireValue(typeof opt['account-id']==='string'&&typeof opt.status==='string','outcome needs --account-id and --status');
   print(await service.command(command,{account_id:opt['account-id'],batch_id:opt['batch-id'],status:opt.status,note:opt.note,event_id:opt['event-id']}));
  }
  else if(command==='research-scores')print(scoreSummary(await service.monthly.scores({period:opt.month,industry:opt.category,minScore:Number(opt['min-score']??0),limit:Number(opt.limit??1000),versionId:opt['version-id']})));
  else if(command==='research-briefs')print(await service.monthly.briefs({period:opt.month}));
  else if(command==='research-monthly'&&opt.once===true)print(await service.monthly.run());
  else if(command==='research-rescore'){
   const input={period:opt.month,preview:opt.preview===true,...(opt.policy?{policy:JSON.parse(await fs.readFile(opt.policy,'utf8'))}:{})};
   if(opt.once===true||service.config.mode==='fixture')print(await service.monthly.rescore(input));else print(await service.command(command,input));
  }
  else if(['pause','resume'].includes(command))print(await service.command(command,{scope:opt.scope??service.config.campaign_id}));
  else if(command==='run-once'){
   const processed=await service.processCommand();const reconciled=await service.reconcile();const run=await service.drain({maxJobs:Number(opt['max-jobs']??1000)});print({processed,reconciled,run});
  }
  else if(command==='workflow'&&opt.once===true){if(!service.config.monthly_research?.enabled)await service.discover();const batch=await service.batch({period:opt.period});print({batch,run:await service.drain({maxJobs:Number(opt['max-jobs']??1000)})});}
  else if(['workflow','batch','discover','research-monthly','reconcile','feedback'].includes(command))print(await service.command(command,{request_id:opt['request-id']??undefined,period:opt.period??undefined}));
  else throw new Error('Unknown command: '+command);
 }finally{await service.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(safeError(error));process.exitCode=1;});
