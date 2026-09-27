import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSixPagePlan, fixtureSixPagePlan, sixPagePlanJsonSchema } from '../packages/orchard/six-page-plan.mjs';
import { analyzeCustomer } from '../packages/orchard/index.mjs';
import { analyzeRepositoryEvidence } from '../packages/orchard/repository.mjs';
import { master } from './helpers/booklet-fixture.mjs';

const segment = { industry_id: 'education', subsegment_id: 'foreign_language_academy', entity_role: 'franchise_headquarters', size_band: 'S2' };
const cards = [
  { id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'approved', slots: { brand: { required: true }, site_total: {} } },
  { id: 'EB2', industry_id: 'education', segment_id: 'math_academy', perspective: 'franchise_headquarters', status: 'approved', slots: {} },
  { id: 'EB3', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'draft', slots: {} },
];
const facts = [{ id: 'F1', kind: 'store_count', value: 47, text: '사업장 47곳', source_url: 'https://example.com/' }];

test('the six-page plan requires one approved card matching industry, role and detailed segment', () => {
  const plan = fixtureSixPagePlan({ segment, cards, facts, approvedCardIds: ['EB1'] });
  assert.equal(plan.hero_card_id, 'EB1');
  assert.equal(Object.hasOwn(plan, 'supporting_card_ids'), false);
  assert.deepEqual(checkSixPagePlan(plan, { segment, cards, facts, approvedCardIds: ['EB1'] }), { errors: [], hold: null });
  const schema = sixPagePlanJsonSchema({ segment, cards, approvedCardIds: ['EB1'] });
  assert.deepEqual(schema.properties.hero_card_id.enum, ['EB1']);
  assert.equal(Object.hasOwn(schema.properties, 'supporting_card_ids'), false);
});

test('unknown evidence, supporting cards and a mismatched segment are refused', () => {
  const plan = fixtureSixPagePlan({ segment, cards, facts, approvedCardIds: ['EB1'] });
  const unknown = { ...plan, slots: [{ slot: 'site_total', value: 47, evidence_ids: ['F99'] }], supporting_card_ids: ['EB2'] };
  const codes = checkSixPagePlan(unknown, { segment, cards, facts, approvedCardIds: ['EB1'] }).errors.map(item => item.code);
  assert.ok(codes.includes('PLAN_SUPPORTING_FORBIDDEN'));
  assert.ok(codes.includes('PLAN_EVIDENCE'));
  assert.equal(checkSixPagePlan({ ...plan, segment: { ...segment, subsegment_id: 'math_academy' } }, { segment, cards, facts, approvedCardIds: ['EB1'] }).hold.code, 'SEGMENT_MISMATCH');
  assert.ok(checkSixPagePlan({ ...plan, hero_card_id: 'EB3' }, { segment, cards, facts, approvedCardIds: ['EB1'] }).errors.some(item => item.code === 'CARD_NOT_ALLOWED'));
});

test('fixture Orchard uses the six-page contract without a second card or model call', async () => {
  const result = await analyzeCustomer({ master, mode: 'fixture', format: 'booklet-6p', account: { id: 'academy', name: '가상어학원' }, facts, segment, cards, approvedCardIds: ['EB1'] });
  assert.equal(result.plan.hero_card_id, 'EB1');
  assert.equal(Object.hasOwn(result.plan, 'supporting_card_ids'), false);
  assert.equal(result.model_calls, 0);
});

test('repository analysis refuses an AI-call budget too small for the evidence batch', async () => {
  let called = false;
  await assert.rejects(analyzeRepositoryEvidence({
    repo: { sources: [{ id: 'R1', file: 'src/product.mjs', text: 'product' }], inventory: [], coverage: {}, commit: 'a'.repeat(40) },
    ai: { calls: 0, limit: 1, ask: async () => { called = true; } },
    out: '.', context: {},
  }), { code: 'ORCHARD_BUDGET_REQUIRED' });
  assert.equal(called, false);
});
