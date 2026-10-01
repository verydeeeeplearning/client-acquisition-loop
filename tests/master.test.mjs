import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadMaster, readMasterFiles, buildMaster, inspectMaster, usableMaster, slotKeysIn } from '../packages/master/index.mjs';
import { renderMasterDocs } from '../packages/master/markdown.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { loadFixture, normalizeAccounts } from '../packages/discovery/index.mjs';
import { registerRelease, upsertAccounts, createBatch } from '../packages/core/store.mjs';

const root = path.resolve(import.meta.dirname, '..');
const now = new Date('2026-09-25T03:00:00Z');
const codes = result => result.errors.map(error => error.code);
async function files() { return structuredClone((await readMasterFiles()).files); }
const approve = item => { item.approval = { status: 'approved', approved_by: '테스트 사용자', approved_on: '2026-09-25' }; };

test('repository master content passes schema and cross-reference checks', async () => {
  const result = inspectMaster(await files());
  assert.deepEqual(result.errors, []);
  const master = await loadMaster();
  assert.equal(master.cards.length, 9);
  // 27 features of 2026-09-25 plus N12 and N13 from the industry frame common decisions 5 and 6 (2026-09-27).
  assert.equal(master.ledger.features.length, 29);
  assert.match(master.content_hash, /^[a-f0-9]{64}$/);
  assert.equal(master.ledger.source.commit, master.charter.source.commit);
});

test('deferred feature candidates stay outside the feature list and render as ledger section 3.1', async () => {
  const master = await loadMaster();
  const deferred = master.ledger.planned_section.deferred;
  assert.deepEqual(deferred.items.map(item => item.id), ['RT-1', 'RT-2', 'RT-3', 'FIT-N2', 'FIT-N3', 'BW-N3', 'ED-N2', 'ED-N3', 'HS1', 'HS2']);
  assert.ok(!master.ledger.features.some(feature => deferred.items.some(item => item.id === feature.id)));
  const doc = renderMasterDocs(master)['feature-ledger-v0.1.md'];
  assert.match(doc, /\n### 3\.1 보류한 기능 후보\(2026-09-27\)\n\n아래 후보는 /);
  assert.match(doc, /\n\| RT-1 \| 재입고 문의 연결 \| 소매 \| /);
  // The planned section intro may have more than 1 paragraph.
  assert.match(doc, /사용자 확정이 필요하다\. [^\n]*\n\n또한 사용자는 2026-09-27에 /);
  const input = await files();
  input.ledger.planned_section.deferred.items[0].id = 'rt 1';
  assert.ok(codes(inspectMaster(input)).includes('SCHEMA'));
});

test('card features exist in the ledger and none is out of concept', async () => {
  const master = await loadMaster();
  const features = new Map(master.ledger.features.map(feature => [feature.id, feature]));
  for (const card of master.cards) {
    for (const id of card.features) {
      assert.ok(features.has(id), `${card.id} uses unknown feature ${id}`);
      assert.ok(['provided', 'planned'].includes(features.get(id).status), `${card.id} uses ${id}`);
    }
    assert.ok(card.features.some(id => features.get(id).status === 'provided'), `${card.id} needs a provided feature to demonstrate`);
  }
});

test('each role has cards in three distinct areas for hero and supporting use', async () => {
  const master = await loadMaster();
  for (const role of ['independent_business', 'franchise_headquarters', 'franchisee']) {
    const areas = new Set(master.cards.filter(card => card.role === role).map(card => card.area));
    assert.equal(areas.size, 3, role);
  }
});

test('slots in card texts are registered and every personalization label maps to a slot', async () => {
  const master = await loadMaster();
  const keys = new Set(master.segments.slots.items.map(slot => slot.key));
  const labels = new Set(master.segments.slots.items.flatMap(slot => slot.labels));
  for (const card of master.cards) {
    for (const key of slotKeysIn(card)) assert.ok(keys.has(key), `${card.id} uses unregistered slot ${key}`);
    for (const label of card.personalization) assert.ok(labels.has(label.replace(/\(.*\)$/, '')), `${card.id} personalization ${label}`);
  }
  assert.deepEqual([...slotKeysIn(master.cards.find(card => card.id === 'B3'))].sort(), ['SV 인원', '매장 수', '신메뉴']);
});

test('forbidden and withheld phrases do not appear in card texts', async () => {
  const master = await loadMaster();
  const phrases = [...master.charter.checks.forbidden_phrases, ...master.charter.boundary_cases.items.flatMap(item => item.withheld_phrases)];
  assert.ok(phrases.includes('AI가 알아서') && phrases.includes('급여 명세서'));
  const text = JSON.stringify(master.cards);
  for (const phrase of phrases) assert.ok(!text.includes(phrase), phrase);
});

test('cross-reference errors are reported with specific codes', async () => {
  const cases = [
    ['DUPLICATE_ID', f => f.ledger.features.push(structuredClone(f.ledger.features[0]))],
    ['UNKNOWN_FEATURE', f => f.cards.cafe_restaurant.cards[0].features.push('Z99')],
    ['OUT_OF_CONCEPT_FEATURE', f => { f.ledger.features.find(x => x.id === 'N01').status = 'out_of_concept'; }],
    ['UNKNOWN_ROLE', f => { f.cards.cafe_restaurant.cards[0].role = 'enterprise'; }],
    ['UNKNOWN_BAND', f => { f.cards.cafe_restaurant.cards[0].size_bands = ['S9']; }],
    ['BAND_ROLE_MISMATCH', f => { f.cards.cafe_restaurant.cards[0].size_bands = ['S2']; }],
    ['UNKNOWN_SLOT', f => { f.cards.cafe_restaurant.cards[0].scene += ' {존재하지 않는 칸}'; }],
    ['UNMAPPED_PERSONALIZATION', f => { f.cards.cafe_restaurant.cards[0].personalization.push('주차 대수'); }],
    ['FORBIDDEN_PHRASE', f => { f.cards.cafe_restaurant.cards[0].title = 'AI가 알아서 단골을 관리합니다'; }],
    ['WITHHELD_PHRASE', f => { f.cards.cafe_restaurant.cards[0].cause += ' 급여 명세서도 만듭니다.'; }],
    ['LEAD_STATUS_MISMATCH', f => { f.cards.cafe_restaurant.cards.find(c => c.id === 'C3').lead_status = '개발 예정'; }],
    ['AREA_COVERAGE', f => { f.cards.cafe_restaurant.cards.find(c => c.id === 'A2').area = 'revenue_repeat'; }],
    ['UNKNOWN_EXTENDS', f => { f.ledger.features.find(x => x.id === 'N01').extends.push('Q01'); }],
    ['APPROVAL_INCOMPLETE', f => { f.cards.cafe_restaurant.cards[0].approval = { status: 'approved' }; }],
    ['SOURCE_COMMIT_MISMATCH', f => { f.ledger.source.commit = 'a'.repeat(40); }],
    ['UNKNOWN_INDUSTRY', f => { f.cards.cafe_restaurant.industry_id = 'unregistered_industry'; }],
  ];
  for (const [code, mutate] of cases) {
    const input = await files();
    mutate(input);
    assert.ok(codes(inspectMaster(input)).includes(code), `${code}: ${JSON.stringify(inspectMaster(input).errors.slice(0, 3))}`);
  }
});

test('schema rejects unknown fields, wrong types and out-of-range lists', async () => {
  for (const mutate of [
    f => { f.cards.cafe_restaurant.cards[0].price = '월 3만원'; },
    f => { f.cards.cafe_restaurant.cards[0].consequences.pop(); },
    f => { f.cards.cafe_restaurant.cards[0].demo_scene = ['1', '2', '3', '4', '5', '6']; },
    f => { f.segments.size_bands.items[0].min = 'one'; },
    f => { f.charter.approval.status = 'maybe'; },
  ]) {
    const input = await files();
    mutate(input);
    assert.ok(codes(inspectMaster(input)).includes('SCHEMA'));
  }
  const input = await files();
  input.cards.cafe_restaurant.cards[0].price = '월 3만원';
  assert.throws(() => buildMaster(input), error => error.code === 'INVALID_MASTER' && error.errors.some(x => x.path.includes('price')));
});

test('fixture mode uses drafts; production modes use approved items only', async () => {
  const fixture = usableMaster(await loadMaster(), { mode: 'fixture' });
  assert.equal(fixture.cards.length, 9);
  assert.deepEqual(fixture.issues, []);

  const production = usableMaster(await loadMaster(), { mode: 'dry_run' });
  assert.equal(production.cards.length, 0);
  assert.ok(production.issues.some(issue => /concept charter/i.test(issue)));
  assert.ok(production.excluded.some(item => item.id === 'B3' && item.reason === 'card_not_approved'));

  const input = await files();
  for (const doc of [input.charter, input.segments, input.pilot, input.template]) approve(doc);
  const b3 = input.cards.cafe_restaurant.cards.find(card => card.id === 'B3');
  approve(b3);
  for (const id of b3.features) approve(input.ledger.features.find(feature => feature.id === id));
  const c3 = input.cards.cafe_restaurant.cards.find(card => card.id === 'C3');
  approve(c3);
  const approved = usableMaster(buildMaster(input), { mode: 'live' });
  assert.deepEqual(approved.cards.map(card => card.id), ['B3']);
  assert.ok(approved.excluded.some(item => item.id === 'C3' && item.reason === 'feature_not_approved'));
  assert.deepEqual(approved.features.map(f => f.id).sort(), [...b3.features].sort());
  assert.deepEqual(approved.issues, []);
});

test('generated review documents match the committed docs', async () => {
  const docs = renderMasterDocs(await loadMaster());
  assert.deepEqual(Object.keys(docs).sort(), ['booklet-template-v0.1.md', 'booklets-cafe-restaurant-v0.1.md', 'concept-charter-v0.1.md', 'demos-cafe-restaurant-v0.1.md', 'feature-ledger-v0.1.md', 'pilot-offer-v0.1.md', 'screen-assets-v0.1.md', 'segments-v0.1.md', 'solution-cards-cafe-restaurant-v0.1.md']);
  for (const [name, content] of Object.entries(docs)) {
    assert.equal(await fs.readFile(path.join(root, 'docs/master', name), 'utf8'), content, `${name} is stale; run node scripts/master.mjs docs`);
    assert.match(content, /master\/.*\.yaml/);
  }
});

test('content hash is stable and changes with content', async () => {
  const first = await loadMaster(), second = await loadMaster();
  assert.equal(first.content_hash, second.content_hash);
  const input = await files();
  input.cards.cafe_restaurant.cards[0].cause += ' ';
  assert.notEqual(buildMaster(input).content_hash, first.content_hash);
});

test('master release registers and supports fixture batch creation', async t => {
  const master = await loadMaster();
  const release = masterRelease(master, { mode: 'fixture' });
  assert.match(release.id, /^storemanager-master-[a-f0-9]{12}$/);
  assert.equal(release.fixture_only, true);
  assert.deepEqual(release.source_repository, { url: master.ledger.source.repository, commit: master.ledger.source.commit });
  assert.deepEqual(release.industry_packs.cafe_restaurant.scenario_ids, master.cards.map(card => card.id));
  assert.equal(release.features.find(f => f.id === 'N01').status, 'planned');
  assert.equal(release.features.find(f => f.id === 'F01').status, 'released');
  assert.throws(() => masterRelease(master, { mode: 'dry_run' }), { code: 'MASTER_NOT_APPROVED' });

  const db = await openDatabase({ mode: 'fixture' }); t.after(() => db.close()); await migrate(db);
  const fixture = await loadFixture({ now });
  const config = structuredClone(fixture.config);
  config.audience.industry_ids = ['cafe_restaurant'];
  config.releases.product_release_id = release.id;
  config.releases.industry_pack_release_ids = { cafe_restaurant: release.industry_packs.cafe_restaurant.id };
  const account = { id: 'fictional-cafe-hq', name: '가상 카페 본사', industry_id: 'cafe_restaurant', website: 'https://cafe.example.com/', email: 'ops@cafe.example.com', store_count: 32, identity_verified: true, brands: [] };
  const [normalized] = normalizeAccounts([{ ...account, collected_at: now.toISOString(), facts: [{ id: 'W1', text: '가상 검증 데이터입니다.', source_url: account.website, as_of_date: '2026-09-01', synthetic: true }], eligibility: { allowed: true, policy_version: config.delivery.channel_policy_version, valid_until: '2026-10-25T00:00:00Z', evidence_ref: 'fixture:synthetic-consent' } }]).accounts;
  await registerRelease(db, release);
  await registerRelease(db, release);
  await upsertAccounts(db, [normalized], now);
  const { batch } = await createBatch(db, config, { now });
  const members = (await db.query('SELECT * FROM members WHERE batch_id=$1', [batch.id])).rows;
  assert.equal(members.length, 1);
  assert.equal(members[0].snapshot.product_id, release.id);
});
