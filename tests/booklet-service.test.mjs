import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBookletService, codeVersion } from '../packages/booklet/infrastructure/booklet-service.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const now = new Date('2026-09-27T09:00:00Z');

// Writes the page files and returns the reference render of the prototype renderer, so that no browser is needed.
function referenceRenderer(name) {
  const renderer = {
    calls: 0,
    async fingerprint() { return 'assets-1'; },
    async render(ir, outDir) {
      renderer.calls += 1;
      await fs.mkdir(outDir, { recursive: true });
      const files = { html: path.join(outDir, 'booklet.html'), pages: [1, 2, 3, 4, 5, 6].map(n => path.join(outDir, `page-${n}.png`)), pdf: path.join(outDir, 'booklet.pdf') };
      for (const file of [files.html, ...files.pages, files.pdf]) await fs.writeFile(file, path.basename(file));
      const dir = `fixtures/booklet/render/${name}`;
      return { title: `${ir.chrome.wordmark} · ${ir.chrome.context}`, metrics: await readJson(`${dir}/metrics.json`), theme: await readJson(`${dir}/theme.json`), files };
    },
  };
  return renderer;
}

test('the booklet service previews a customer booklet into the data folder and reuses the stored run', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-service-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const renderer = referenceRenderer('EB1-hufshs');
  const booklet = createBookletService({ dataDir, renderer, clock: () => now });
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');

  assert.deepEqual((await booklet.listPacks()).packs.map(pack => pack.industry_id), ['beauty_wellness', 'cafe_restaurant', 'education', 'fitness', 'home_services', 'professional_services', 'retail']);
  assert.equal((await booklet.getCard({ card_id: 'CR1' })).card.status, 'approved');
  assert.equal((await booklet.getCard({ card_id: 'EB1' })).pack.site_noun, '분원');
  assert.equal((await booklet.validateProfile({ card_id: 'EB1', profile })).ok, true);
  const run = await booklet.previewBooklet({ card_id: 'EB1', profile });
  assert.deepEqual([run.reused, run.check.ok, run.check.errors, run.created_at], [false, true, [], now.toISOString()]);
  const folder = path.join(dataDir, 'booklet-runs', run.run_id);
  for (const file of [...run.files.pages, run.files.pdf]) {
    assert.ok(file.startsWith(path.join(folder, 'render')), file);
    await fs.access(file);
  }
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(folder, 'profile.json'), 'utf8')), profile);

  const again = await booklet.previewBooklet({ card_id: 'EB1', profile });
  assert.deepEqual([again.run_id, again.reused, renderer.calls], [run.run_id, true, 1]);
  assert.deepEqual({ ...(await booklet.getRun({ run_id: run.run_id })), reused: false }, run);
});

test('the booklet service needs a data folder', () => {
  assert.throws(() => createBookletService({}), { code: 'BOOKLET_CONFIG' });
});

test('a failed preview leaves no staging folder in the data folder', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-service-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const renderer = {
    fingerprint: async () => 'assets-1',
    async render(ir, outDir) {
      await fs.mkdir(outDir, { recursive: true });
      await fs.writeFile(path.join(outDir, 'booklet.html'), 'partial');
      throw new Error('browser crashed');
    },
  };
  const booklet = createBookletService({ dataDir, renderer, clock: () => now });
  await assert.rejects(booklet.previewBooklet({ card_id: 'EB1', profile: await readJson('fixtures/booklet/profiles/hufshs.json') }), /browser crashed/);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'booklet-runs')), []);
});

test('two previews of the same input at once store one run', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-service-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const booklet = createBookletService({ dataDir, renderer: referenceRenderer('EB1-hufshs'), clock: () => now });
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  const [a, b] = await Promise.all([booklet.previewBooklet({ card_id: 'EB1', profile }), booklet.previewBooklet({ card_id: 'EB1', profile: structuredClone(profile) })]);
  assert.equal(a.run_id, b.run_id);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'booklet-runs')), [a.run_id]);
});

test('the code version changes with the booklet source files and the Playwright version', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-code-version-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const write = async (file, text) => { await fs.mkdir(path.dirname(path.join(base, file)), { recursive: true }); await fs.writeFile(path.join(base, file), text); };
  await write('packages/booklet/domain/brand.mjs', 'export const a = 1;');
  await write('packages/booklet/application/preview-booklet.mjs', 'export const b = 1;');
  await write('packages/booklet/infrastructure/renderer/html.mjs', 'export const css = 1;');
  await write('packages/booklet/infrastructure/README.md', 'not code');
  const first = await codeVersion(base);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(await codeVersion(base), first);
  await write('packages/booklet/infrastructure/README.md', 'changed notes');
  assert.equal(await codeVersion(base), first, 'files that are not code do not count');
  await write('packages/booklet/infrastructure/renderer/html.mjs', 'export const css = 2;');
  const second = await codeVersion(base);
  assert.notEqual(second, first);
  await write('node_modules/playwright/package.json', JSON.stringify({ version: '9.9.9' }));
  assert.notEqual(await codeVersion(base), second);
  assert.match(await codeVersion(), /^[0-9a-f]{64}$/);
});
