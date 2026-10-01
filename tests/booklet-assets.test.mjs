import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { hash } from '../packages/core/util.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const MASCOT = 'vendor/storemanager/archive/design/캐릭터/Graphics/Revision-Glasses-No-Headset/mypieso-glasses-rev6-app-icon.png';

test('the bundled R6 bytes match the existing approved product asset', async () => {
  assert.equal(hash(await fs.readFile(path.join(root, MASCOT))), '00865c9c6c43ed7b9686efb0ea3d35e6053626a4f0dad87b37ab32ef99547c79');
});

test('the font and unchanged mascot are package-local, with repository-relative paths', () => {
  const assets = new AssetResolver({ root });
  assert.deepEqual(assets.shared, { R6: MASCOT });
  // The v0.7 merge added Pretendard to assets/fonts (the same SHA-256 as the StoreManager copy), so the font needs no checkout.
  assert.equal(assets.font, path.join(root, 'assets/fonts/PretendardVariable.woff2'));
  assert.equal(new AssetResolver({ root, fontPath: 'fonts/other.woff2' }).font, path.join(root, 'fonts/other.woff2'));
});

test('a StoreManager checkout outside the repository gives absolute shared paths and becomes an asset root', async () => {
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-storemanager-'));
  const assets = new AssetResolver({ root, storeManagerRoot: outside });
  assert.equal(assets.shared.R6, path.join(outside, 'archive/design/캐릭터/Graphics/Revision-Glasses-No-Headset/mypieso-glasses-rev6-app-icon.png'));
  assert.equal(assets.resolve(assets.shared.R6, 'assets.mascot.file'), assets.shared.R6);
  assert.deepEqual((await assets.missing()).map(item => item.name), ['R6']);
  await fs.mkdir(path.dirname(assets.shared.R6), { recursive: true });
  await fs.writeFile(assets.shared.R6, 'x');
  assert.deepEqual(await assets.missing(), []);
  const noFont = new AssetResolver({ root, storeManagerRoot: outside, fontPath: path.join(outside, 'fonts/missing.woff2') });
  assert.deepEqual((await noFont.missing()).map(item => item.name), ['font']);
  await fs.rm(outside, { recursive: true, force: true });
});

test('resolve accepts image files inside the asset roots only', () => {
  const assets = new AssetResolver({ root });
  assert.equal(assets.resolve('master/packs/education/scenes/EB1/before.png', 'assets.scenes.before'), path.join(root, 'master/packs/education/scenes/EB1/before.png'));
  assert.throws(() => assets.resolve('../outside/before.png', 'assets.scenes.before'), { code: 'RENDER_ASSET_OUTSIDE' });
  assert.throws(() => assets.resolve(path.join(os.tmpdir(), 'before.png'), 'assets.scenes.before'), { code: 'RENDER_ASSET_OUTSIDE' });
  assert.throws(() => assets.resolve('master/packs/education/pack.yaml', 'assets.scenes.before'), { code: 'RENDER_ASSET_MISSING' });
  assert.throws(() => assets.resolve(undefined, 'assets.mascot.file'), { code: 'RENDER_ASSET_MISSING' });
  const extra = new AssetResolver({ root, extraRoots: [os.tmpdir()] });
  assert.equal(extra.resolve(path.join(os.tmpdir(), 'before.png'), 'assets.scenes.before'), path.join(os.tmpdir(), 'before.png'));
});

test('the repository root is required', () => {
  assert.throws(() => new AssetResolver({}), { code: 'ASSET_CONFIG' });
});
