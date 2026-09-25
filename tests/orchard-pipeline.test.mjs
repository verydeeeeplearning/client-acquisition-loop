import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {loadMonthlyResearchFixture} from '../packages/research/fixtures.mjs';
import {createServiceFromEnv} from '../packages/runtime/bootstrap.mjs';
import {createApp} from '../apps/portal/app.mjs';
import {generateOrchardProposal} from '../packages/artifacts/orchard.mjs';
import {createPack,qaPack} from '../packages/artifacts/index.mjs';

async function inputs(t){
 const root=await mkdtemp(path.join(tmpdir(),'cal-orchard-pipeline-'));
 t.after(async()=>{assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir())+path.sep));await fs.rm(root,{recursive:true,force:true});});
 const {release,accounts}=await loadMonthlyResearchFixture();
 const account=accounts.find(a=>a.id==='smb-education');
 const scenario=release.scenarios.find(s=>s.id==='education-workflow');
 const plan={headline:'수강 상담 검토 제안',context:'수강 상담의 실제 처리 흐름을 함께 확인합니다.',call_to_action:'가상 업무 확인',scenario_id:scenario.id,fact_ids:[account.facts[0].id]};
 return {root,account,release,scenario,plan};
}

test('original Orchard renderer and QA enter the customer pack; private evidence is excluded',async t=>{
 const {root,account,release,scenario,plan}=await inputs(t),directory=path.join(root,'private-orchard');
 const orchard=await generateOrchardProposal({account,release,scenario,plan,outputDir:directory,mode:'fixture'});
 assert.equal(orchard.qa.passed,true);
 assert.equal(orchard.model_calls,0);
 assert.match((await fs.readFile(path.join(directory,'proposal.html'),'utf8')),/Orchardlabs/);
 assert.equal((await fs.readFile(path.join(directory,'proposal.pdf'))).toString('latin1').match(/\/Type\s*\/Page\b/g).length,4);
 const repeated=await generateOrchardProposal({account,release,scenario,plan,outputDir:directory,mode:'fixture'});
 assert.equal(repeated.reused,true);
 const packDir=path.join(root,'public-pack');
 const pack=await createPack({account,release,scenario,plan,packId:'pack-orchard-test',token:'orchard-token12345678',baseUrl:'http://127.0.0.1:4318',outputDir:packDir,renderPdf:true,orchard});
 assert.equal((await qaPack({outputDir:packDir})).passed,true);
 assert.deepEqual(pack.manifest.files.filter(f=>f.name.startsWith('proposal.')).map(f=>f.name),['proposal.html','proposal.pdf']);
 assert.equal(pack.manifest.proposal_harness.repository_commit,'FIXTURE');
 assert.ok(!pack.manifest.files.some(f=>/repository|brand|evidence|api-usage|review|plan\.json/.test(f.name)));
 await assert.rejects(generateOrchardProposal({account:{...account,name:'changed'},release,scenario,plan,outputDir:directory,mode:'fixture'}),{code:'ORCHARD_INPUT_CHANGED'});
});

test('real Orchard path requires pinned product source and runs both collectors before planning',async t=>{
 const {root,account,release,scenario,plan}=await inputs(t);
 const directory=path.join(root,'real-orchard');
 const original=await generateOrchardProposal({account,release,scenario,plan,outputDir:path.join(root,'fixture-plan'),mode:'fixture'});
 assert.equal(original.qa.passed,true);
 const template=JSON.parse(await fs.readFile(path.join(root,'fixture-plan','plan.json'),'utf8'));
 await assert.rejects(generateOrchardProposal({account,release,scenario,plan,outputDir:directory,mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'}}),{code:'ORCHARD_REPOSITORY_REQUIRED'});
 const approved={...release,source_repository:{url:'https://github.com/example/product',commit:'a'.repeat(40)}};
 const calls=[];
 const websiteCollector=async()=>{calls.push('website');return {pages:[{id:'W1',url:account.website,title:account.name,colors:[]}],assets:[],warnings:[]};};
 const repositoryCollector=async()=>{calls.push('repository');return {commit:'a'.repeat(40),sources:[{id:'R1',url:'https://github.com/example/product/blob/'+'a'.repeat(40)+'/README.md',file:'README.md'}],coverage:{total:1,included:1,excluded:0}};};
 const planner=async()=>{calls.push('planner');return template;};
 const result=await generateOrchardProposal({account,release:approved,scenario,plan,outputDir:directory,mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'},maxAiCalls:2,websiteCollector,repositoryCollector,planner});
 assert.equal(result.qa.passed,true);assert.deepEqual(calls,['website','repository','planner']);
 assert.equal(result.commit,'a'.repeat(40));
 assert.equal((await generateOrchardProposal({account,release:approved,scenario,plan,outputDir:directory,mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'},websiteCollector,repositoryCollector,planner})).reused,true);
 assert.deepEqual(calls,['website','repository','planner']);
 const nextAccount={...account,id:'second-smb',name:'두 번째 합성 업체',website:'https://second.example.com/'};
 await generateOrchardProposal({account:nextAccount,release:approved,scenario,plan,outputDir:path.join(root,'second-orchard'),mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'},maxAiCalls:2,websiteCollector,repositoryCollector,planner});
 assert.deepEqual(calls,['website','repository','planner','website','repository','planner'],'a new customer must recollect the product repository and invoke the planner');
 const interrupted=path.join(root,'interrupted-orchard');
 const fails=async()=>{calls.push('unresolved-planner');throw new Error('Simulated ambiguous provider response');};
 await assert.rejects(generateOrchardProposal({account,release:approved,scenario,plan,outputDir:interrupted,mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'},maxAiCalls:2,websiteCollector,repositoryCollector,planner:fails}),/Simulated ambiguous provider response/);
 assert.equal(JSON.parse(await fs.readFile(path.join(interrupted,'status.json'),'utf8')).status,'call_unknown');
 await assert.rejects(generateOrchardProposal({account,release:approved,scenario,plan,outputDir:interrupted,mode:'dry_run',env:{OPENAI_API_KEY:'fixture-key',OPENAI_MODEL:'fixture-model'},maxAiCalls:2,websiteCollector,repositoryCollector,planner:fails}),{code:'ORCHARD_CALL_UNRESOLVED'});
 assert.equal(calls.filter(call=>call==='unresolved-planner').length,1);
});

test('monthly selection keeps original Orchard analysis private and publishes the six-page category proposal',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'cal-orchard-e2e-'));
 const service=await createServiceFromEnv({env:{CAL_MODE:'fixture',CAL_FIXTURE_SUITE:'monthly-research',CAL_PUBLIC_BASE_URL:'http://127.0.0.1:4318'},dataDir:root,inMemory:true,clock:()=>new Date('2026-09-22T03:00:00Z')});
 t.after(async()=>{await service.close();assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir())+path.sep));await fs.rm(root,{recursive:true,force:true});});
 service.config.audience.max_new_accounts_per_week=1;
 await service.monthly.run();
 const selected=await service.batch();
 await service.drain({maxJobs:1000});
 const members=(await service.db.query('SELECT * FROM members WHERE batch_id=$1',[selected.batch.id])).rows;
 assert.equal(members.length,1);assert.equal(members[0].status,'sent');
 const pack=(await service.db.query('SELECT * FROM packs WHERE member_id=$1',[members[0].id])).rows[0];
 assert.ok(pack.manifest.proposal_harness.qa_passed);
 assert.equal(pack.manifest.proposal_harness.published,false);
 assert.equal(pack.manifest.proposal_format,'category-v1');assert.equal(pack.manifest.summary_pages,6);
 assert.deepEqual(pack.manifest.files.filter(file=>file.name.startsWith('proposal.')).map(file=>file.name),[]);
 const summaryPdf=await service.getArtifact(pack.token,'summary.pdf');
 assert.equal((summaryPdf.body.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,6);
 assert.equal((await fs.readFile(path.join(root,'orchard-private',pack.id,'proposal.pdf'))).subarray(0,4).toString(),'%PDF');
 await assert.rejects(service.getArtifact(pack.token,'proposal.pdf'),{code:'NOT_FOUND'});
 await assert.rejects(service.getArtifact(pack.token,'repository.json'),{code:'NOT_FOUND'});
 await assert.rejects(service.getArtifact(pack.token,'plan.json'),{code:'NOT_FOUND'});
 const server=createApp({service,mode:'fixture'}).listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 t.after(async()=>new Promise(resolve=>server.close(resolve)));
 const origin=`http://127.0.0.1:${server.address().port}`;
 const landing=await fetch(`${origin}/p/${pack.token}`);
 assert.equal(landing.status,200);assert.doesNotMatch(await landing.text(),/Orchard 고객별 제안/);
 const proposal=await fetch(`${origin}/p/${pack.token}/summary`);
 assert.equal(proposal.status,200);assert.match(await proposal.text(),/data-pain-area="revenue_repeat"/);
 assert.equal((await fetch(`${origin}/p/${pack.token}/files/repository.json`)).status,404);
});
