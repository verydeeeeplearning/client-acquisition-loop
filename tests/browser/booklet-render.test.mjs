import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBooklet } from '../../packages/booklet/domain/compose.mjs';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';
import { YamlPackRepository } from '../../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { PlaywrightRenderer } from '../../packages/booklet/infrastructure/playwright-renderer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const normalizeHtml = html => html.replace(/data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:<omitted>');
const present = async file => fs.access(file).then(() => true, () => false);
// The mascot belongs to the StoreManager checkout (shared asset root); the test is skipped without it or the font.
const shared = new AssetResolver({ root, fontPath: process.env.CAL_PRETENDARD_PATH || undefined });
const skip = (await shared.missing()).length ? 'StoreManager font or mascot is missing from the shared asset root' : false;

const CASES = [
  ['EB1', 'hufshs', 'EB1-hufshs'],
  ['EB1', 'fictional-academy-149', 'EB1-fictional-academy-149'],
  ['EB1', 'fictional-academy-fallback', 'EB1-fictional-academy-fallback'],
  ['B3', 'coffeenie', 'B3-coffeenie'],
];
for (const [cardId, profileName, fixture] of CASES) {
  test(`${cardId} card composed for ${profileName} renders with the reference layout`, { skip, timeout: 240000 }, async t => {
    const repository = new YamlPackRepository({ root });
    const { pack, card, assets } = await repository.loadCard(cardId);
    const { ir } = composeBooklet({ pack, card, profile: await readJson(`fixtures/booklet/profiles/${profileName}.json`), assets: { ...assets, shared: shared.shared } });
    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-render-'));
    t.after(() => fs.rm(work, { recursive: true, force: true }));
    const renderer = new PlaywrightRenderer({ root, fontPath: shared.font, cacheDir: path.join(work, 'cache'), executablePath: process.env.CAL_BROWSER_EXECUTABLE, assetRoots: shared.roots });
    const result = await renderer.render(ir, path.join(work, 'render'));
    const dir = `fixtures/booklet/render/${fixture}`;
    assert.deepStrictEqual(result.metrics, await readJson(`${dir}/metrics.json`));
    assert.deepStrictEqual(result.theme, await readJson(`${dir}/theme.json`));
    assert.equal(normalizeHtml(await fs.readFile(result.files.html, 'utf8')), await fs.readFile(path.join(root, dir, 'booklet.normalized.html'), 'utf8'));
    assert.equal(result.title, ir.chrome.wordmark + ' · ' + ir.chrome.context);
    assert.equal(result.files.pages.length, 6);
    for (const file of [...result.files.pages, result.files.pdf, result.files.overview, result.files.metrics, result.files.theme]) assert.ok(await present(file), file);
    assert.deepStrictEqual(JSON.parse(await fs.readFile(result.files.metrics, 'utf8')), result.metrics);
  });
}

test('a second render reuses the resampled images from the cache', { skip, timeout: 240000 }, async t => {
  const repository = new YamlPackRepository({ root });
  const { pack, card, assets } = await repository.loadCard('B3');
  const { ir } = composeBooklet({ pack, card, profile: await readJson('fixtures/booklet/profiles/coffeenie.json'), assets: { ...assets, shared: shared.shared } });
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-cache-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const cacheDir = path.join(work, 'cache');
  const renderer = new PlaywrightRenderer({ root, fontPath: shared.font, cacheDir, executablePath: process.env.CAL_BROWSER_EXECUTABLE, assetRoots: shared.roots });
  await renderer.render(ir, path.join(work, 'first'));
  const cached = await fs.readdir(cacheDir);
  // The mascot and the 3 B3 scenes; the paired photo is resampled to 1200px and the other scenes to 1400px.
  assert.equal(cached.length, 4);
  assert.equal(cached.filter(name => /^b3-compare-1200-[0-9a-f]{12}\.jpg$/.test(name)).length, 1);
  const times = await Promise.all(cached.map(async name => (await fs.stat(path.join(cacheDir, name))).mtimeMs));
  const second = await renderer.render(ir, path.join(work, 'second'));
  assert.deepEqual(await Promise.all(cached.map(async name => (await fs.stat(path.join(cacheDir, name))).mtimeMs)), times);
  assert.equal(normalizeHtml(await fs.readFile(second.files.html, 'utf8')), normalizeHtml(await fs.readFile(path.join(work, 'first', 'booklet.html'), 'utf8')));
});

test('a replaced image is resampled again, even when the new file has an older modification time', { skip, timeout: 240000 }, async t => {
  const repository = new YamlPackRepository({ root });
  const { pack, card, assets } = await repository.loadCard('B3');
  const { ir } = composeBooklet({ pack, card, profile: await readJson('fixtures/booklet/profiles/coffeenie.json'), assets: { ...assets, shared: shared.shared } });
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-replace-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const scene = path.join(work, 'after.png');
  await fs.copyFile(path.join(root, ir.assets.scenes.b3_after), scene);
  ir.assets.scenes.b3_after = scene;
  const cacheDir = path.join(work, 'cache');
  const renderer = new PlaywrightRenderer({ root, fontPath: shared.font, cacheDir, executablePath: process.env.CAL_BROWSER_EXECUTABLE, assetRoots: [...shared.roots, work] });
  await renderer.render(ir, path.join(work, 'first'));
  const first = await fs.readdir(cacheDir);
  await fs.copyFile(path.join(root, ir.assets.scenes.b3_before), scene);
  const earlier = new Date(Date.now() - 24 * 3600 * 1000);
  await fs.utimes(scene, earlier, earlier);
  await renderer.render(ir, path.join(work, 'second'));
  const second = await fs.readdir(cacheDir);
  assert.equal(second.length, first.length + 1, 'the new content gets its own cache file');
  assert.notEqual(await fs.readFile(path.join(work, 'second', 'page-03.png')).then(b => b.length), await fs.readFile(path.join(work, 'first', 'page-03.png')).then(b => b.length));
});
