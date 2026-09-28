import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readMasterFiles, buildMaster, inspectMaster, loadMaster, usableMaster } from '../packages/master/index.mjs';
import { demoModel, checkDemo, demoHtml } from '../packages/booklet/demo.mjs';
import { createApp } from '../apps/portal/app.mjs';
import { master, seedBooklet } from './helpers/booklet-fixture.mjs';

const codes = result => result.errors.map(error => error.code);
const company = { name: '소담커피', is_fictional: true };
async function files() { return structuredClone((await readMasterFiles()).files); }
const asset = overrides => ({
  id: 'SA01', title: '본사 기준 배포 화면', feature_ids: ['HQ'], file: 'assets/screens/sa01-hq-standard.png', sha256: 'a'.repeat(64),
  capture: { repository: master.ledger.source.repository, commit: 'b'.repeat(40), captured_on: '2026-10-01', data: 'neutral_demo_data' },
  neutral_brand_check: { result: 'passed', checked_by: '테스트 사용자', checked_on: '2026-10-01' },
  approval: { status: 'draft' },
  ...overrides,
});

test('every card has a demo that follows its demo scene', () => {
  assert.equal(master.demos.length, master.cards.length);
  for (const card of master.cards) {
    const model = demoModel({ master, cardId: card.id, company });
    assert.deepEqual(model.steps.map(step => step.scene), card.demo_scene, card.id);
    assert.ok(model.steps.length >= 3 && model.steps.length <= 5, card.id);
    assert.deepEqual(checkDemo(model, { master }).errors, [], card.id);
  }
  assert.equal(demoModel({ master, cardId: 'B3', company }).steps.length, 5);
});

test('the first screen says 가상 체험 and every screen is an example screen', () => {
  const model = demoModel({ master, cardId: 'B3', company });
  assert.equal(model.labels.demo, '가상 체험');
  assert.ok(model.steps.every(step => step.screen && step.example_label === '예시 화면 · 가상 데이터'));
  assert.equal(model.company.fictional_label, '가상 고객사 예시');
  assert.match(model.intro, /^소담커피 본사가/);
  const html = demoHtml(model, { tokens: master.template.design_tokens });
  const firstScreen = html.slice(0, html.indexOf('<script'));
  for (const label of ['가상 체험', '예시 화면 · 가상 데이터', '가상 고객사 예시', '1 / 5']) assert.ok(firstScreen.includes(label), label);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, 'the demo loads nothing from other origins');
  const broken = structuredClone(model);
  broken.labels.demo = '체험';
  assert.ok(codes(checkDemo(broken, { master })).includes('DEMO_LABEL'));
});

test('demos show the company name only, never customer operational data', () => {
  const facts = [
    { id: 'F1', kind: 'store_name', value: '연남점', text: '소담커피 연남점 운영' },
    { id: 'F2', kind: 'recent_menu', value: '밤라떼', text: '가을 신메뉴 밤라떼 출시' },
    { id: 'F3', kind: 'region', value: '마포구', text: '마포구 매장' },
    { id: 'F4', kind: 'store_count', value: 32, text: '가맹점 32곳' },
  ];
  for (const card of master.cards) {
    const model = demoModel({ master, cardId: card.id, company, facts });
    const html = demoHtml(model, { tokens: master.template.design_tokens });
    for (const value of ['연남점', '밤라떼', '마포구']) assert.ok(!html.includes(value), `${card.id} shows ${value}`);
    assert.ok(html.includes('소담커피'), card.id);
    assert.deepEqual(checkDemo(model, { master, facts }).errors, [], card.id);
  }
  const leaked = demoModel({ master, cardId: 'B3', company, facts });
  leaked.steps[1].screen.rows[0].state = '연남점 사진 미등록';
  assert.ok(codes(checkDemo(leaked, { master, facts })).includes('CUSTOMER_DATA'));
  const named = demoModel({ master, cardId: 'B3', company });
  named.steps[3].screen.rows[0].label = '강남역점';
  assert.ok(codes(checkDemo(named, { master })).includes('DEMO_STORE_NAME'));
});

test('demo copy may use only the company name and product name slots', async () => {
  const input = await files();
  input.demos.cafe_restaurant.demos.find(item => item.card === 'B3').steps[0].screen.subtitle = '{신메뉴} 기준';
  assert.ok(codes(inspectMaster(input)).includes('DEMO_SLOT'));
  const reordered = await files();
  const steps = reordered.demos.cafe_restaurant.demos.find(item => item.card === 'B3').steps;
  [steps[0], steps[1]] = [steps[1], steps[0]];
  assert.ok(codes(inspectMaster(reordered)).includes('DEMO_SCENE_MISMATCH'));
  const short = await files();
  short.demos.cafe_restaurant.demos.find(item => item.card === 'A1').steps.pop();
  assert.ok(codes(inspectMaster(short)).includes('DEMO_SCENE_MISMATCH'));
  const phrase = await files();
  phrase.demos.cafe_restaurant.demos[0].steps[0].explain = 'AI가 알아서 단골을 찾습니다.';
  assert.ok(codes(inspectMaster(phrase)).includes('FORBIDDEN_PHRASE'));
});

test('the screen asset registry accepts only neutral recaptures of provided features', async () => {
  assert.deepEqual(codes(inspectMaster(await files())), [], 'registered repository captures satisfy the contract');
  const check = async mutate => { const input = await files(); input.screen_assets.assets = []; mutate(input); return codes(inspectMaster(input)); };
  assert.deepEqual(await check(input => { input.screen_assets.assets.push(asset()); }), []);
  assert.ok((await check(input => { const item = asset(); delete item.neutral_brand_check; input.screen_assets.assets.push(item); })).includes('SCHEMA'));
  assert.ok((await check(input => { input.screen_assets.assets.push(asset({ neutral_brand_check: { result: 'failed', checked_by: '테스트 사용자', checked_on: '2026-10-01' } })); })).includes('SCHEMA'));
  assert.ok((await check(input => { input.screen_assets.assets.push(asset({ capture: { ...asset().capture, commit: 'main' } })); })).includes('SCHEMA'));
  assert.ok((await check(input => { input.screen_assets.assets.push(asset({ feature_ids: ['N09'] })); })).includes('SCREEN_ASSET_FEATURE'));
  assert.ok((await check(input => { input.screen_assets.assets.push(asset({ feature_ids: ['Z99'] })); })).includes('UNKNOWN_FEATURE'));
  assert.ok((await check(input => { input.screen_assets.assets.push(asset({ capture: { ...asset().capture, repository: 'https://github.com/example/other' } })); })).includes('SCREEN_ASSET_SOURCE'));
  assert.ok((await check(input => { input.demos.cafe_restaurant.demos.find(item => item.card === 'B3').steps[0].asset = 'SA09'; })).includes('UNKNOWN_SCREEN_ASSET'));

  // A registered recapture replaces the example screen of the step that names it.
  const input = await files();
  input.screen_assets.assets = [];
  input.screen_assets.assets.push(asset());
  input.demos.cafe_restaurant.demos.find(item => item.card === 'B3').steps[0].asset = 'SA01';
  const withAsset = buildMaster(input);
  const model = demoModel({ master: withAsset, cardId: 'B3', company });
  assert.equal(model.steps[0].asset.file, 'assets/screens/sa01-hq-standard.png');
  assert.equal(model.steps[0].example_label, null);
  assert.equal(model.steps[1].asset, null);
  assert.deepEqual(usableMaster(withAsset, { mode: 'fixture' }).screen_assets.map(item => item.id), ['SA01']);
  assert.deepEqual((await loadMaster()).screen_assets, master.screen_assets, 'isolated fixtures do not modify the real registry');
});

test('the demo moves between steps, returns to the start and reports its events', async t => {
  const html = demoHtml(demoModel({ master, cardId: 'A1', company }), { tokens: master.template.design_tokens });
  const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const events = [];
  await page.route('https://demo.test/p/token-123/demo', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.route('https://demo.test/p/token-123/events', async route => { events.push(JSON.parse(route.request().postData()).event); await route.fulfill({ status: 202, contentType: 'application/json', body: '{"recorded":true}' }); });
  await page.goto('https://demo.test/p/token-123/demo');
  const progress = () => page.locator('[data-demo=progress]').innerText();
  assert.equal(await progress(), '1 / 4');
  assert.equal(await page.locator('[data-demo=previous]').isDisabled(), true);
  await page.locator('[data-demo=action]').click();
  assert.equal(await progress(), '2 / 4');
  await page.locator('[data-demo=previous]').click();
  assert.equal(await progress(), '1 / 4');
  for (let step = 0; step < 4; step++) await page.locator('[data-demo=action]').click();
  assert.equal(await page.locator('[data-demo=closing]').isVisible(), true);
  await page.locator('[data-demo=restart]').click();
  assert.equal(await progress(), '1 / 4');
  assert.match(await page.locator('[data-demo=screen]').innerText(), /방문 공백 단골/);
  await page.waitForTimeout(50);
  assert.deepEqual(events, ['demo_started', 'demo_completed', 'demo_reset']);
});

test('booklet packs publish the demo and the landing page links to it', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture' });
  await ctx.service.drain({ send: false });
  const pack = (await ctx.db.query('SELECT * FROM packs')).rows[0];
  assert.deepEqual(pack.manifest.files.map(file => file.name).filter(name => !name.startsWith('booklet-page')), ['booklet.pdf', 'demo.html', 'catalogue.pdf', 'catalogue.html']);
  assert.equal(pack.manifest.demo.card_id, 'B3');
  const app = createApp({ service: ctx.service, mode: 'fixture' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const url = `http://127.0.0.1:${server.address().port}/p/${pack.token}`;
  const landing = await (await fetch(url)).text();
  for (const link of ['/demo', '/files/booklet.pdf', '/files/booklet-page-01.png', '/catalogue']) assert.ok(landing.includes(link), link);
  assert.match(landing, /가상 고객사 예시/);
  const demo = await fetch(`${url}/demo`);
  assert.equal(demo.status, 200);
  const body = await demo.text();
  assert.match(body, /가상 체험/);
  assert.match(body, /소담커피/);
});
