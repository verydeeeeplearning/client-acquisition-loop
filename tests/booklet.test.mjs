import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { loadMaster, readMasterFiles, buildMaster, inspectMaster, usableMaster } from '../packages/master/index.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { particle, resolve } from '../packages/booklet/text.mjs';
import { composeBookletIr, allowedCards } from '../packages/booklet/compose.mjs';
import { checkBookletIr } from '../packages/booklet/checks.mjs';
import { renderBooklet } from '../packages/booklet/render.mjs';
import { catalogueModel, checkCatalogue, renderCatalogue } from '../packages/booklet/catalogue.mjs';
import { hash } from '../packages/core/util.mjs';

const root = path.resolve(import.meta.dirname, '..');
const samples = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/samples.json'), 'utf8'));
const master = await loadMaster();
const codes = result => result.errors.map(error => error.code);
function sample(hero, overrides = {}) {
  const entry = samples.samples.find(item => item.hero === hero);
  const company = samples.companies.find(item => item.id === entry.company);
  return { master, mode: 'fixture', company: { ...company.company }, facts: structuredClone(company.facts), plan: { hero_card_id: hero, supporting_card_ids: entry.supporting, slots: structuredClone(company.slots), scene_adjustments: structuredClone(entry.scene_adjustments ?? []) }, ...overrides };
}
async function tempDir(t, name) {
  const directory = await mkdtemp(path.join(tmpdir(), `cal-${name}-`));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}
async function approvedFiles() {
  const { files } = await readMasterFiles();
  const input = structuredClone(files);
  const approve = item => { item.approval = { status: 'approved', approved_by: '테스트 사용자', approved_on: '2026-09-25' }; };
  for (const doc of [input.charter, input.segments, input.pilot, input.template]) approve(doc);
  input.ledger.features.forEach(approve);
  for (const doc of Object.values(input.cards)) doc.cards.forEach(approve);
  for (const doc of Object.values(input.booklets)) doc.booklets.forEach(approve);
  for (const doc of Object.values(input.demos)) doc.demos.forEach(approve);
  return input;
}

test('particles follow the final sound of Hangul, digits and Latin letters', () => {
  assert.equal(particle('소담커피', '이', '가'), '가');
  assert.equal(particle('신메뉴 기준', '을', '를'), '을');
  assert.equal(particle('재방문 하락', '과', '와'), '과');
  assert.equal(particle('SV 2명', '이', '가'), '이');
  assert.equal(particle('담당 SV', '이', '가'), '가');
  assert.equal(particle('7', '은', '는'), '은');
  assert.equal(particle('POS', '을', '를'), '를');
  assert.equal(particle('매장 1', '으로', '로'), '로');
  assert.equal(particle('서울', '으로', '로'), '로');
  assert.equal(particle('본점', '으로', '로'), '으로');
  assert.deepEqual(resolve({ text: '{상호}[이/가] 좋습니다', fallback: '좋습니다' }, key => (key === '상호' ? '소담커피' : undefined)), { value: '소담커피가 좋습니다', used_fallback: false });
  assert.deepEqual(resolve({ text: '{신메뉴} 기준', fallback: '신메뉴 기준' }, () => undefined), { value: '신메뉴 기준', used_fallback: true });
  assert.throws(() => resolve('{매장 수}곳', () => undefined), { code: 'SLOT_REQUIRED' });
});

test('booklet copy in master content is checked for slots, emphasis, topics and phrases', async () => {
  const cases = [
    ['EMPHASIS_NOT_IN_HEADLINE', f => { f.booklets.cafe_restaurant.booklets[0].cover.emphasis = '없는 강조'; }],
    ['EXAMPLE_VARIABLE_OUTSIDE_EXAMPLE', f => { f.booklets.cafe_restaurant.booklets[0].cover.support = '{예시 매장 수}개 매장을 봅니다.'; }],
    ['FALLBACK_SLOT', f => { f.booklets.cafe_restaurant.booklets[0].cover.support = { text: '{대표 메뉴} 손님을 찾습니다.', fallback: '{매장 수}개 매장의 손님을 찾습니다.' }; }],
    ['UNKNOWN_SLOT', f => { f.booklets.cafe_restaurant.booklets[0].cover.support = '{없는 칸} 손님을 찾습니다.'; }],
    ['FAQ_TOPICS', f => { f.booklets.cafe_restaurant.booklets[0].pilot.faq[1].topic = 'install'; }],
    ['EXAMPLE_NOTE', f => { f.booklets.cafe_restaurant.booklets[0].pain.example_note = '이런 일이 생깁니다.'; }],
    ['CATALOGUE_ONLY_PHRASE', f => { f.booklets.cafe_restaurant.booklets[0].supporting.result = '개발 예정 기능으로 확인합니다'; }],
    ['FORBIDDEN_PHRASE', f => { f.booklets.cafe_restaurant.booklets[0].supporting.change = 'AI가 알아서 안내합니다.'; }],
    ['UNKNOWN_CARD', f => { f.booklets.cafe_restaurant.booklets[0].card = 'A9'; }],
    ['VISUAL_BOUNDS', f => { f.booklets.cafe_restaurant.booklets.find(item => item.card === 'B2').supporting.mini.hits.push([9, 0]); }],
    ['DUPLICATE_ID', f => { f.booklets.cafe_restaurant.booklets.push(structuredClone(f.booklets.cafe_restaurant.booklets[0])); }],
  ];
  for (const [code, mutate] of cases) {
    const input = structuredClone((await readMasterFiles()).files);
    mutate(input);
    assert.ok(codes(inspectMaster(input)).includes(code), `${code}: ${JSON.stringify(inspectMaster(input).errors.slice(0, 3))}`);
  }
});

test('allowed cards follow role and size band, and production needs approved booklets', async () => {
  const ids = segment => allowedCards(master, segment).map(card => card.id);
  assert.deepEqual(ids({ industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters', size_band: 'S2' }), ['B1', 'B2', 'B3']);
  assert.deepEqual(ids({ industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters', size_band: 'S4' }), []);
  assert.deepEqual(ids({ industry_id: 'cafe_restaurant', entity_role: 'independent_business', size_band: 'U' }), ['A1', 'A2', 'A3']);
  assert.deepEqual(ids({ industry_id: 'cafe_restaurant', entity_role: 'franchisee', size_band: 'L1' }), ['C1', 'C2', 'C3']);
  assert.deepEqual(allowedCards(master, { industry_id: 'cafe_restaurant', entity_role: 'franchisee', size_band: 'L1' }, { mode: 'dry_run' }), []);
  const input = await approvedFiles();
  input.booklets.cafe_restaurant.booklets.find(item => item.card === 'B1').approval = { status: 'draft' };
  const partly = buildMaster(input);
  const usable = usableMaster(partly, { mode: 'live' });
  assert.deepEqual(usable.issues, []);
  assert.ok(usable.excluded.some(item => item.kind === 'booklet' && item.id === 'B1'));
  assert.deepEqual(allowedCards(partly, { industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters', size_band: 'S2' }, { mode: 'live' }).map(card => card.id), ['B2', 'B3']);
  assert.equal(masterRelease(partly, { mode: 'live' }).fixture_only, false);
});

test('all nine sample booklets compose deterministically and pass the checks', () => {
  for (const entry of samples.samples) {
    const context = sample(entry.hero);
    const ir = composeBookletIr(context);
    assert.equal(hash(ir), hash(composeBookletIr(sample(entry.hero))), `${entry.hero} is deterministic`);
    const result = checkBookletIr(ir, context);
    assert.deepEqual(result.errors, [], entry.hero);
    assert.equal(ir.pages.length, 6);
    assert.equal(ir.company.fictional_label, '가상 고객사 예시');
    assert.deepEqual(ir.planned_feature_ids, ir.features_used.filter(id => master.ledger.features.find(f => f.id === id).status === 'planned'));
  }
});

test('the B3 booklet reproduces the reviewed visual concept for the fictional brand', () => {
  const ir = composeBookletIr(sample('B3'));
  const [cover, pain, workflow, more, results, pilot] = ir.pages;
  assert.equal(cover.badge, '소담커피 · 매장 32곳');
  assert.deepEqual(cover.headline, ['신메뉴 기준은 한 번 배포하고,', '연락은 미적용 매장에만 합니다.']);
  assert.equal(cover.support, '32개 매장의 신메뉴 적용 상태를 한 화면에서 확인하는 방법을 정리했습니다.');
  assert.equal(cover.visual.title, "신메뉴 '밤라떼' 기준 적용 현황");
  assert.deepEqual(cover.visual.pending, [7, 19, 28]);
  assert.deepEqual(pain.headline, ['신메뉴를 공지한 뒤,', '인증 사진 32장을 일일이 대조합니다.']);
  assert.deepEqual(pain.timeline.map(step => [step.who, step.count]), [['본사 운영팀', '1'], ['SV 2명', '32'], ['손님 문의', '3']]);
  assert.equal(pain.timeline[2].what, '3개 매장에서 밤 토핑이 빠진 음료가 나갔다는 사실을 알게 됩니다.');
  assert.deepEqual(workflow.screen.stats.map(stat => stat.value), ['32/32', '29', '3']);
  assert.deepEqual(more.headline, ['재방문 하락과 반복 불만도', '같은 방식으로 관리합니다.']);
  assert.equal(more.loop_label, '신메뉴 기준을 포함한 세 가지 업무를 같은 운영 흐름으로 처리합니다.');
  assert.deepEqual(results.headline, ['8주 뒤, 세 가지 기록으로', '도입 효과를 판단합니다.']);
  assert.deepEqual(results.report.columns, ['항목', '직전 출시 기준선', '운영 6주 결과']);
  assert.deepEqual(pilot.scope, [{ label: '대상 매장', value: '3곳' }, { label: '기간', value: '8주' }, { label: '배포할 기준', value: '신메뉴와 주간 공지' }, { label: '비용 · 가맹점주 부담 없음', value: '무상' }]);
  assert.deepEqual(pilot.cta, ['20분 화면 시연에서 밤라떼 기준으로', '전체 흐름을 먼저 보여 드립니다.']);
  assert.equal(pilot.footer, '[발신 회사명] · [담당자 이름] · [연락처]');
  assert.deepEqual(ir.slots.map(slot => [slot.key, slot.source]), [['SV 인원', 'fact'], ['매장 수', 'fact'], ['상호', 'company_name'], ['신메뉴', 'fact']]);
});

test('missing evidence uses fallbacks and unsupported slots are refused', () => {
  const context = sample('B3');
  context.plan.slots = context.plan.slots.filter(slot => slot.slot === '매장 수');
  context.plan.scene_adjustments = [];
  const ir = composeBookletIr(context);
  assert.equal(ir.pages[0].visual.title, '신메뉴 기준 적용 현황');
  assert.equal(ir.pages[1].timeline[1].who, '담당 SV');
  assert.deepEqual(ir.pages[5].cta, ['20분 화면 시연에서 신메뉴 기준으로', '전체 흐름을 먼저 보여 드립니다.']);
  assert.deepEqual(checkBookletIr(ir, context).errors, []);
  const fabricated = sample('B3');
  fabricated.plan.slots[0].value = '45';
  assert.throws(() => composeBookletIr(fabricated), { code: 'SLOT_EVIDENCE' });
  const withoutCount = sample('B3');
  withoutCount.plan.slots = [];
  assert.throws(() => composeBookletIr(withoutCount), { code: 'SLOT_REQUIRED' });
});

test('card selection is limited to the segment and to three areas', () => {
  assert.throws(() => composeBookletIr(sample('B3', { plan: { hero_card_id: 'A1', supporting_card_ids: ['B1', 'B2'], slots: [] } })), { code: 'CARD_NOT_ALLOWED' });
  assert.throws(() => composeBookletIr(sample('B3', { plan: { hero_card_id: 'B3', supporting_card_ids: ['B3', 'B2'], slots: [] } })), { code: 'CARD_NOT_ALLOWED' });
  const context = sample('B3');
  const ir = composeBookletIr(context);
  const wrong = structuredClone(ir);
  wrong.cards.supporting = ['B1', 'A2'];
  assert.ok(codes(checkBookletIr(wrong, { master, mode: 'fixture' })).includes('CARD_NOT_ALLOWED'));
  const features = structuredClone(ir);
  features.features_used = features.features_used.slice(1);
  assert.ok(codes(checkBookletIr(features, { master, mode: 'fixture' })).includes('FEATURES_MISMATCH'));
});

test('locked fields reject edits while line breaks and grounded scene adjustments are allowed', () => {
  const context = sample('B3');
  const ir = composeBookletIr(context);
  const edited = structuredClone(ir);
  edited.pages[1].cause = '본사가 모든 매장을 매일 점검해야 합니다.';
  assert.ok(codes(checkBookletIr(edited, context)).includes('IR_FIELD_LOCKED'));
  const reworded = structuredClone(ir);
  reworded.pages[0].headline = ['신메뉴 기준은 한 번만 배포하고,', '연락은 미적용 매장에만 합니다.'];
  assert.ok(codes(checkBookletIr(reworded, context)).includes('HEADLINE_TEXT_CHANGED'));
  const rebroken = structuredClone(ir);
  rebroken.pages[0].headline = ['신메뉴 기준은 한 번 배포하고, 연락은', '미적용 매장에만 합니다.'];
  assert.deepEqual(checkBookletIr(rebroken, context).errors, []);
  const adjusted = structuredClone(ir);
  // The sample already adjusts timeline 2; a second grounded adjustment is added to it.
  adjusted.scene_adjustments = [...ir.scene_adjustments, { target: 'pain.timeline.1.what', text: '대화방에 올라온 사진 32장을 기준과 하나씩 대조합니다.', evidence_ids: ['W1'] }];
  adjusted.pages[1].timeline[1].what = adjusted.scene_adjustments.at(-1).text;
  adjusted.facts = context.facts.filter(fact => ['W1', 'W2', 'W3'].includes(fact.id));
  assert.deepEqual(checkBookletIr(adjusted, context).errors, []);
  const ungrounded = structuredClone(adjusted);
  ungrounded.scene_adjustments.at(-1).text = '대화방에 올라온 사진 45장을 기준과 하나씩 대조합니다.';
  ungrounded.pages[1].timeline[1].what = ungrounded.scene_adjustments.at(-1).text;
  assert.ok(codes(checkBookletIr(ungrounded, context)).includes('UNGROUNDED_NUMBER'));
  const lockedTarget = structuredClone(ir);
  lockedTarget.scene_adjustments = [{ target: 'pain.cause', text: '다른 원인', evidence_ids: ['W1'] }];
  assert.ok(codes(checkBookletIr(lockedTarget, context)).includes('ADJUSTMENT_TARGET'));
  const unknownEvidence = structuredClone(ir);
  unknownEvidence.scene_adjustments = [{ target: 'pain.timeline.1.what', text: '사진을 대조합니다.', evidence_ids: ['W99'] }];
  assert.ok(codes(checkBookletIr(unknownEvidence, context)).includes('ADJUSTMENT_EVIDENCE'));
});

test('expression, example and label rules catch unsafe customer text', () => {
  const context = sample('B3');
  const ir = composeBookletIr(context);
  const check = mutate => { const copy = structuredClone(ir); mutate(copy); return codes(checkBookletIr(copy, { master, mode: 'fixture' })); };
  assert.ok(check(copy => { copy.pages[2].roles[0].change = 'AI가 알아서 연락합니다.'; }).includes('FORBIDDEN_PHRASE'));
  assert.ok(check(copy => { copy.pages[3].cards[0].result = '개발 예정 기능으로 확인합니다'; }).includes('CATALOGUE_ONLY_PHRASE'));
  assert.ok(check(copy => { copy.pages[4].baseline = '월 30만원으로 시작합니다.'; }).includes('PRICE_CLAIM'));
  assert.ok(check(copy => { copy.pages[4].baseline = '3,000원가량 듭니다.'; }).includes('PRICE_CLAIM'));
  assert.ok(!check(copy => { copy.pages[4].baseline = '3원칙으로 확인합니다.'; }).includes('PRICE_CLAIM'));
  assert.ok(check(copy => { copy.pages[4].baseline = '성과 보장 조건으로 시작합니다.'; }).includes('GUARANTEE_CLAIM'));
  assert.ok(check(copy => { copy.pages[1].cause = '매장 45곳의 기록이 나뉘어 있습니다.'; }).includes('UNGROUNDED_NUMBER'));
  assert.ok(check(copy => { copy.pages[2].screen.rows[0].label = '강남역점'; }).includes('EXAMPLE_STORE_NAME'));
  assert.ok(check(copy => { copy.facts.push({ id: 'W9', text: '07번 매장은 강남역점', kind: 'store_name', value: '강남역점', synthetic: true }); copy.pages[2].screen.rows[0].state = '강남역점 사진 미등록'; }).includes('EXAMPLE_STORE_NAME'));
  assert.ok(check(copy => { delete copy.company.fictional_label; }).includes('FICTIONAL_LABEL'));
  assert.ok(check(copy => { copy.pages[1].example_note = '이런 일이 생깁니다.'; }).includes('EXAMPLE_NOTE'));
  assert.ok(check(copy => { copy.pages[5].faq[1].topic = 'install'; }).includes('FAQ_TOPICS'));
  assert.ok(check(copy => { copy.pages[0].support = '{매장 수}개 매장'; }).includes('UNRESOLVED_SLOT'));
  assert.ok(check(copy => { copy.pages[0].emphasis = '없는 강조'; }).includes('EMPHASIS_NOT_IN_HEADLINE'));
  assert.ok(check(copy => { copy.pages.pop(); }).includes('IR_SCHEMA'));
  // Example areas may show example numbers that no fact supports.
  assert.deepEqual(check(copy => { copy.pages[2].screen.stats[1].value = '41'; }), []);
});

test('production booklets need a real sender and demo link', async () => {
  const approved = buildMaster(await approvedFiles());
  const base = { ...sample('B3'), master: approved, mode: 'dry_run' };
  base.company.is_fictional = false;
  const placeholder = composeBookletIr(base);
  const found = codes(checkBookletIr(placeholder, base));
  assert.ok(found.includes('PLACEHOLDER') && found.includes('DEMO_LINK'));
  const real = { ...base, sender: { company: '가상 발신 회사', contact: '홍길동 · 010-0000-0000' }, demoLink: 'https://cal.example.com/p/token123456/demo' };
  const ir = composeBookletIr(real);
  assert.deepEqual(checkBookletIr(ir, real).errors.filter(error => error.code !== 'UNGROUNDED_NUMBER'), []);
});

test('the renderer produces six pages and reports layout problems as repair instructions', async t => {
  const directory = await tempDir(t, 'booklet-render');
  const ir = composeBookletIr(sample('B3'));
  const rendered = await renderBooklet({ ir, outputDir: directory, tokens: master.template.design_tokens, name: 'b3' });
  assert.deepEqual(rendered.layout.problems, []);
  assert.equal(rendered.layout.pdf_pages, 6);
  assert.equal(rendered.layout.font.family, 'Pretendard');
  assert.deepEqual(rendered.files.filter(file => file.kind === 'booklet_page').map(file => file.name), [1, 2, 3, 4, 5, 6].map(n => `b3-page-0${n}.png`));
  assert.ok(rendered.files.some(file => file.name === 'b3-overview.png'));
  assert.match(rendered.html, /가상 고객사 예시/);
  const wide = structuredClone(ir);
  wide.pages[0].headline = ['신메뉴 기준은 한 번 배포하고, 연락은 미적용 매장에만 합니다.'];
  const overflow = await renderBooklet({ ir: wide, outputDir: path.join(directory, 'wide'), tokens: master.template.design_tokens, name: 'wide', overview: false });
  assert.equal(overflow.layout.passed, false);
  assert.ok(overflow.layout.problems.some(problem => problem.issue === 'headline_too_wide' && problem.page === 1));
  assert.ok(overflow.layout.instructions.some(text => text.startsWith('1쪽 제목 줄이 넘칩니다')));
});

test('role catalogues have ten pages, keep the status table on page 9 and are cached', async t => {
  const cacheDir = path.join(await tempDir(t, 'catalogue'), 'catalogues');
  const model = catalogueModel({ master, role: 'franchise_headquarters' });
  assert.equal(model.pages.length, 10);
  assert.deepEqual(model.card_ids, ['B1', 'B2', 'B3']);
  const statusWords = page => JSON.stringify(page).match(/제공 중|개발 예정/g) ?? [];
  assert.deepEqual(model.pages.filter(page => statusWords(page).length).map(page => page.number), [9]);
  assert.deepEqual(model.pages[8].rows.map(row => row.name).length, model.feature_ids.length);
  const unsafe = structuredClone(model);
  unsafe.pages[9].sections[0].text = 'AI가 알아서 처리합니다.';
  assert.deepEqual(codes(checkCatalogue(unsafe, { master })), ['FORBIDDEN_PHRASE']);
  const first = await renderCatalogue({ master, role: 'franchise_headquarters', cacheDir });
  assert.equal(first.reused, false);
  assert.deepEqual(first.layout.problems, []);
  assert.equal(first.layout.pdf_pages, 10);
  const second = await renderCatalogue({ master, role: 'franchise_headquarters', cacheDir });
  assert.equal(second.reused, true);
  assert.equal(second.fingerprint, first.fingerprint);
  const pdf = second.files.find(file => file.name === 'catalogue.pdf');
  await fs.appendFile(pdf.path, 'tampered');
  await assert.rejects(renderCatalogue({ master, role: 'franchise_headquarters', cacheDir }), { code: 'CATALOGUE_CACHE_CHANGED' });
});
