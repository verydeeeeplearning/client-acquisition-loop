import test from 'node:test';
import assert from 'node:assert/strict';
import { master, seedBooklet, tempDir } from './helpers/booklet-fixture.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { hash } from '../packages/core/util.mjs';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { parse, stringify } from 'yaml';
import { APPROVED_BROCHURE_PIN } from '../packages/booklet/product-brochure/render.mjs';

const root = path.resolve(import.meta.dirname, '..');
const repository = new YamlPackRepository({ root });
const { card } = await repository.loadCard('GCAF');
const { inputs: packInputs } = await repository.snapshot(['GCAF']);

for (const field of ['card', 'pack', 'scene']) {
  test(`T10/T11/T12: immutable release identity includes frozen ${field} input`, () => {
    const first = masterRelease(master, { sixPageCards: [card], packInputs });
    const changed = structuredClone(packInputs);
    if (field === 'card') changed[0].card.ir.pages[0].headline[0] += ' changed';
    if (field === 'pack') changed[0].pack.descriptor_noun += ' changed';
    if (field === 'scene') changed[0].scenes[0].sha256 = '0'.repeat(64);
    const next = masterRelease(master, { sixPageCards: [card], packInputs: changed });
    assert.notEqual(next.id, first.id);
    assert.notEqual(next.master.pack_content_hash, first.master.pack_content_hash);
    assert.equal(first.master.pack_fingerprint_version, 'cal-booklet-pack-inputs/v1');
    assert.deepEqual(first.master.pack_inputs, packInputs);
  });
}

test('T13: snapshot identity excludes unrelated drafts, enumeration and absolute checkout paths', async t => {
  const repository = new YamlPackRepository({ root });
  const baseline = await repository.snapshot(['GCAF', 'CR1']);
  const copy = await tempDir(t, 'portable-fingerprint');
  for (const industry of ['retail', 'cafe_restaurant']) await fs.cp(path.join(root, 'master/packs', industry), path.join(copy, 'master/packs', industry), { recursive: true });
  const packFile = path.join(copy, 'master/packs/cafe_restaurant/pack.yaml');
  const pack = parse(await fs.readFile(packFile, 'utf8'));
  pack.cards.push('DRAFT9');
  await fs.writeFile(packFile, stringify(pack, { lineWidth: 0 }));
  await fs.writeFile(path.join(copy, 'master/packs/cafe_restaurant/cards/DRAFT9.yaml'), 'this unselected draft is intentionally not parsed');
  const moved = await new YamlPackRepository({ root: copy }).snapshot(['CR1', 'GCAF']);
  assert.equal(moved.content_hash, baseline.content_hash);
  assert.deepEqual(moved.inputs, baseline.inputs);
});

test('T15: composition and renderer use captured approved objects and bytes after their source changes', async t => {
  const copy = await tempDir(t, 'snapshot-inputs');
  await fs.cp(path.join(root, 'master/packs/cafe_restaurant'), path.join(copy, 'master/packs/cafe_restaurant'), { recursive: true });
  let observed;
  const service = createBookletService({ root: copy, dataDir: path.join(copy, 'data'), renderer: { render: async (_ir, _folder, { sceneBytes }) => {
    observed = hash(sceneBytes.get('before'));
    throw Object.assign(new Error('Renderer port captured its input'), { code: 'TEST_CAPTURED_BYTES' });
  } } });
  const snapshot = await service.snapshot(['GCAF']);
  const product = masterRelease(master, { packInputs: snapshot.inputs });
  const verified = await service.verifyFrozen(product);
  const account = { name: 'Fictional cafe', industry_id: 'cafe_restaurant' };
  const segment = { industry_id: 'cafe_restaurant', entity_role: 'independent_business', subsegment_id: 'coffee_beverage', size_band: 'L1' };
  const facts = [{ id: 'F1', text: account.name, value: account.name, source_url: 'https://cafe.example.invalid/' }];
  const plan = { hero_card_id: 'GCAF', slots: [] };
  const draft = await service.draftProfile({ account, segment, facts, plan }, verified);
  const original = verified.inputs[0];
  const changedCard = structuredClone(original.card);
  changedCard.ir.pages[0].headline = ['Not the approved headline'];
  await fs.writeFile(path.join(copy, original.card_path), stringify(changedCard));
  await fs.writeFile(path.join(copy, original.scenes.find(scene => scene.key === 'before').path), 'changed after validation');
  const composed = await service.composeRecordedProfile({ account, segment, facts, plan, profile: draft.profile, is_fictional: true }, verified);
  assert.notDeepEqual(composed.ir.pages[0].headline, changedCard.ir.pages[0].headline);
  await assert.rejects(service.renderAndCheck({ ir: composed.ir, outDir: path.join(copy, 'render'), snapshot: verified }), { code: 'TEST_CAPTURED_BYTES' });
  assert.equal(observed, original.scenes.find(scene => scene.key === 'before').sha256);
  await assert.rejects(service.verifyFrozen(product), { code: 'PACK_RELEASE_CHANGED' });
});

for (const field of ['card', 'pack', 'scene']) {
  test(`T10/T11/T12: a running claim rejects a changed physical ${field} input`, async t => {
    const copy = await tempDir(t, 'pack-freeze');
    await fs.cp(path.join(root, 'master/packs/cafe_restaurant'), path.join(copy, 'master/packs/cafe_restaurant'), { recursive: true });
    const release = masterRelease(master, { sixPageCards: [card], packInputs });
    const service = createBookletService({ root: copy, dataDir: path.join(copy, 'data') });
    const ctx = await seedBooklet(t, { release, prepOptions: { master, sixPage: service }, configure: config => {
      config.releases.proposal_format = 'booklet-6p';
      config.booklet = { product_brochure_version: APPROVED_BROCHURE_PIN.version, product_brochure_sha256: APPROVED_BROCHURE_PIN.sha256, approved_cards: { cafe_restaurant: ['GCAF'] } };
    } });
    await ctx.service.drain({ send: false });
    const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
    assert.ok(claim);
    assert.equal((await ctx.prep.view({ claim_id: claim.claim_id })).stage, 'research');
    const file = path.join(copy, field === 'card' ? packInputs[0].card_path : field === 'pack' ? packInputs[0].pack_path : packInputs[0].scenes[0].path);
    if (field === 'scene') await fs.appendFile(file, Buffer.from('changed image bytes'));
    else {
      const changed = parse(await fs.readFile(file, 'utf8'));
      if (field === 'card') changed.ir.pages[0].headline[0] += ' changed';
      else changed.descriptor_noun += ' changed';
      await fs.writeFile(file, stringify(changed, { lineWidth: 0 }));
    }
    await assert.rejects(ctx.prep.view({ claim_id: claim.claim_id }), { code: 'PACK_RELEASE_CHANGED' });
    assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 0);
  });
}
