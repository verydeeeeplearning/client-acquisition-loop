import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { createServiceFromEnv } from '../../packages/runtime/bootstrap.mjs';
import { runFixture } from '../../scripts/cli.mjs';
import { createApp } from '../../apps/portal/app.mjs';

const fixedNow=new Date('2026-09-22T03:00:00.000Z');
const row=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];

test('complete fixture loop serves real portal, immutable decks, telemetry and suppression through HTTP', {timeout:180000}, async()=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'cal-loop-browser-'));
  const screenshotDir=path.resolve('runtime/qa');await fs.mkdir(screenshotDir,{recursive:true});
  let app,service,browser;
  // Reserve the real listening socket before rendering so every PDF/HTML link
  // points at the exact origin used by this integration test.
  const server=createServer((req,res)=>app ? app(req,res) : (res.writeHead(503),res.end()));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    service=await createServiceFromEnv({env:{CAL_MODE:'fixture',CAL_PUBLIC_BASE_URL:base},dataDir,inMemory:true,clock:()=>fixedNow});
    app=createApp({service,mode:'fixture',publicBaseUrl:base});
    let result;
    try {result=await runFixture(service);}catch(error) {const held=(await service.db.query("SELECT stage,status,error FROM jobs WHERE status IN ('held','failed','retry_wait')")).rows;throw new Error(`${error.message}; held jobs: ${JSON.stringify(held)}`,{cause:error});}
    assert.equal(result.external_calls,false);assert.equal(result.selected,2);assert.equal(result.packs,2);assert.equal(result.simulated_accepted,2);assert.equal(result.batch_reused,true);assert.equal(result.reply_deduplicated,true);
    assert.equal(Number((await row(service.db,"SELECT count(*) n FROM inbound_events WHERE provider='portal' AND type LIKE 'demo%'")).n),0,'internal rendering QA must not create customer telemetry');
    const packs=(await service.db.query('SELECT * FROM packs ORDER BY id')).rows;
    assert.equal(packs.length,2);assert.ok(packs.every(pack=>pack.status==='published'&&pack.manifest.qa.passed));
    assert.equal(packs.filter(pack=>pack.manifest.catalogue_reused).length,1);
    const catalogueDigests=packs.map(pack=>pack.manifest.files.find(file=>file.name==='catalogue.pdf').sha256);assert.equal(catalogueDigests[0],catalogueDigests[1]);
    const sent=(await service.db.query('SELECT * FROM outbound_messages WHERE touch=1 ORDER BY account_id')).rows;
    assert.ok(sent.every(message=>message.status==='accepted'&&message.simulated));
    assert.equal((await row(service.db,'SELECT reply_paused FROM accounts WHERE id=$1',[sent[0].account_id])).reply_paused,true);
    assert.equal((await row(service.db,'SELECT suppressed FROM accounts WHERE id=$1',[sent[1].account_id])).suppressed,true);

    browser=await chromium.launch({headless:true,...(process.env.CAL_BROWSER_EXECUTABLE?{executablePath:process.env.CAL_BROWSER_EXECUTABLE}:{})});
    const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const outside=[];await page.route('**/*',route=>{const url=new URL(route.request().url());if(['http:','https:'].includes(url.protocol)&&url.origin!==base){outside.push(url.href);return route.abort();}return route.continue();});
    assert.equal((await page.goto(base)).status(),200);
    assert.match(await page.textContent('h1'),/이번 주의 고객 확보 흐름/);
    assert.equal(await page.locator('#members a').count(),2);
    assert.match(await page.textContent('main'),/가상 데이터 검증 모드/);
    await page.screenshot({path:path.join(screenshotDir,'dashboard.png'),fullPage:true});
    for(const [label,active] of [['전체 발송 중지',true],['전체 발송 재개',false]]) {
      const [navigation]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),page.getByRole('button',{name:label,exact:true}).click()]);
      assert.equal(navigation.status(),200,`${label} form must complete with the dashboard`);
      assert.equal((await row(service.db,"SELECT value FROM controls WHERE key='pause:global'")).value.active,active);
    }
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'mobile dashboard must fit');
    await page.setViewportSize({width:1440,height:1000});
    await Promise.all([page.waitForURL('**/p/*'),page.locator('#members a').first().click()]);
    const packUrl=page.url();const token=new URL(packUrl).pathname.split('/').pop();
    assert.match(await page.textContent('h1'),/업무 제안과 체험/);
    for(const [file,count] of [['summary.pdf',3],['catalogue.pdf',10]]) {
      const [download]=await Promise.all([page.waitForEvent('download'),page.locator(`a[download][href$="/${file}"]`).click()]);
      const bytes=await fs.readFile(await download.path());assert.equal(bytes.subarray(0,4).toString(),'%PDF');
      assert.equal((bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,count);
      assert.ok(bytes.toString('latin1').includes('/Subtype /Link'));
      if(file==='summary.pdf')assert.ok(bytes.toString('latin1').includes(base),'PDF links must target the live integration origin');
      if(file==='catalogue.pdf')assert.ok(bytes.toString('latin1').includes(`${base}/materials/${encodeURIComponent(packs[0].material_id)}/demo`),'common catalogue PDF must contain its real public demo URL');
    }
    await Promise.all([page.waitForURL('**/summary'),page.getByRole('link',{name:'제안서 읽기',exact:true}).click()]);
    await page.locator('.sheet').first().waitFor();
    assert.equal(await page.locator('.sheet').count(),3);
    await page.getByRole('link',{name:'03 직접 체험',exact:true}).click();assert.equal(new URL(page.url()).hash,'#page-3');
    await Promise.all([page.waitForURL('**/catalogue'),page.getByRole('navigation',{name:'자료 메뉴'}).getByRole('link',{name:'카탈로그',exact:true}).click()]);
    await page.locator('.sheet').first().waitFor();
    assert.equal(await page.locator('.sheet').count(),10);
    await page.getByRole('navigation',{name:'카탈로그 페이지'}).getByRole('link',{name:'10',exact:true}).click();assert.equal(new URL(page.url()).hash,'#page-10');
    const commonUrl=`${base}/materials/${encodeURIComponent(packs[0].material_id)}/demo`;
    await Promise.all([page.waitForURL(commonUrl),page.getByRole('link',{name:'공통 업무 데모 체험',exact:true}).click()]);
    await page.locator('#prepare').waitFor();
    assert.doesNotMatch(await page.textContent('body'),/가상 알파인|가상 하버|맞춤 요약/);
    await page.click('#prepare');await page.click('#complete');assert.match(await page.textContent('#status'),/가상 처리 완료/);await page.click('#reset');
    assert.equal(Number((await row(service.db,"SELECT count(*) n FROM inbound_events WHERE provider='portal' AND type LIKE 'demo%'")).n),0,'anonymous common demo must not enter customer telemetry');
    await Promise.all([page.waitForURL(`**/materials/*/catalogue`),page.getByRole('navigation',{name:'자료 메뉴'}).getByRole('link',{name:'자료 홈',exact:true}).click()]);
    await page.locator('.sheet').first().waitFor();assert.equal(await page.locator('.sheet').count(),10);

    await page.goto(`${packUrl}/demo?qa=1`);await page.click('#prepare');await page.click('#complete');await page.click('#reset');
    assert.equal(Number((await row(service.db,"SELECT count(*) n FROM inbound_events WHERE provider='portal' AND type LIKE 'demo%'")).n),0);
    const eventResponse=()=>page.waitForResponse(response=>response.url()===`${packUrl}/events`&&response.request().method()==='POST');
    const [start]=await Promise.all([eventResponse(),page.goto(`${packUrl}/demo`)]);assert.equal(start.status(),202);
    await page.selectOption('#member','1');await page.click('#prepare');assert.match(await page.textContent('#draft'),/가상 회원 B/);
    const [complete]=await Promise.all([eventResponse(),page.click('#complete')]);assert.equal(complete.status(),202);assert.match(await page.textContent('#status'),/가상 처리 완료/);
    await page.screenshot({path:path.join(screenshotDir,'demo.png'),fullPage:true});
    const [reset]=await Promise.all([eventResponse(),page.click('#reset')]);assert.equal(reset.status(),202);assert.equal(await page.textContent('#status'),'대기');
    const telemetry=(await service.db.query("SELECT * FROM inbound_events WHERE provider='portal' AND type LIKE 'demo%'")).rows;
    assert.equal(telemetry.length,3);assert.deepEqual(telemetry.map(event=>event.type).sort(),['demo_completed','demo_reset','demo_started']);
    const publicPack=await service.getPublicPack(token);
    assert.ok(telemetry.every(event=>event.data.pack_id===publicPack.pack.id&&event.account_id===publicPack.pack.manifest.account_id&&event.data.synthetic_demo===true));
    const completion=telemetry.find(event=>event.type==='demo_completed');
    const retry=await page.request.post(`${packUrl}/events`,{headers:{Origin:base},data:{event:completion.type,event_id:completion.provider_event_id}});assert.equal(retry.status(),202);
    assert.equal(Number((await row(service.db,"SELECT count(*) n FROM inbound_events WHERE provider='portal' AND type LIKE 'demo%'")).n),3,'same telemetry event ID must deduplicate');
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'mobile demo must fit');

    // A GET from a link checker never opts an account out; the explicit form does.
    const target=sent[0];assert.equal((await row(service.db,'SELECT suppressed FROM accounts WHERE id=$1',[target.account_id])).suppressed,false);
    await page.goto(`${base}/unsubscribe/${target.optout_token}`);
    assert.equal((await row(service.db,'SELECT suppressed FROM accounts WHERE id=$1',[target.account_id])).suppressed,false);
    const [optoutResponse]=await Promise.all([page.waitForResponse(response=>response.request().method()==='POST'&&response.url()===`${base}/unsubscribe/${target.optout_token}`),page.getByRole('button',{name:'수신 중지',exact:true}).click()]);
    assert.equal(optoutResponse.status(),200,`${await optoutResponse.text()} (browser Origin: ${optoutResponse.request().headers().origin})`);
    await page.getByRole('heading',{name:'수신 중지 완료',exact:true}).waitFor();
    assert.equal((await row(service.db,'SELECT suppressed FROM accounts WHERE id=$1',[target.account_id])).suppressed,true);
    const repeat=await service.batch();assert.equal(repeat.reused,true);assert.equal(repeat.batch.id,result.batch_id ?? (await row(service.db,'SELECT id FROM batches ORDER BY created_at LIMIT 1')).id);
    const next=await service.batch({period:new Date('2026-09-28T00:00:00Z')});
    assert.equal(Number((await row(service.db,'SELECT count(*) n FROM members WHERE batch_id=$1',[next.batch.id])).n),0);
    await service.drain();assert.equal(Number((await row(service.db,"SELECT count(*) n FROM outbound_messages WHERE status='accepted'")).n),2,'reply/suppression must prevent later contacts');
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  }finally {
    if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));if(service)await service.close();await fs.rm(dataDir,{recursive:true,force:true});
  }
});
