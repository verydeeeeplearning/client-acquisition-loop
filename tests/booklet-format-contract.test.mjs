import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBookletIr } from '../packages/booklet/compose.mjs';
import { createBookletFormatHandlers } from '../packages/prep/booklet-formats.mjs';
import { master } from './helpers/booklet-fixture.mjs';
import { masterRelease } from '../packages/master/release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const samples = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/samples.json'), 'utf8'));
const sample = samples.samples.find(item => item.hero === 'B3');
const company = samples.companies.find(item => item.id === sample.company);
const v1Ir = composeBookletIr({ master, mode: 'fixture', company: company.company, facts: company.facts, plan: { hero_card_id: 'B3', supporting_card_ids: sample.supporting, slots: company.slots, scene_adjustments: sample.scene_adjustments ?? [] } });
const sixIr = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/golden/EB1-fictional-academy.ir.json'), 'utf8'));
const url = 'https://cal.example.test/p/test-token';
sixIr.sender.company = '테스트 회사';
sixIr.sender.contact = 'ops@example.test';
sixIr.pages[5].qr.url = url;
sixIr.pages[5].link.url = url;

const card = { id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'approved' };
const handlers = createBookletFormatHandlers({ sixPage: { approvedCards: async () => [card] }, env: { CAL_PUBLIC_BASE_URL: 'https://cal.example.test' }, packIdentity: () => ({ token: 'test-token' }) });
const cases = [
  { format: 'booklet-v1', ir: v1Ir, segment: { industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters', size_band: 'S2' }, hero: 'B3', expectedSupporting: sample.supporting },
  { format: 'booklet-6p', ir: sixIr, segment: { industry_id: 'education', subsegment_id: 'foreign_language_academy', entity_role: 'franchise_headquarters', size_band: 'S2' }, hero: 'EB1', expectedSupporting: [] },
];

for (const entry of cases) {
  test(`${entry.format} implements the shared planning, review, email and readiness contract`, async () => {
    const handler = handlers[entry.format];
    assert.deepEqual(Object.keys(handler).sort(), ['cards', 'criteria', 'emailNumbers', 'manifestFields', 'validateReady'].sort());
    const config = { mode: 'fixture', releases: { proposal_format: entry.format }, booklet: { approved_cards: { education: ['EB1'] } } };
    const candidates = await handler.cards({ content: master, segment: entry.segment, account: { industry_id: entry.segment.industry_id }, config });
    assert.ok(candidates.some(candidate => candidate.id === entry.hero));
    const criteria = handler.criteria(entry.ir, { content: master, config });
    assert.equal(typeof criteria.passed, 'boolean');
    assert.ok(Array.isArray(criteria.problems));
    const numbers = handler.emailNumbers({ version: { ir: entry.ir, profile: { values: {} } }, member: { research: { facts: [] } }, content: master, config });
    assert.ok(numbers instanceof Set);
    const fields = handler.manifestFields({ plan: { supporting_card_ids: sample.supporting }, ir: entry.ir });
    assert.deepEqual(Object.keys(fields).sort(), (entry.format === 'booklet-6p' ? ['features_used', 'planned_feature_ids', 'supporting_card_ids'] : ['planned_feature_ids', 'supporting_card_ids']));
    assert.deepEqual(fields.supporting_card_ids, entry.expectedSupporting);
    const files = [...Array.from({ length: 6 }, (_, i) => ({ name: `page-0${i + 1}.png`, kind: 'booklet_page', mime: 'image/png' })), { kind: 'booklet_pdf', name: 'booklet.pdf', mime: 'application/pdf' }];
    const input = { latest: { checks: { ok: true }, render: { pdf_pages: 6 }, ir: entry.ir }, files, member: {}, config };
    assert.equal(handler.validateReady(input), undefined);
    if (entry.format === 'booklet-6p') {
      for (const bad of [files.toReversed(), files.map((file, i) => i ? file : { ...file, mime: 'image/jpeg' }), files.map((file, i) => i ? file : { ...file, name: 'page-02.png' })]) assert.throws(() => handler.validateReady({ ...input, files: bad }), { code: 'ARTIFACT_INVALID' });
    }
  });
}

test('T07/T08: six-page used features are separate from frozen planned features', () => {
  const product = masterRelease(master);
  const used = ['F01', 'F02', 'TSK', 'ONB'];
  const fields = handlers['booklet-6p'].manifestFields({ ir: { features_used: used }, product });
  assert.deepEqual(fields.features_used, used);
  assert.deepEqual(fields.planned_feature_ids, []);
  const planned = product.features.find(feature => feature.status === 'planned');
  assert.ok(planned);
  assert.deepEqual(handlers['booklet-6p'].manifestFields({ ir: { features_used: [...used, planned.id] }, product }).planned_feature_ids, [planned.id]);
});
