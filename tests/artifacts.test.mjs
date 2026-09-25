import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validatePack,createPack } from '../packages/artifacts/index.mjs';
import { renderDashboard,renderPackLanding } from '../apps/portal/views.mjs';
import { cardsForIndustry, MESSAGE_AREAS } from '../packages/industries/messaging.mjs';
const scenario={id:'followup',title:'PT 체험 후속 관리',pain:'후속 확인이 담당자마다 달라질 가능성',feature_ids:['followup'],steps:['대상 선택','처리 확인']};
const fixture=()=>({account:{id:'account-a',name:'가상 피트니스 본사',industry_id:'fitness',facts:[{id:'fact-a',text:'공개 사이트에 PT 프로그램이 소개되어 있습니다.',source_url:'https://example.com/program',as_of_date:'2026-09-01'}]},release:{id:'release-1',title:'지점 업무 지원',fixture_only:true,approved_at:'2026-09-01',material:{id:'material-1'},features:[{id:'followup',title:'후속 초안',description:'가상 대상에 대한 후속 안내 초안을 준비합니다.',status:'released'}],scenarios:[scenario],industry_packs:{fitness:{feature_ids:['followup'],scenario_ids:['followup']}}},scenario,plan:{headline:'체험 이후의 다음 행동을 연결합니다',context:'후속 확인 업무를 한 흐름으로 정리할 수 있을지 검토합니다.',call_to_action:'가상 데이터로 후속 업무를 확인하세요.',scenario_id:'followup',fact_ids:['fact-a']},packId:'pack-1',token:'abcdefgh12345678',baseUrl:'http://127.0.0.1:4100'});

test('pack validates identity, release, public facts, industry and approved feature claims',()=>{
  assert.equal(validatePack(fixture()),true);
  for(const mutate of [x=>x.plan.fact_ids=['missing'],x=>x.plan.scenario_id='wrong',x=>x.scenario={...x.scenario,title:'invented'},x=>x.release.features[0].status='unavailable',x=>x.account.industry_id='unknown',x=>x.plan.headline='성과 보장 100%',x=>x.plan.context='<script>bad()</script>',x=>x.plan.extra_feature='invented',x=>x.account.facts[0].source_url='javascript:alert(1)',x=>x.token='../traversal',x=>x.release.approved_at=null]) {
    const input=structuredClone(fixture());mutate(input);assert.throws(()=>validatePack(input),{code:'INVALID_PACK'});
  }
});

test('non-fixture publication rejects implicit legacy data and unknown templates',()=>{
  const input=structuredClone(fixture());input.release.fixture_only=false;
  assert.throws(()=>validatePack(input),/Unknown demo template/);
  input.scenario.demo_template='arbitrary-script';input.release.scenarios=[input.scenario];
  assert.throws(()=>validatePack(input),/Unknown demo template/);
});

test('createPack emits only public files and stable reusable catalogue',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'cal-artifact-'));
  try {
    const first=await createPack({...fixture(),outputDir:path.join(dir,'one')});
    const secondInput=fixture();secondInput.account.name='다른 가상 본사';secondInput.account.id='account-b';secondInput.token='another1234567890';
    const second=await createPack({...secondInput,outputDir:path.join(dir,'two')});
    assert.equal(first.catalogueHtml,second.catalogueHtml);
    assert.equal(first.commonDemoHtml,second.commonDemoHtml);
    assert.doesNotMatch(first.commonDemoHtml,/가상 피트니스 본사|다른 가상 본사|abcdefgh12345678|another1234567890|맞춤 요약|fetch\(/);
    assert.match(first.catalogueHtml,/http:\/\/127\.0\.0\.1:4100\/materials\/material-1\/demo/);
    assert.equal((first.summaryHtml.match(/class="sheet"/g)||[]).length,3);
    assert.equal((first.catalogueHtml.match(/class="sheet"/g)||[]).length,10);
    assert.deepEqual(first.manifest.files.map(f=>f.name),['summary.html','catalogue.html','demo.html','common-demo.html','FONT-LICENSE.txt']);
    assert.ok(first.manifest.files.every(f=>!('path' in f)&&/^[a-f0-9]{64}$/.test(f.sha256)));
    assert.match(first.summaryHtml,/data:font\/woff2;base64/);
    assert.match(first.demoHtml,/가상 데이터 · 고객 구축 사례 아님/);
    assert.doesNotMatch(first.catalogueHtml,/abcdefgh12345678|가상 피트니스 본사/);
    assert.equal(await readFile(first.files[0].path,'utf8'),first.summaryHtml);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('category proposal presents three distinct questions but one supported application',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'cal-category-artifact-'));
  try {
    const input=fixture();
    input.scenario={...input.scenario,pain_area:'customer_care'};
    input.release.features.push({id:'later',title:'미구현 예약 자동화',description:'별도 구축이 필요합니다.',status:'custom_build'});
    input.scenario.feature_ids=[...input.scenario.feature_ids,'later'];
    input.release.industry_packs.fitness.feature_ids.push('later');
    input.release.scenarios=[input.scenario];
    const result=await createPack({...input,proposalFormat:'category-v1',outputDir:dir});
    assert.equal(result.manifest.proposal_format,'category-v1');
    assert.equal(result.manifest.summary_pages,6);
    assert.equal((result.summaryHtml.match(/class="sheet"/g)||[]).length,6);
    assert.deepEqual([...result.summaryHtml.matchAll(/class="category-area" data-pain-area="([^"]+)"/g)].map(match=>match[1]),MESSAGE_AREAS);
    assert.equal((result.summaryHtml.match(/data-support="active"/g)||[]).length,1);
    assert.equal((result.summaryHtml.match(/data-support="validation-only"/g)||[]).length,2);
    for(const card of cardsForIndustry('fitness'))assert.ok(result.summaryHtml.includes(card.question));
    assert.match(result.summaryHtml,/이 자료에서는 해당 영역의 제공 여부를 판단하거나 데모하지 않습니다/);
    assert.match(result.demoHtml,/한 시나리오만 승인된 범위의 가상 데이터로 체험합니다/);
    assert.match(result.demoHtml,/이 데모의 범위 밖 · 제품 지원 여부 확인 필요/);
    assert.doesNotMatch(result.demoHtml,/미구현 예약 자동화/);
    assert.match(result.catalogueHtml,/미구현 예약 자동화/);
    assert.match(result.summaryHtml,/body:has\(\.category-deck\)/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('category proposal rejects unsupported active scenarios and can keep Orchard analysis private',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'cal-category-private-'));
  try {
    const input=fixture();
    input.scenario={...input.scenario,pain_area:'customer_care'};
    input.release.scenarios=[input.scenario];
    const orchard={qa:{passed:true},commit:'fixture',model_calls:1,files:[{name:'proposal.html',kind:'proposal',mime:'text/html; charset=utf-8',body:Buffer.from('<html></html>')},{name:'proposal.pdf',kind:'proposal_pdf',mime:'application/pdf',body:Buffer.from('%PDF')} ]};
    const result=await createPack({...input,proposalFormat:'category-v1',publishLegacyOrchard:false,orchard,outputDir:dir});
    assert.ok(result.manifest.proposal_harness.qa_passed);
    assert.equal(result.manifest.proposal_harness.published,false);
    assert.equal(result.manifest.files.some(file=>file.name.startsWith('proposal.')),false);
    assert.equal(result.manifest.routes.proposal,undefined);
    const wrong=structuredClone(input);wrong.scenario.pain_area='unknown';wrong.release.scenarios=[wrong.scenario];
    assert.throws(()=>validatePack({...wrong,proposalFormat:'category-v1'}),/Unknown scenario pain area|three industry pain areas/);
    const custom=structuredClone(input);custom.release.features[0].status='custom_build';
    assert.throws(()=>validatePack({...custom,proposalFormat:'category-v1'}),/released or configurable feature/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('portal renders escaped statuses, public navigation and empty states',()=>{
  const dashboard=renderDashboard({members:[{account_name:'<script>bad</script>',status:'held',reason:'QA 확인'}]});
  assert.match(dashboard,/보류/);assert.match(dashboard,/&lt;script&gt;/);assert.doesNotMatch(dashboard,/<script>bad/);
  assert.match(renderDashboard(),/생성된 배치가 없습니다/);
  const landing=renderPackLanding({account:{name:'시험 본사'},pack:{token:'safe-token',manifest:{fixture_only:true,files:[{name:'summary.pdf',mime:'application/pdf'}]}}});
  assert.match(landing,/\/p\/safe-token\/demo/);assert.match(landing,/summary.pdf/);assert.match(landing,/개발 검증용/);
  const categoryLanding=renderPackLanding({account:{name:'시험 본사'},pack:{token:'safe-token',manifest:{summary_pages:6,files:[{name:'summary.pdf',mime:'application/pdf'}]}}});
  assert.match(categoryLanding,/업종별 맞춤 제안/);assert.match(categoryLanding,/6장 업종별 맞춤 제안 PDF/);
});

test('catalogue cache atomically reuses concurrent outputs and rejects corrupted immutable entries',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'cal-catalogue-'));
  try {
    const cache=path.join(dir,'cache');
    const [first,second]=await Promise.all(['one','two'].map(name=>createPack({...fixture(),outputDir:path.join(dir,name),catalogueCacheDir:cache})));
    assert.equal(first.catalogueHtml,second.catalogueHtml);
    assert.equal(first.commonDemoHtml,second.commonDemoHtml);
    assert.doesNotMatch(first.commonDemoHtml,/가상 피트니스 본사|다른 가상 본사|abcdefgh12345678|another1234567890|맞춤 요약|fetch\(/);
    assert.match(first.catalogueHtml,/http:\/\/127\.0\.0\.1:4100\/materials\/material-1\/demo/);
    assert.equal([first,second].filter(pack=>pack.manifest.catalogue_reused).length,1);
    const third=await createPack({...fixture(),outputDir:path.join(dir,'three'),catalogueCacheDir:cache});
    assert.equal(third.manifest.catalogue_reused,true);
    const moved=await createPack({...fixture(),baseUrl:'https://other.example.com',outputDir:path.join(dir,'other-origin'),catalogueCacheDir:cache});
    assert.notEqual(moved.manifest.catalogue_fingerprint,first.manifest.catalogue_fingerprint);
    assert.match(moved.catalogueHtml,/https:\/\/other\.example\.com\/materials\/material-1\/demo/);
    const changed=structuredClone(fixture());changed.release.features[0].description='수정된 승인 기능 설명입니다.';
    const fourth=await createPack({...changed,outputDir:path.join(dir,'four'),catalogueCacheDir:cache});
    assert.notEqual(fourth.manifest.catalogue_fingerprint,first.manifest.catalogue_fingerprint);
    assert.equal(fourth.manifest.catalogue_reused,false);
    await writeFile(path.join(cache,first.manifest.catalogue_fingerprint,'catalogue.html'),'corrupt');
    await assert.rejects(createPack({...fixture(),outputDir:path.join(dir,'five'),catalogueCacheDir:cache}),/Catalogue cache digest mismatch/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
