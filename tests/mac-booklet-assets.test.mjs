import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { doctorBookletAssets } from '../scripts/mac/cli.mjs';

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
