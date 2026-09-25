import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readFile,rm,writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createPack,qaPack } from '../../packages/artifacts/index.mjs';
import { renderDashboard,renderPackLanding } from '../../apps/portal/views.mjs';
import { loadMultiIndustryFixture } from '../../packages/industries/fixtures.mjs';

test('category proposal renders six pages and one supported area across PDF and demo', {timeout:180000},async()=>{
 const {release,accounts}=await loadMultiIndustryFixture();
 const account=accounts[0];
 const scenario=release.scenarios.find(item=>release.industry_packs[account.industry_id].scenario_ids.includes(item.id));
 const outputDir=await mkdtemp(path.join(os.tmpdir(),'cal-category-browser-'));
 try {
  const pack=await createPack({account,release,scenario,plan:{headline:'다음 이용과 고객 응대를 함께 확인합니다',context:scenario.pain,call_to_action:'한 업무 장면을 확인하세요.',scenario_id:scenario.id,fact_ids:[account.facts[0].id]},packId:account.id,token:'category-'+account.id,baseUrl:'http://127.0.0.1:4100',outputDir,proposalFormat:'category-v1',renderPdf:true});
  assert.equal(pack.manifest.summary_pages,6);
  const qa=await qaPack({outputDir});assert.equal(qa.passed,true,qa.errors.join('\n'));
  const pdf=await readFile(path.join(outputDir,'summary.pdf'));
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,6);
  const browser=await chromium.launch({headless:true,...(process.env.CAL_BROWSER_EXECUTABLE?{executablePath:process.env.CAL_BROWSER_EXECUTABLE}:{})});
  try {
   const page=await browser.newPage();
   await page.goto(pathToFileURL(path.join(outputDir,'summary.html')).href);
   assert.equal(await page.locator('.category-area').count(),3);
   assert.equal(await page.locator('.category-area[data-support="active"]').count(),1);
   assert.equal(await page.locator('.category-area[data-support="validation-only"]').count(),2);
   assert.equal(await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(48, 59, 66)');
   await page.goto(pathToFileURL(path.join(outputDir,'demo.html')).href);
   assert.equal(await page.locator('[data-pain-area]').count(),3);
   await page.click('#prepare');await page.click('#complete');assert.equal(await page.textContent('#status'),scenario.demo_data.stages.completed);
  } finally {await browser.close();}
 } finally {await rm(outputDir,{recursive:true,force:true});}
});

test('approved material design changes reach computed style, copy and catalogue order', {timeout:180000},async()=>{
 const {release,accounts}=await loadMultiIndustryFixture();const account=accounts[0],scenario=release.scenarios[0];
 for(const variant of release.material.variants)Object.assign(release.material,variant.patch);
 release.material.scenario_order=release.scenarios.map(s=>s.id).reverse();
 const outputDir=await mkdtemp(path.join(os.tmpdir(),'cal-design-browser-'));
 const browser=await chromium.launch({headless:true,...(process.env.CAL_BROWSER_EXECUTABLE?{executablePath:process.env.CAL_BROWSER_EXECUTABLE}:{})});
 try {
 await createPack({account,release,scenario,plan:{headline:scenario.title,context:scenario.pain,call_to_action:'가상 업무를 확인하세요.',scenario_id:scenario.id,fact_ids:[account.facts[0].id]},packId:account.id,token:'synthetic-'+account.id,baseUrl:'http://127.0.0.1:4100',outputDir,renderPdf:true});
 const page=await browser.newPage();await page.goto(pathToFileURL(path.join(outputDir,'summary.html')).href);
 assert.equal(await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(37, 77, 121)');
 assert.equal(await page.locator('#page-1 .lead').textContent(),'다음 행동을 명확하게');
 assert.equal(await page.locator('#page-3 a.button').first().textContent(),'업무 흐름 직접 확인');
 await page.goto(pathToFileURL(path.join(outputDir,'catalogue.html')).href);
 assert.deepEqual(await page.locator('#page-2 article h3').allTextContents(),release.scenarios.map(s=>s.title).reverse());
 const qa=await qaPack({outputDir});assert.equal(qa.passed,true,qa.errors.join('\n'));
 }finally{await browser.close();await rm(outputDir,{recursive:true,force:true});}
});

test('Chromium exercises three template kinds across four SMB categories', {timeout:180000},async()=>{
 const {release,accounts}=await loadMultiIndustryFixture();
 const dir=await mkdtemp(path.join(os.tmpdir(),'cal-smb-browser-'));
 const browser=await chromium.launch({headless:true,...(process.env.CAL_BROWSER_EXECUTABLE?{executablePath:process.env.CAL_BROWSER_EXECUTABLE}:{})});
 try {const page=await browser.newPage();const templates=new Set();
 for(const account of accounts.slice(0,4)) {
 const scenario=release.scenarios.find(s=>release.industry_packs[account.industry_id].scenario_ids.includes(s.id));templates.add(scenario.demo_template);
 const outputDir=path.join(dir,account.id);
 const pack=await createPack({account,release,scenario,plan:{headline:scenario.title,context:scenario.pain,call_to_action:'가상 업무를 확인하세요.',scenario_id:scenario.id,fact_ids:[account.facts[0].id]},packId:account.id,token:'synthetic-'+account.id,baseUrl:'http://127.0.0.1:4100',outputDir});
 await page.goto(pathToFileURL(path.join(outputDir,'demo.html')).href);
 assert.doesNotMatch(await page.locator('body').innerText(),/PT|피트니스|가상 회원/);
 await page.setViewportSize({width:390,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 await page.selectOption('#member','1');await page.click('#prepare');assert.equal(await page.textContent('#draft'),scenario.demo_data.synthetic_records[1].draft);
 await page.selectOption('#member','2');assert.equal(await page.locator('#complete').isDisabled(),true);
 await page.click('#prepare');await page.click('#complete');assert.equal(await page.textContent('#status'),scenario.demo_data.stages.completed);
 await page.click('#reset');assert.equal(await page.textContent('#status'),scenario.demo_data.stages.initial);assert.equal(await page.locator('#activity li').count(),1);
 assert.doesNotMatch(pack.commonDemoHtml.slice(pack.commonDemoHtml.indexOf('<body>')),/예약 고객|단체 문의|수강 상담|방문 요청/);
 }
 assert.equal(templates.size,3);
 }finally{await browser.close();await rm(dir,{recursive:true,force:true});}
});

test('real Chromium verifies Korean decks, PDFs, mobile and demo state transitions', {timeout:180000}, async()=>{
  const dir=process.env.CAL_ARTIFACT_QA_DIR || await mkdtemp(path.join(os.tmpdir(),'cal-browser-'));
  await mkdir(dir,{recursive:true});
  try {
    const scenario={id:'pt-followup',title:'PT 체험 후속 관리',pain:'후속 담당자의 확인 누락 가능성',feature_ids:['draft'],steps:['선택','초안','완료']};
    const account={id:'synthetic-a',name:'가상 피트니스 본사',industry_id:'fitness',facts:[{id:'public-a',text:'공개 프로그램에 PT 체험이 안내되어 있습니다.',source_url:'https://example.com/pt',as_of_date:'2026-09-01'}]};
    const release={id:'fixture-r1',title:'지점 운영 지원',approved_at:'2026-09-01',fixture_only:true,material:{id:'fixture-m1'},features:[{id:'draft',title:'후속 초안',description:'가상 대상의 안내 초안을 준비하고 처리 상태를 확인합니다.',status:'released'}],scenarios:[scenario],industry_packs:{fitness:{feature_ids:['draft'],scenario_ids:['pt-followup']}}};
    const packInput={account,release,scenario,plan:{headline:'체험 다음의 행동을 놓치지 않도록',context:'후속 업무를 같은 흐름으로 확인할 수 있을지 검토합니다.',call_to_action:'직접 가상 대상의 처리 상태를 확인하세요.',scenario_id:scenario.id,fact_ids:['public-a']},packId:'test-pack',token:'testtoken12345678',baseUrl:'http://127.0.0.1:4100',outputDir:dir,renderPdf:true,catalogueCacheDir:path.join(dir,'catalogue-cache')};
    const pack=await createPack(packInput);
    const second=await createPack({...packInput,account:{...account,id:'synthetic-b',name:'다른 가상 본사'},packId:'second-pack',token:'secondtoken12345678',outputDir:path.join(dir,'second')});
    assert.equal(second.manifest.catalogue_reused,true);
    assert.equal(pack.manifest.catalogue_fingerprint,second.manifest.catalogue_fingerprint);
    assert.deepEqual(await readFile(path.join(dir,'catalogue.pdf')),await readFile(path.join(dir,'second','catalogue.pdf')));
    assert.equal(pack.catalogueHtml,second.catalogueHtml);
    const result=await qaPack({outputDir:dir});assert.equal(result.passed,true,result.errors.join('\n'));
    assert.equal((await readFile(path.join(dir,'summary.pdf'))).subarray(0,4).toString(),'%PDF');
    const browser=await chromium.launch({headless:true,...(process.env.CAL_BROWSER_EXECUTABLE ? {executablePath:process.env.CAL_BROWSER_EXECUTABLE} : {})});
    try {
      const page=await browser.newPage();
      for(const html of [renderDashboard({overview:{fixture_mode:true},batches:[{id:'weekly-1',status:'completed'}],members:[{account_name:account.name,status:'held',reason:'검사 필요'}],events:[{type:'pack.created',summary:'자료 준비'}]}),renderPackLanding({account,pack:{...pack.manifest,token:'testtoken12345678',manifest:pack.manifest}})]) {
        await page.setContent(html);for(const width of [1440,390]) {await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.ok(await page.locator('h1').isVisible());}
        const links=await page.locator('a').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')));assert.ok(links.length>=3);assert.ok(links.every(h=>h.startsWith('#')||h.startsWith('/p/')));
      }
      const events=[];
      const server=createServer(async(req,res)=>{
        if(req.url==='/p/testtoken12345678/events'&&req.method==='POST') {
          let body='';for await(const part of req)body+=part;
          events.push(JSON.parse(body));res.writeHead(204);res.end();
        } else {res.setHeader('content-type','text/html; charset=utf-8');res.end(pack.demoHtml);}
      });
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      try {
        const demoUrl=`http://127.0.0.1:${server.address().port}/p/testtoken12345678/demo`;
        const waitEvent=()=>page.waitForResponse(response=>response.url().endsWith('/events'));
        await Promise.all([waitEvent(),page.goto(demoUrl)]);
        assert.deepEqual(events.map(event=>event.event),['demo_started']);
        await page.click('#prepare');assert.equal(events.length,1);
        await Promise.all([waitEvent(),page.click('#complete')]);
        await Promise.all([waitEvent(),page.click('#reset')]);
        assert.deepEqual(events.map(event=>event.event),['demo_started','demo_completed','demo_reset']);
        assert.ok(events.every(event=>Object.keys(event).sort().join(',')==='event,event_id'&&/^[0-9a-f-]{36}$/.test(event.event_id)));
        assert.equal(new Set(events.map(event=>event.event_id)).size,3);
        // Count attempted POSTs in-page too, so a slow request cannot make the no-telemetry assertion pass.
        await page.addInitScript(()=>{window.telemetryAttempts=0;const original=window.fetch;window.fetch=(...args)=>{window.telemetryAttempts++;return original(...args);};});
        await page.goto(demoUrl+'?qa=1');await page.click('#prepare');await page.click('#complete');await page.click('#reset');
        assert.equal(await page.evaluate(()=>window.telemetryAttempts),0);assert.equal(events.length,3);
        await page.goto(pathToFileURL(path.join(dir,'demo.html')).href);await page.click('#prepare');await page.click('#complete');await page.click('#reset');
        assert.equal(await page.evaluate(()=>window.telemetryAttempts),0);
        // A failed event transport must not interrupt the actual demo workflow.
        await page.route('**/events',route=>route.abort());await page.goto(demoUrl);await page.click('#prepare');await page.click('#complete');
        assert.match(await page.textContent('#status'),/가상 처리 완료/);
      } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    } finally {await browser.close();}
    // QA must fail on a changed allowlisted file, not silently attest stale bytes.
    await writeFile(path.join(dir,'demo.html'),'tampered');const invalid=await qaPack({outputDir:dir});assert.equal(invalid.passed,false);assert.match(invalid.errors[0],/digest mismatch/);
    await writeFile(path.join(dir,'demo.html'),pack.demoHtml);
    await writeFile(path.join(dir,'qa','result.json'),JSON.stringify(result,null,2));
  } finally {if(!process.env.CAL_ARTIFACT_QA_DIR)await rm(dir,{recursive:true,force:true});}
});
