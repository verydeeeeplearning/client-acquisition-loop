import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { MarkdownFeatureLedger } from '../packages/booklet/infrastructure/markdown-feature-ledger.mjs';
import { listPacks } from '../packages/booklet/application/list-packs.mjs';
import { getCard } from '../packages/booklet/application/get-card.mjs';
import { validateCustomerProfile } from '../packages/booklet/application/validate-profile.mjs';
import { previewBooklet } from '../packages/booklet/application/preview-booklet.mjs';
import { getRun } from '../packages/booklet/application/get-run.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = new Date('2026-09-27T09:00:00Z');
const MASCOT = 'runtime/content-ideation-storemanager/archive/design/캐릭터/Graphics/Revision-Glasses-No-Headset/mypieso-glasses-rev6-app-icon.png';

// The pack port serves the repository packs and the ledger port the repository ledger; runs and rendering use memory ports.
const packs = new YamlPackRepository({ root });
const ledgerIds = await new MarkdownFeatureLedger({ root }).ids('docs/master/feature-ledger-v0.1.md');
const featureLedger = { ids: async () => ledgerIds };

function memoryRuns() {
  const stored = new Map();
  const inputs = new Map();
  const discarded = [];
  return {
    stored,
    inputs,
    discarded,
    get: async runId => (stored.has(runId) ? structuredClone(stored.get(runId)) : null),
    stage: async runId => `/runs/.staging-${runId}/render`,
    discard: async (runId, staged) => { discarded.push([runId, staged]); },
    commit: async (runId, staged, { record, ir, profile }) => {
      if (!stored.has(runId)) {
        stored.set(runId, structuredClone(record));
        inputs.set(runId, { staged, ir, profile });
      }
      return structuredClone(stored.get(runId));
    },
  };
}

// Returns the reference render of the prototype renderer for the given fixture. assetFingerprint stands for the content
// of the files that the render reads (scene images, mascot, font).
function referenceRenderer(name) {
  const calls = [];
  return {
    calls,
    assetFingerprint: 'assets-1',
    async fingerprint() { return this.assetFingerprint; },
    async render(ir, outDir) {
      calls.push(outDir);
      const dir = `fixtures/booklet/render/${name}`;
      const files = {
        html: `${outDir}/booklet.html`, metrics: `${outDir}/metrics.json`, theme: `${outDir}/theme.json`,
        pages: [1, 2, 3, 4, 5, 6].map(n => `${outDir}/page-${n}.png`), pdf: `${outDir}/booklet.pdf`, overview: `${outDir}/overview.png`,
      };
      return { title: `${ir.chrome.wordmark} · ${ir.chrome.context}`, metrics: await readJson(`${dir}/metrics.json`), theme: await readJson(`${dir}/theme.json`), files };
    },
  };
}

const ports = extra => ({ packs, featureLedger, assets: { shared: { R6: MASCOT } }, clock: () => now, hash, codeVersion: async () => 'code-1', ...extra });

test('listPacks returns every industry pack with its cards and approval states', async () => {
  const result = await listPacks({ packs });
  assert.deepEqual(result.packs.map(pack => [pack.industry_id, pack.label, pack.cards.map(card => `${card.id}:${card.status}:${card.version}`)]), [
    ['beauty_wellness', '뷰티·웰니스', ['GBEA:approved:1']],
    ['cafe_restaurant', '카페·음식점', ['B3:draft:1', 'GCAF:approved:4']],
    ['education', '교육', ['EB1:draft:1', 'GEDU:approved:1']],
    ['fitness', '피트니스', ['GFIT:approved:1']],
    ['home_services', '생활 서비스', ['GHOM:approved:1']],
    ['professional_services', '전문 서비스', ['GPRO:draft:1']],
    ['retail', '소매', ['CR1:approved:3', 'GRET:approved:1']],
  ]);
});

test('getCard lists the customer values a card reads, the site noun of its pack and the profile format', async () => {
  const { card, pack, slots, profile_format: format } = await getCard({ card_id: 'EB1' }, { packs });
  assert.deepEqual(card, { id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'draft', version: 1, features_used: ['F01', 'HQ', 'F02', 'N08', 'APR', 'ONB'] });
  assert.deepEqual(pack, { industry_id: 'education', label: '교육', site_noun: '분원', descriptor_noun: '학원', count_unit: '곳' });
  assert.deepEqual(slots.find(slot => slot.key === 'brand'), { key: 'brand', label: '브랜드명', required: true, type: 'text', requires: [], needs_text: false });
  assert.deepEqual(slots.find(slot => slot.key === 'site_total'), { key: 'site_total', label: '사업장 수', required: false, type: 'integer', requires: ['count_basis', 'count_source'], needs_text: false });
  assert.equal(slots.find(slot => slot.key === 'observed_notice').needs_text, true);
  assert.equal(format.schema, 'cal-booklet-profile/v0.1');
  assert.deepEqual(Object.keys(format), ['schema', 'is_fictional', 'facts', 'values', 'brand_design']);
  await assert.rejects(getCard({ card_id: 'ZZ9' }, { packs }), { code: 'CARD_NOT_FOUND' });
});

test('getCard fills defaults for a card that declares only slot names', async () => {
  const sparse = { loadCard: async () => ({ pack: { industry_id: 'retail', label: '소매', site_nouns: {} }, card: { id: 'R1', industry_id: 'retail', segment_id: 'shop', perspective: 'independent_business', status: 'draft', version: 1, slots: { brand: {} } } }) };
  const { card, pack, slots } = await getCard({ card_id: 'R1' }, { packs: sparse });
  assert.deepEqual(card.features_used, []);
  assert.deepEqual(pack, { industry_id: 'retail', label: '소매', site_noun: null, descriptor_noun: null, count_unit: null });
  assert.deepEqual(slots, [{ key: 'brand', label: 'brand', required: false, type: 'text', requires: [], needs_text: false }]);
});

test('validateCustomerProfile reports missing values, unknown evidence and the values that fall back to card copy', async () => {
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const valid = await validateCustomerProfile({ card_id: 'EB1', profile }, { packs });
  assert.deepEqual([valid.ok, valid.errors], [true, []]);
  assert.ok(valid.fallbacks.includes('direct_manager'));
  const broken = structuredClone(profile);
  delete broken.values.brand;
  broken.values.legal_name.fact_ids = ['ZZ'];
  const result = await validateCustomerProfile({ card_id: 'EB1', profile: broken }, { packs });
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map(error => [error.code, error.path]), [['PROFILE_REQUIRED_MISSING', 'values.brand'], ['PROFILE_FACT_UNKNOWN', 'values.legal_name.fact_ids']]);
});

test('previewBooklet composes, renders and checks a profile, and a second call with the same input reuses the run', async () => {
  const runs = memoryRuns();
  const renderer = referenceRenderer('EB1-hufshs');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const run = await previewBooklet({ card_id: 'EB1', profile }, ports({ runs, renderer }));
  assert.match(run.run_id, /^run-[0-9a-f]{24}$/);
  assert.equal(run.reused, false);
  assert.deepEqual(renderer.calls, [`/runs/.staging-${run.run_id}/render`]);
  assert.deepStrictEqual(run.check, await readJson('fixtures/booklet/render/EB1-hufshs/check.json'));
  assert.deepEqual(run.card, { id: 'EB1', industry_id: 'education', version: 1, status: 'draft' });
  assert.deepEqual(run.customer, { name: '외대HS어학원', is_fictional: false });
  assert.deepEqual([run.schema, run.created_at, run.title], ['cal-booklet-run/v0.1', now.toISOString(), '마이파이소 · 외대HS어학원 본사 제안']);
  assert.equal(run.files.pages.length, 6);
  assert.ok(run.fallbacks.includes('direct_manager'));
  // The run keeps the composed IR (with the configured mascot path) and the profile it came from.
  const stored = runs.inputs.get(run.run_id);
  assert.equal(stored.ir.assets.mascot.file, MASCOT);
  assert.deepEqual(stored.profile, profile);

  const again = await previewBooklet({ card_id: 'EB1', profile: structuredClone(profile) }, ports({ runs, renderer }));
  assert.deepEqual([again.run_id, again.reused, renderer.calls.length], [run.run_id, true, 1]);
  const changed = structuredClone(profile);
  changed.values.course_name.value = '외대HS어학원 5.0 커리큘럼';
  const other = await previewBooklet({ card_id: 'EB1', profile: changed }, ports({ runs, renderer }));
  assert.notEqual(other.run_id, run.run_id);
  assert.equal(renderer.calls.length, 2);

  assert.equal((await getRun({ run_id: run.run_id }, { runs })).title, run.title);
  await assert.rejects(getRun({ run_id: 'run-000000000000000000000000' }, { runs }), { code: 'RUN_NOT_FOUND' });
});

test('draft previews bind the run ID and record to the exact draft version', async () => {
  const runs = memoryRuns();
  const renderer = referenceRenderer('EB1-hufshs');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const first = await previewBooklet({ card_id: 'EB1', profile, draft_id: 'draft-example', draft_version: 4 }, ports({ runs, renderer }));
  const second = await previewBooklet({ card_id: 'EB1', profile, draft_id: 'draft-example', draft_version: 5 }, ports({ runs, renderer }));
  assert.deepEqual([first.draft_id, first.draft_version], ['draft-example', 4]);
  assert.notEqual(first.run_id, second.run_id);
  assert.equal(second.draft_version, 5);
});

test('previewBooklet needs the shared mascot path and stamps the run with the current time by default', async () => {
  const renderer = referenceRenderer('EB1-hufshs');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const codeVersion = async () => 'code-1';
  await assert.rejects(previewBooklet({ card_id: 'EB1', profile }, { packs, featureLedger, renderer, runs: memoryRuns(), hash, codeVersion }), { code: 'TEMPLATE_UNKNOWN_VALUE' });
  assert.equal(renderer.calls.length, 0);
  const before = Date.now();
  const run = await previewBooklet({ card_id: 'EB1', profile }, { packs, featureLedger, renderer, runs: memoryRuns(), hash, codeVersion, assets: { shared: { R6: MASCOT } } });
  assert.ok(Date.parse(run.created_at) >= before, run.created_at);
});

test('previewBooklet refuses an invalid profile before rendering', async () => {
  const runs = memoryRuns();
  const renderer = referenceRenderer('EB1-hufshs');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  delete profile.values.brand;
  await assert.rejects(previewBooklet({ card_id: 'EB1', profile }, ports({ runs, renderer })), error => error.code === 'PROFILE_INVALID' && error.details.errors[0].code === 'PROFILE_REQUIRED_MISSING');
  assert.deepEqual([renderer.calls.length, runs.stored.size], [0, 0]);
});

test('the run ID covers the card state, the profile, the asset files, the code and the ledger, so a preview never returns a stale run', async () => {
  const runs = memoryRuns();
  const renderer = referenceRenderer('EB1-hufshs');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  let code = 'code-1';
  let ledger = ledgerIds;
  const approved = { loadCard: async id => { const loaded = await packs.loadCard(id); return { ...loaded, card: { ...loaded.card, status: 'approved', version: 2 } }; } };
  const preview = (input, extra) => previewBooklet(input, ports({ runs, renderer, codeVersion: async () => code, featureLedger: { ids: async () => ledger }, ...extra }));
  const run = extra => preview({ card_id: 'EB1', profile }, extra);
  const seen = new Set([(await run()).run_id]);
  const expectNew = (label, result) => {
    assert.equal(result.reused, false, label);
    assert.ok(!seen.has(result.run_id), label);
    seen.add(result.run_id);
  };
  expectNew('card status and version', await run({ packs: approved }));
  renderer.assetFingerprint = 'assets-2';
  expectNew('asset file contents', await run());
  code = 'code-2';
  expectNew('renderer and check code', await run());
  ledger = [...ledgerIds, 'N99'];
  expectNew('feature ledger', await run());
  const extra = structuredClone(profile);
  extra.values.extra_note = { value: '카드가 읽지 않는 값', fact_ids: ['F1'] };
  const withExtra = await preview({ card_id: 'EB1', profile: extra });
  expectNew('profile values that the card does not read', withExtra);
  assert.deepEqual(withExtra.unused, ['extra_note']);
  assert.deepEqual(runs.inputs.get(withExtra.run_id).profile, extra);
  assert.equal((await run()).reused, true, 'unchanged inputs reuse the stored run');
});

test('previewBooklet discards the staged folder when rendering or checking fails', async () => {
  const runs = memoryRuns();
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const renderer = { fingerprint: async () => 'assets-1', render: async () => { throw new Error('browser crashed'); } };
  await assert.rejects(previewBooklet({ card_id: 'EB1', profile }, ports({ runs, renderer })), /browser crashed/);
  assert.equal(runs.discarded.length, 1);
  assert.match(runs.discarded[0][1], /^\/runs\/\.staging-run-[0-9a-f]{24}\/render$/);
  assert.equal(runs.stored.size, 0);
});
