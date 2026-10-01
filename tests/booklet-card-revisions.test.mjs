import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { hash } from '../packages/core/util.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { loadBookletFixture } from '../packages/runtime/booklet-fixture.mjs';
import { fixtureSixPagePlan } from '../packages/orchard/six-page-plan.mjs';
import { tempDir } from './helpers/booklet-fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = async name => JSON.parse(await fs.readFile(path.join(root, name), 'utf8'));

test('approved card revisions preserve all certified histories, scenes and fixed product conditions', async () => {
  const snapshot = await new YamlPackRepository({ root }).snapshot(['GCAF', 'CR1']);
  for (const { card, approval, industry_id } of snapshot.inputs) {
    const expectedVersion = card.id === 'GCAF' ? 4 : 3;
    assert.equal(card.version, expectedVersion);
    assert.equal(approval.scenes.length, 3);
    for (let version = 1; version < expectedVersion; version++) {
      const old = await fs.readFile(path.join(root, 'master/packs', industry_id, 'history', card.id, 'v' + version + '.yaml'));
      const certified = await read('master/packs/' + industry_id + '/approvals/' + card.id + '-v' + version + '.json');
      assert.equal(hash(old), certified.card_sha256);
    }
    const previous = parse(await fs.readFile(path.join(root, 'master/packs', industry_id, 'history', card.id, 'v2.yaml'), 'utf8'));
    for (const key of ['perspective', 'segment_id', 'features_used', 'scenes']) assert.deepEqual(card[key], previous[key]);
    assert.deepEqual(card.ir.approved_values, previous.ir.approved_values);
    assert.equal(card.ir.pages[0].descriptor, previous.ir.pages[0].descriptor);
    const revision = await read('fixtures/booklet/revisions/20261001/' + card.id + '-v' + expectedVersion + '.json');
    for (const update of revision.updates) {
      let value = card;
      for (const key of update.path) value = value[key];
      assert.deepEqual(value, update.value);
    }
  }
});

test('CR1 uses recorded operating observation on the pain page and retains the opening-hours slot', async t => {
  const fixture = await loadBookletFixture({ cases: ['CR1'] });
  const account = { ...fixture.accounts[0], is_fictional: true };
  const facts = fixture.facts[account.id];
  const segment = { industry_id: 'retail', subsegment_id: 'convenience_store', entity_role: 'franchisee', size_band: 'L1' };
  const service = createBookletService({ root, dataDir: await tempDir(t, 'revision-profile') });
  const captured = await service.snapshot(['CR1']);
  const card = captured.inputs[0].card;
  assert.equal(card.slots.observed_note.required, undefined);
  assert.deepEqual(card.slots.opening_hours, { label: '영업시간', needs_text: true });
  const plan = fixtureSixPagePlan({ segment, cards: [card], facts, approvedCardIds: ['CR1'] });
  const draft = await service.draftProfile({ account, segment, facts, plan }, captured);
  const composed = await service.composeRecordedProfile({ account, segment, facts, plan, profile: draft.profile, sender: fixture.config.booklet.sender, is_fictional: true }, captured);
  const observed = facts.filter(fact => fact.kind === 'observation').at(-1);
  assert.deepEqual(composed.ir.pages[1].observed, { text: observed.text, evidence_ids: [observed.id] });
  assert.deepEqual(composed.profile.values.opening_hours.fact_ids, [facts.find(fact => fact.kind === 'business_hours').id]);
});
