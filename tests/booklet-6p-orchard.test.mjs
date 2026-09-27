import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { draftProfile } from '../packages/booklet/application/draft-profile.mjs';
import { fixtureSixPagePlan } from '../packages/orchard/six-page-plan.mjs';
import { seedBooklet, researchFacts } from './helpers/booklet-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = new YamlPackRepository({ root });
const packs = { loadCard: async id => { const loaded = await repository.loadCard(id); return { ...loaded, card: { ...loaded.card, status: 'approved' } }; } };
const sixPage = {
  approvedCards: async () => [(await packs.loadCard('B3')).card],
  draftProfile: input => draftProfile(input, { packs }),
};

test('classification and Orchard pass an approved pack card into a one-card six-page plan', async t => {
  const calls = [];
  const orchard = { analyze: async args => {
    calls.push(args);
    assert.equal(args.format, 'booklet-6p');
    assert.deepEqual(args.cards.map(card => card.id), ['B3']);
    const plan = fixtureSixPagePlan({ segment: args.segment, cards: args.cards, facts: args.facts, approvedCardIds: args.approvedCardIds });
    return { plan, hold: null, dropped: [], commit: 'FAKE', model_calls: 0, repository_reused: false };
  } };
  const ctx = await seedBooklet(t, { prepOptions: { sixPage }, orchard, configure: config => { config.releases.proposal_format = 'booklet-6p'; config.booklet = { approved_cards: { cafe_restaurant: ['B3'] } }; } });
  await ctx.service.drain({ send: false });
  const { claims: [research] } = await ctx.prep.nextWork({ stage: 'research' });
  const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts, final: true });
  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, 'B3');
  assert.equal(Object.hasOwn(analyzed.booklet_plan, 'supporting_card_ids'), false);
  assert.equal(calls.length, 1);
  const draft = await ctx.prep.draftProfile({ claim_id: analyzed.next_claim.claim_id });
  assert.equal(draft.profile.schema, 'cal-booklet-profile/v0.1');
});
