import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateCardDraft } from '../packages/booklet/domain/card-draft.mjs';
import { reviewSixPageCriteria } from '../packages/booklet/domain/review-criteria.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { master } from './helpers/booklet-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const folder = path.join(root, 'fixtures/booklet/drafts/retail/CR1');
const readYaml = async file => parse(await fs.readFile(path.join(folder, file), 'utf8'));
const readProfile = async name => JSON.parse(await fs.readFile(path.join(folder, `profile-${name}.json`), 'utf8'));

test('retail CR1 draft composes for three fictional stores and meets the six-page review roles', async () => {
  const [pack, card, profiles] = await Promise.all([readYaml('pack.yaml'), readYaml('card.yaml'), Promise.all(['maru', 'starlight', 'sunrise'].map(readProfile))]);
  // The proposed warning reasons belong to the original v1 draft and comparison catalogue.
  const otherCards = [];
  for (const other of await new YamlPackRepository({ root }).allCards()) {
    otherCards.push(other.version > 1 ? parse(await fs.readFile(path.join(root, 'master/packs', other.industry_id, 'history', other.id, 'v1.yaml'), 'utf8')) : other);
  }
  const result = validateCardDraft({ pack, card }, {
    profiles,
    assets: { scenes: Object.fromEntries(Object.entries(card.scenes).map(([key, file]) => [key, path.join('master/packs/retail', file)])), shared: { R6: 'mascot.png' } },
    usableFeatureIds: master.ledger.features.filter(feature => ['provided', 'planned'].includes(feature.status)).map(feature => feature.id),
    forbiddenPhrases: master.charter.checks.forbidden_phrases,
    withheldPhrases: master.charter.boundary_cases.items.flatMap(item => item.withheld_phrases),
    otherCards,
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.irs.length, 3);
  const proposed = JSON.parse(await fs.readFile(path.join(folder, 'reviewed-warnings-proposed.json'), 'utf8'));
  assert.equal(proposed.length, result.warnings.length);
  for (const warning of result.warnings) assert.ok(proposed.some(item => item.path === warning.path && item.text === warning.text && item.other_card === warning.other_card && item.reason.trim()), warning.path);
  for (const ir of result.irs) {
    assert.equal(ir.cards.hero, 'CR1');
    assert.equal(ir.company.industry_id, 'retail');
    assert.equal(ir.company.entity_role, 'franchisee');
    assert.deepEqual(reviewSixPageCriteria(ir), { passed: true, problems: [] });
  }
});
