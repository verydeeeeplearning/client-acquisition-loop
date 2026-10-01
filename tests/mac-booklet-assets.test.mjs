import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { doctorBookletAssets } from '../scripts/mac/cli.mjs';
import { APPROVED_BROCHURE_PIN } from '../packages/booklet/product-brochure/render.mjs';

test('Mac doctor checks the six-page font and mascot at the configured StoreManager root', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-mac-assets-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const release = path.join(directory, 'release');
  const storeManagerRoot = path.join(directory, 'existing-storemanager');
  const config = { assets: { storemanager_root: storeManagerRoot } };
  await assert.rejects(doctorBookletAssets({ release, root: directory, config, proposalFormat: 'booklet-6p' }), { code: 'BOOKLET_ASSET_MISSING' });
  const resolver = new AssetResolver({ root: release, storeManagerRoot });
  await fs.mkdir(path.dirname(resolver.font), { recursive: true });
  await fs.writeFile(resolver.font, 'font');
  await fs.mkdir(path.dirname(resolver.shared.R6), { recursive: true });
  await fs.writeFile(resolver.shared.R6, '');
  await assert.rejects(doctorBookletAssets({ release, root: directory, config, proposalFormat: 'booklet-6p' }), { code: 'BOOKLET_ASSET_MISSING' });
  await fs.writeFile(resolver.shared.R6, 'mascot');
  const result = await doctorBookletAssets({ release, root: directory, config, proposalFormat: 'booklet-6p' });
  assert.equal(result.checked, true);
  assert.equal(result.storemanager_root, storeManagerRoot);
  assert.deepEqual(await doctorBookletAssets({ release, root: directory, config, proposalFormat: 'booklet-v1' }), { checked: false });
});

test('T50: full campaign doctor verifies the fixed brochure without writing a cache', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-doctor-brochure-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const release = path.join(directory, 'release'), storeManagerRoot = path.join(directory, 'storemanager');
  const assets = new AssetResolver({ root: release, storeManagerRoot });
  for (const file of [assets.font, path.resolve(release, assets.shared.R6)]) {
    await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, 'component asset');
  }
  const campaign = { releases: { proposal_format: 'booklet-6p' }, booklet: { product_brochure_version: APPROVED_BROCHURE_PIN.version, product_brochure_sha256: APPROVED_BROCHURE_PIN.sha256 } };
  const options = { release, root: directory, config: { assets: { storemanager_root: storeManagerRoot } }, proposalFormat: 'booklet-6p', campaign };
  await assert.rejects(doctorBookletAssets(options), { code: 'PRODUCT_BROCHURE_MISSING' });
  const files = ['fixtures/booklet/product-brochure/content.json', 'packages/booklet/product-brochure/html.mjs', 'output/pdf/product-brochure/product-brochure.pdf', 'output/pdf/product-brochure/manifest.json', 'output/pdf/product-brochure/pdf-check.json'];
  for (const file of files) {
    const target = path.join(release, file); await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(new URL('../' + file, import.meta.url), target);
  }
  const before = (await fs.readdir(directory, { recursive: true })).sort();
  const result = await doctorBookletAssets(options);
  assert.deepEqual(result.brochure, { version: APPROVED_BROCHURE_PIN.version, sha256: APPROVED_BROCHURE_PIN.sha256, pages: 10 });
  assert.deepEqual((await fs.readdir(directory, { recursive: true })).sort(), before, 'doctor must not create a cache or regenerate the PDF');
  for (const [file, change, code] of [
    [files[0], 'changed source', 'PRODUCT_BROCHURE_STALE'],
    [files[1], 'changed renderer', 'PRODUCT_BROCHURE_STALE'],
    [files[2], 'changed PDF', 'ARTIFACT_CHANGED'],
    [files[3], null, 'PRODUCT_BROCHURE_MISSING'],
    [files[4], '{invalid', 'PRODUCT_BROCHURE_INVALID'],
  ]) {
    const target = path.join(release, file), original = await fs.readFile(target);
    try {
      if (change === null) await fs.unlink(target); else await fs.writeFile(target, change);
      await assert.rejects(doctorBookletAssets(options), { code });
    } finally { await fs.writeFile(target, original); }
  }
  await assert.rejects(doctorBookletAssets({ ...options, campaign: { ...campaign, booklet: {} } }), { code: 'PRODUCT_BROCHURE_REQUIRED' });
  await assert.rejects(doctorBookletAssets({ ...options, campaign: { ...campaign, booklet: { ...campaign.booklet, product_brochure_sha256: '0'.repeat(64) } } }), { code: 'PRODUCT_BROCHURE_VERSION_CHANGED' });
});
