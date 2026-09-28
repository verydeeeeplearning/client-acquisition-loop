import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { parse } from 'yaml';
import { buildGeneralCard, generalProfiles, readGeneralCatalogue } from '../scripts/booklet-general.mjs';
import { validateCardDraft } from '../packages/booklet/domain/card-draft.mjs';
import { composeBooklet } from '../packages/booklet/domain/compose.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { approvedSixPageCards } from '../packages/orchard/six-page-plan.mjs';
import { fileURLToPath } from 'node:url';

test('all seven general booklets reuse their card for three profiles using only provided features', async () => {
  const catalogue = await readGeneralCatalogue();
  const taxonomy = JSON.parse(await fs.readFile(new URL('../config/taxonomy.default.json', import.meta.url), 'utf8'));
  const ledger = parse(await fs.readFile(new URL('../master/feature-ledger.yaml', import.meta.url), 'utf8'));
  const provided = ledger.features.filter(feature => feature.status === 'provided').map(feature => feature.id);
  assert.deepEqual(catalogue.map(spec => spec.industry_id).sort(), taxonomy.categories.map(category => category.id).sort());
  for (const spec of catalogue) {
    const card = buildGeneralCard(spec);
    const pack = { schema: 'cal-booklet-pack/v0.1', industry_id: spec.industry_id, site_nouns: { independent_business: spec.site }, count_unit: '곳', descriptor_noun: spec.descriptor ?? spec.site };
    const profiles = generalProfiles(spec);
    const assets = { shared: { R6: 'mascot.png' }, scenes: Object.fromEntries(['before', 'after', 'photos'].map(key => [key, `${key}.jpg`])) };
    const result = validateCardDraft({ pack, card }, { profiles, assets, usableFeatureIds: provided });
    assert.deepEqual(result.errors, [], spec.card_id);
    assert.equal(result.irs.length, 3);
    for (const ir of result.irs) {
      assert.equal(ir.pages.length, 6);
      assert.equal(ir.pages[5].qr, null);
      assert.equal(ir.pages[5].link, null);
      assert.ok(!JSON.stringify([ir.pages, ir.chrome]).includes('[발신 회사명]'));
    }
    const real = composeBooklet({ pack, card, assets, profile: { ...profiles[0], is_fictional: false } }).ir;
    assert.ok(real.pages[5].qr.placeholder);
    assert.ok(real.pages[5].footer.includes('[연락처]'));
  }
  const professional = catalogue.find(spec => spec.industry_id === 'professional_services');
  assert.equal(professional.review_only, true);
  assert.equal(buildGeneralCard(professional).status, 'draft');
  assert.deepEqual(professional.segment_variants, []);
});

test('installed general cards select supported segments while professional services remain excluded', async () => {
  const repository = new YamlPackRepository({ root: fileURLToPath(new URL('../', import.meta.url)) });
  const cards = await repository.allCards();
  for (const spec of await readGeneralCatalogue()) {
    const segment = { industry_id: spec.industry_id, entity_role: 'independent_business', subsegment_id: spec.segment_id };
    const allowed = approvedSixPageCards({ segment, cards, approvedCardIds: [spec.card_id] });
    assert.equal(allowed.length, spec.review_only ? 0 : 1, spec.card_id);
    assert.deepEqual(approvedSixPageCards({ segment: { ...segment, subsegment_id: 'unsupported_segment' }, cards, approvedCardIds: [spec.card_id] }), []);
  }
});
