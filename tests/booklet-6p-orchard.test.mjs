import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureSixPagePlan } from '../packages/orchard/six-page-plan.mjs';
import { seedBooklet, now } from './helpers/booklet-fixture.mjs';
import { loadBookletFixture } from '../packages/runtime/booklet-fixture.mjs';

test('classification and Orchard pass an approved pack card into a one-card six-page plan', async t => {
  const calls = [];
  const orchard = { analyze: async args => {
    calls.push(args);
    assert.equal(args.format, 'booklet-6p');
    assert.deepEqual(args.cards.map(card => card.id), ['GCAF']);
    const plan = fixtureSixPagePlan({ segment: args.segment, cards: args.cards, facts: args.facts, approvedCardIds: args.approvedCardIds });
    return { plan, hold: null, dropped: [], commit: 'FAKE', model_calls: 0, repository_reused: false };
  } };
  const fixture = await loadBookletFixture({ cases: ['GCAF'], now });
  const ctx = await seedBooklet(t, { release: fixture.release, account: fixture.accounts[0], orchard, configure: config => Object.assign(config, fixture.config) });
  await ctx.service.drain({ send: false });
  const { claims: [research] } = await ctx.prep.nextWork({ stage: 'research' });
  const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: fixture.facts[fixture.accounts[0].id], final: true });
  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, 'GCAF');
  assert.equal(Object.hasOwn(analyzed.booklet_plan, 'supporting_card_ids'), false);
  assert.equal(calls.length, 1);
  const draft = await ctx.prep.draftProfile({ claim_id: analyzed.next_claim.claim_id });
  assert.equal(draft.profile.schema, 'cal-booklet-profile/v0.1');
});
