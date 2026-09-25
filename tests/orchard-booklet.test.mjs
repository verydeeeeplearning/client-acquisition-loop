import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { loadMaster, readMasterFiles, buildMaster } from '../packages/master/index.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { composeBookletIr } from '../packages/booklet/compose.mjs';
import { checkBookletIr } from '../packages/booklet/checks.mjs';
import { SAFETY, EVIDENCE_INSTRUCTION, SUMMARY_INSTRUCTION, SELECTION_INSTRUCTION, SOURCE_EVIDENCE_INSTRUCTION, bookletPlanPrompt } from '../packages/orchard/prompts.mjs';
import { fetchRepositoryAt } from '../packages/orchard/repository.mjs';
import { bookletPlanJsonSchema, checkBookletPlan, sanitizeBookletPlan, fixtureBookletPlan } from '../packages/orchard/plan.mjs';
import { analyzeCustomer } from '../packages/orchard/index.mjs';
import { validate as harnessValidate } from '../references/orchard-proposal-harness/src/plan.mjs';

const root = path.resolve(import.meta.dirname, '..');
const master = await loadMaster();
const codes = result => result.errors.map(error => error.code);
const hq = { industry_id: 'cafe_restaurant', subsegment_id: 'coffee_beverage', entity_role: 'franchise_headquarters', size_band: 'S2' };
const fact = (id, kind, value, text) => ({ id, kind, value, text, source_url: 'https://sodam.example.com/', quote: text, collected_at: '2026-09-27T00:00:00Z', synthetic: true });
const hqFacts = [
  fact('F1', 'franchise_disclosure', '정보공개서 등록', '공정위 가맹사업 정보공개서 등록(가상)'),
  fact('F2', 'store_count', 32, '가맹점 32곳 운영(가상)'),
  fact('F3', 'recent_menu', '밤라떼', '가을 신메뉴 밤라떼 출시(가상)'),
];

async function tempDir(t, name) {
  const directory = await mkdtemp(path.join(tmpdir(), `cal-${name}-`));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
async function localRepository(t) {
  const directory = await tempDir(t, 'orchard-repo');
  git(directory, 'init', '-q');
  git(directory, 'config', 'user.email', 'fixture@example.com');
  git(directory, 'config', 'user.name', 'fixture');
  await fs.mkdir(path.join(directory, 'docs'));
  await fs.mkdir(path.join(directory, 'src'));
  await fs.writeFile(path.join(directory, 'README.md'), '# 내 가게 매니저\n본사 기준 배포와 승인함을 제공한다.\n');
  await fs.writeFile(path.join(directory, 'docs', 'menu.md'), '# 신메뉴 기준\n본사는 신메뉴 기준을 한 번 배포하고 매장 적용 사진을 확인한다.\n');
  await fs.writeFile(path.join(directory, 'src', 'menu.mjs'), 'export function distributeStandard(standard) { return { ...standard, distributed: true }; }\n');
  git(directory, 'add', '.');
  git(directory, 'commit', '-qm', 'fixture');
  git(directory, 'tag', '-a', 'v1', '-m', 'release');
  return { url: `file://${directory}`, commit: git(directory, 'rev-parse', 'HEAD'), tag: git(directory, 'rev-parse', 'v1') };
}
// Master content approved for a local repository commit, so production modes can run.
async function approvedMaster(commit) {
  const input = structuredClone((await readMasterFiles()).files);
  const approve = item => { item.approval = { status: 'approved', approved_by: '테스트 사용자', approved_on: '2026-09-25' }; };
  for (const doc of [input.charter, input.segments, input.pilot, input.template]) approve(doc);
  input.ledger.features.forEach(approve);
  for (const doc of Object.values(input.cards)) doc.cards.forEach(approve);
  for (const doc of Object.values(input.booklets)) doc.booklets.forEach(approve);
  for (const doc of Object.values(input.demos)) doc.demos.forEach(approve);
  input.ledger.source.commit = commit;
  input.charter.source.commit = commit;
  return buildMaster(input);
}
function fakeAI(plan) {
  const ai = {
    key: 'test-key', model: 'test-model', limit: 180, calls: 0, names: [], planInputs: [],
    async ask(name, schema, instructions, data) {
      ai.calls++;
      ai.names.push(name);
      assert.ok(instructions.startsWith(SAFETY), `${name} starts with the Harness safety text`);
      if (name === 'solution_evidence' || name === 'source_evidence') return { findings: [{ statement: '본사 기준 배포 기능이 있다.', status: 'implemented', source_id: data[0].id, quote: data[0].text.slice(0, 12) }] };
      if (name === 'source_selection') return { files: data.candidates.slice(0, 1) };
      if (name === 'booklet_plan') { ai.planInputs.push(data); harnessValidate(schema, plan); return structuredClone(plan); }
      throw new Error(`unexpected call ${name}`);
    },
  };
  return ai;
}
function fakeWebsite() {
  const site = { calls: 0 };
  site.collect = async url => { site.calls++; return { input: url, pages: [{ id: 'W1', url, title: '소담커피', text: '소담커피 공식 홈페이지입니다. 가을 신메뉴 밤라떼를 출시했습니다.', headings: ['소담커피'] }], assets: [], warnings: [] }; };
  return site;
}

test('Orchard instructions are verbatim copies of the original Harness', async () => {
  const source = await fs.readFile(path.join(root, 'references/orchard-proposal-harness/src/plan.mjs'), 'utf8');
  assert.ok(source.includes('const safety=`' + SAFETY + '`'));
  for (const instruction of [EVIDENCE_INSTRUCTION, SUMMARY_INSTRUCTION, SELECTION_INSTRUCTION, SOURCE_EVIDENCE_INSTRUCTION]) {
    assert.ok(source.includes(`safety+'${instruction}'`), instruction.slice(0, 50));
  }
  const prompt = await bookletPlanPrompt();
  for (const field of ['segment', 'hero_card_id', 'supporting_card_ids', 'slots', 'scene_slots', 'scene_adjustments', 'email_hook', 'open_questions']) assert.ok(prompt.includes(field), field);
});

test('the repository is fetched at the approved commit only', async t => {
  const repo = await localRepository(t);
  const work = await tempDir(t, 'orchard-fetch');
  const fetched = fetchRepositoryAt({ url: repo.url, commit: repo.commit, directory: path.join(work, 'pinned.git'), allowFileProtocol: true });
  assert.equal(fetched.commit, repo.commit);
  assert.equal(git(path.join(work, 'pinned.git'), 'rev-parse', 'HEAD'), repo.commit);
  // A tag object ID resolves to a different commit ID: the fetch is refused.
  assert.throws(() => fetchRepositoryAt({ url: repo.url, commit: repo.tag, directory: path.join(work, 'tag.git'), allowFileProtocol: true }), { code: 'ORCHARD_REPOSITORY_CHANGED' });
  assert.throws(() => fetchRepositoryAt({ url: repo.url, commit: repo.commit, directory: path.join(work, 'local.git') }), { code: 'ORCHARD_REPOSITORY_REQUIRED' });
  assert.throws(() => fetchRepositoryAt({ url: 'https://github.com/example/storemanager', commit: 'main', directory: path.join(work, 'branch.git') }), { code: 'ORCHARD_REPOSITORY_REQUIRED' });
});

test('booklet_plan checks reject cards, areas, unsupported values and unknown evidence', () => {
  const context = { master, mode: 'fixture', segment: hq, facts: hqFacts, evidenceIds: new Set(['F1', 'F2', 'F3', 'W1', 'R1']) };
  const plan = fixtureBookletPlan({ master, mode: 'fixture', segment: hq, facts: hqFacts });
  assert.deepEqual(checkBookletPlan(plan, context), { errors: [], hold: null });
  assert.equal(plan.hero_card_id, 'B3', 'B3 uses both the store count and the new menu');
  assert.deepEqual(plan.slots.map(slot => slot.slot).sort(), ['매장 수', '신메뉴']);
  assert.equal(plan.email_hook.evidence_ids[0], 'F3');
  const check = mutate => { const copy = structuredClone(plan); mutate(copy); return codes(checkBookletPlan(copy, context)); };
  assert.ok(check(copy => { copy.hero_card_id = 'A1'; }).includes('CARD_NOT_ALLOWED'));
  assert.ok(check(copy => { copy.supporting_card_ids = ['B1', 'B1']; }).includes('SUPPORTING_AREA'));
  assert.ok(check(copy => { copy.slots.find(slot => slot.slot === '매장 수').value = '45'; }).includes('SLOT_EVIDENCE'));
  assert.ok(check(copy => { copy.slots.push({ slot: '대표 메뉴', value: '밤라떼', evidence_ids: ['W1'] }); }).includes('SLOT_EVIDENCE'));
  assert.ok(check(copy => { copy.slots[0].evidence_ids = ['F9']; }).includes('UNKNOWN_EVIDENCE'));
  assert.ok(check(copy => { copy.email_hook.evidence_ids = ['W1']; }).includes('EMAIL_HOOK_EVIDENCE'));
  assert.ok(check(copy => { copy.scene_adjustments = [{ target: 'pain.cause', text: '다른 원인입니다.', evidence_ids: ['F3'] }]; }).includes('ADJUSTMENT_TARGET'));
  assert.ok(check(copy => { copy.scene_adjustments = [{ target: 'pain.timeline.2.what', text: '밤 토핑이 빠진 음료가 나갑니다.', evidence_ids: ['W1'] }]; }).includes('ADJUSTMENT_EVIDENCE'));
  assert.ok(check(copy => { copy.email_hook.text = 'AI가 알아서 신메뉴를 관리합니다.'; }).includes('FORBIDDEN_PHRASE'));
  assert.ok(check(copy => { copy.email_hook.text = '매장 45곳의 기준을 확인합니다.'; }).includes('UNGROUNDED_NUMBER'));
  assert.ok(check(copy => { delete copy.reader; }).includes('PLAN_SCHEMA'));

  const mismatch = checkBookletPlan({ ...structuredClone(plan), segment: { ...hq, size_band: 'S3' } }, context);
  assert.deepEqual(mismatch.errors, []);
  assert.equal(mismatch.hold.code, 'SEGMENT_MISMATCH');

  // Unsupported personalization is dropped instead of discarding the whole plan.
  const noisy = structuredClone(plan);
  noisy.slots.push({ slot: '대표 메뉴', value: '아인슈페너', evidence_ids: ['F3'] });
  noisy.scene_adjustments.push({ target: 'pain.timeline.1.what', text: '사진 45장을 대조합니다.', evidence_ids: ['F2'] });
  const sanitized = sanitizeBookletPlan(noisy, context);
  assert.deepEqual(sanitized.plan, plan);
  assert.deepEqual(sanitized.dropped.map(item => item.field), ['slots', 'scene_adjustments']);

  // The plan composes into a booklet that passes the save-time checks.
  const company = { name: '소담커피', is_fictional: true, ...hq };
  const ir = composeBookletIr({ master, mode: 'fixture', company, plan, facts: hqFacts });
  assert.deepEqual(checkBookletIr(ir, { master, mode: 'fixture', company, plan, facts: hqFacts }).errors, []);
});

test('fixture plans follow each role and stay deterministic', () => {
  const owner = { industry_id: 'cafe_restaurant', subsegment_id: 'coffee_beverage', entity_role: 'independent_business', size_band: 'L1' };
  const ownerFacts = [fact('F1', 'franchise_disclosure_absent', '미등록', '정보공개서 미등록 확인(가상)'), fact('F2', 'signature_menu', '아인슈페너', '대표 메뉴 아인슈페너(가상)')];
  const first = fixtureBookletPlan({ master, mode: 'fixture', segment: owner, facts: ownerFacts });
  assert.deepEqual(first, fixtureBookletPlan({ master, mode: 'fixture', segment: owner, facts: ownerFacts }));
  assert.ok(first.hero_card_id.startsWith('A'));
  assert.deepEqual(new Set([first.hero_card_id, ...first.supporting_card_ids].map(id => master.cards.find(card => card.id === id).area)).size, 3);
  const franchisee = { industry_id: 'cafe_restaurant', subsegment_id: 'unknown', entity_role: 'franchisee', size_band: 'L1' };
  const plan = fixtureBookletPlan({ master, mode: 'fixture', segment: franchisee, facts: [fact('F1', 'franchisee_of', '소담커피', '소담커피 가맹점(가상)')] });
  assert.ok([plan.hero_card_id, ...plan.supporting_card_ids].every(id => id.startsWith('C')));
  assert.deepEqual(checkBookletPlan(plan, { master, mode: 'fixture', segment: franchisee, facts: [fact('F1', 'franchisee_of', '소담커피', '소담커피 가맹점(가상)')], evidenceIds: new Set(['F1']) }).errors, []);
  assert.throws(() => fixtureBookletPlan({ master, mode: 'fixture', segment: { ...hq, size_band: 'U' }, facts: hqFacts }), { code: 'NO_ALLOWED_CARDS' });
});

test('the booklet_plan JSON schema is strict and limited to the allowed cards', () => {
  const schema = bookletPlanJsonSchema({ master, mode: 'fixture', segment: hq });
  const walk = node => {
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort());
      Object.values(node.properties).forEach(walk);
    }
    if (node.type === 'array') walk(node.items);
  };
  walk(schema);
  assert.deepEqual(schema.properties.hero_card_id.enum, ['B1', 'B2', 'B3']);
  assert.ok(schema.properties.slots.items.properties.slot.enum.includes('신메뉴'));
  assert.ok(!schema.properties.slots.items.properties.slot.enum.includes('상호'), 'company name slots are filled by the app');
  harnessValidate(schema, fixtureBookletPlan({ master, mode: 'fixture', segment: hq, facts: hqFacts }));
});

test('customers reuse the commit evidence while site collection and planning run again', async t => {
  const repo = await localRepository(t);
  const approved = await approvedMaster(repo.commit);
  const release = { ...masterRelease(approved, { mode: 'dry_run' }), source_repository: { url: repo.url, commit: repo.commit } };
  const dataDir = await tempDir(t, 'orchard-data');
  const plan = fixtureBookletPlan({ master: approved, mode: 'dry_run', segment: hq, facts: hqFacts });
  const site = fakeWebsite();
  const reservations = [];
  const run = (name, ai, extra = {}) => analyzeCustomer({
    master: approved, mode: 'dry_run', release, account: { id: name, name: '소담커피', website: 'https://sodam.example.com/' }, facts: hqFacts, segment: hq,
    outputDir: path.join(dataDir, 'private', name), cacheDir: path.join(dataDir, 'cache'), ai, websiteCollector: site.collect, allowFileProtocol: true,
    reserve: async () => { reservations.push(name); }, ...extra,
  });

  const first = fakeAI(plan);
  const a = await run('customer-a', first);
  assert.deepEqual(a.plan, plan);
  assert.equal(a.commit, repo.commit);
  assert.equal(a.repository_reused, false);
  assert.deepEqual(first.names, ['solution_evidence', 'source_selection', 'source_evidence', 'booklet_plan']);
  assert.deepEqual(first.planInputs[0].allowed_cards.map(card => card.id), ['B1', 'B2', 'B3']);
  assert.deepEqual(first.planInputs[0].facts.map(item => item.id), ['F1', 'F2', 'F3']);
  // Page 2 needs a customer fact: the model sees which cards have fact slots in the scene.
  const inputCards = new Map(first.planInputs[0].allowed_cards.map(card => [card.id, card]));
  assert.deepEqual(inputCards.get('B1').scene_slots, []);
  assert.ok(['매장 수', '신메뉴'].every(key => inputCards.get('B3').scene_slots.includes(key)));

  const second = fakeAI(plan);
  const b = await run('customer-b', second);
  assert.deepEqual(second.names, ['booklet_plan'], 'the second customer makes no repository calls');
  assert.equal(b.repository_reused, true);
  assert.equal(site.calls, 2, 'each customer site is collected');

  const repeat = fakeAI(plan);
  const again = await run('customer-b', repeat);
  assert.equal(repeat.calls, 0);
  assert.equal(again.reused, true);

  const third = fakeAI(plan);
  await run('customer-c', third, { repositoryAnalysis: 'per_customer' });
  assert.deepEqual(third.names, ['solution_evidence', 'source_selection', 'source_evidence', 'booklet_plan']);
  assert.deepEqual(reservations, ['customer-a', 'customer-b', 'customer-c']);

  // A plan whose segment differs from the classification is returned for review.
  const mismatched = fakeAI({ ...plan, segment: { ...hq, size_band: 'S3' } });
  const held = await run('customer-d', mismatched);
  assert.equal(held.hold.code, 'SEGMENT_MISMATCH');
});

test('interrupted Orchard calls are not repeated and a moved commit stops the run', async t => {
  const repo = await localRepository(t);
  const approved = await approvedMaster(repo.commit);
  const release = { ...masterRelease(approved, { mode: 'dry_run' }), source_repository: { url: repo.url, commit: repo.commit } };
  const dataDir = await tempDir(t, 'orchard-unresolved');
  const plan = fixtureBookletPlan({ master: approved, mode: 'dry_run', segment: hq, facts: hqFacts });
  const run = (name, ai, overrides = {}) => analyzeCustomer({
    master: approved, mode: 'dry_run', release, account: { id: name, name: '소담커피', website: 'https://sodam.example.com/' }, facts: hqFacts, segment: hq,
    outputDir: path.join(dataDir, 'private', name), cacheDir: path.join(dataDir, 'cache'), ai, websiteCollector: fakeWebsite().collect, allowFileProtocol: true, ...overrides,
  });

  const failing = fakeAI(plan);
  failing.ask = async () => { failing.calls++; throw new Error('transport interrupted'); };
  await assert.rejects(run('customer-x', failing), /transport interrupted/);
  const retry = fakeAI(plan);
  await assert.rejects(run('customer-x', retry), { code: 'ORCHARD_CALL_UNRESOLVED' });
  assert.equal(retry.calls, 0);
  // The commit analysis itself is unresolved, so another customer cannot start it either.
  const other = fakeAI(plan);
  await assert.rejects(run('customer-y', other), { code: 'ORCHARD_CALL_UNRESOLVED' });
  assert.equal(other.calls, 0);

  const unused = fakeAI(plan);
  const moved = { ...release, source_repository: { url: repo.url, commit: 'f'.repeat(40) } };
  await assert.rejects(run('customer-z', unused, { release: moved }), { code: 'ORCHARD_REPOSITORY_CHANGED' });
  assert.equal(unused.calls, 0);

  // Fixture mode plans without a model or a repository.
  const offline = fakeAI(plan);
  const fixture = await analyzeCustomer({ master, mode: 'fixture', release: masterRelease(master), account: { id: 'fixture', name: '소담커피', website: 'https://sodam.example.com/' }, facts: hqFacts, segment: hq, outputDir: path.join(dataDir, 'fixture'), cacheDir: path.join(dataDir, 'cache'), ai: offline });
  assert.equal(offline.calls, 0);
  assert.equal(fixture.plan.hero_card_id, 'B3');
});
