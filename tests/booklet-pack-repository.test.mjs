import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('lists the packs and their cards from master/packs', async () => {
  const packs = await new YamlPackRepository({ root }).listPacks();
  const byIndustry = Object.fromEntries(packs.map(p => [p.industry_id, p]));
  assert.deepEqual(byIndustry.education.cards.map(c => [c.id, c.perspective, c.status]), [['EB1', 'franchise_headquarters', 'draft']]);
  assert.deepEqual(byIndustry.cafe_restaurant.cards.map(c => [c.id, c.perspective, c.status]), [['B3', 'franchise_headquarters', 'draft']]);
});

test('loads a card with its pack and resolves scene files relative to the repository root', async () => {
  const { pack, card, assets } = await new YamlPackRepository({ root }).loadCard('B3');
  assert.equal(pack.industry_id, 'cafe_restaurant');
  assert.equal(pack.site_nouns.franchise_headquarters, '매장');
  assert.equal(card.id, 'B3');
  assert.deepEqual(assets.scenes, {
    before: 'master/packs/cafe_restaurant/scenes/B3/before.png',
    after: 'master/packs/cafe_restaurant/scenes/B3/after.png',
    compare: 'master/packs/cafe_restaurant/scenes/B3/compare.png',
  });
});

test('reports unknown cards and malformed packs with codes', async t => {
  const repository = new YamlPackRepository({ root });
  await assert.rejects(repository.loadCard('ZZ9'), { code: 'CARD_NOT_FOUND' });

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-packs-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const packDir = path.join(temp, 'master/packs/broken');
  await fs.mkdir(path.join(packDir, 'cards'), { recursive: true });
  await fs.writeFile(path.join(packDir, 'pack.yaml'), 'schema: other/v9\nindustry_id: broken\ncards: [Q1]\n');
  await assert.rejects(new YamlPackRepository({ root: temp }).listPacks(), { code: 'PACK_SCHEMA' });

  await fs.writeFile(path.join(packDir, 'pack.yaml'), 'schema: cal-booklet-pack/v0.1\nindustry_id: broken\ncount_unit: 곳\nsite_nouns: {franchise_headquarters: 매장}\ndescriptor_noun: 매장\ncards: [Q1]\n');
  await fs.writeFile(path.join(packDir, 'cards/Q1.yaml'), 'schema: cal-booklet-card/v0.1\nid: Q2\n');
  await assert.rejects(new YamlPackRepository({ root: temp }).loadCard('Q1'), { code: 'CARD_ID_MISMATCH' });

  await fs.writeFile(path.join(packDir, 'cards/Q1.yaml'), 'schema: cal-booklet-card/v0.1\nid: Q1\nscenes: {before: ../../../outside.png}\n');
  await assert.rejects(new YamlPackRepository({ root: temp }).loadCard('Q1'), { code: 'PACK_PATH_OUTSIDE' });

  await fs.writeFile(path.join(packDir, 'cards/Q1.yaml'), 'schema: [unclosed\n');
  await assert.rejects(new YamlPackRepository({ root: temp }).loadCard('Q1'), { code: 'PACK_YAML' });
});
