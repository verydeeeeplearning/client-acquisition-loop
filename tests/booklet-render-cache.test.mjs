import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { replaceCacheFile, PlaywrightRenderer } from '../packages/booklet/infrastructure/playwright-renderer.mjs';

const failWith = code => async () => { throw Object.assign(new Error(code), { code }); };

async function cacheDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-resample-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, temporary: path.join(dir, 'scene-1200.jpg.tmp'), dst: path.join(dir, 'scene-1200.jpg') };
}

test('a resampled image replaces its cache file in one step', async t => {
  const { dir, temporary, dst } = await cacheDir(t);
  await fs.writeFile(dst, 'old');
  await fs.writeFile(temporary, 'new');
  await replaceCacheFile(temporary, dst);
  assert.equal(await fs.readFile(dst, 'utf8'), 'new');
  assert.deepEqual(await fs.readdir(dir), ['scene-1200.jpg']);
});

test('a render that loses the cache race keeps its image in memory and removes the temporary file', async t => {
  // Windows refuses to replace a file that another render has open (EPERM, EACCES or EBUSY).
  const { dir, temporary, dst } = await cacheDir(t);
  await fs.writeFile(dst, 'old');
  for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
    await fs.writeFile(temporary, 'new');
    await replaceCacheFile(temporary, dst, failWith(code));
    assert.deepEqual(await fs.readdir(dir), ['scene-1200.jpg'], code);
  }
  await fs.writeFile(temporary, 'new');
  await assert.rejects(replaceCacheFile(temporary, dst, failWith('ENOSPC')), { code: 'ENOSPC' });
  assert.deepEqual(await fs.readdir(dir), ['scene-1200.jpg']);
});

test('fingerprint changes with the content of every file that the render reads', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-fingerprint-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = { font: path.join(dir, 'font.woff2'), mascot: path.join(dir, 'mascot.png'), before: path.join(dir, 'before.png'), after: path.join(dir, 'after.jpg') };
  for (const [name, file] of Object.entries(files)) await fs.writeFile(file, name);
  const renderer = new PlaywrightRenderer({ root: dir, fontPath: files.font, cacheDir: path.join(dir, 'cache') });
  const ir = { assets: { mascot: { file: files.mascot }, scenes: { before: files.before, after: files.after, generator: 'OpenAI 이미지 생성' } } };
  const first = await renderer.fingerprint(ir);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(await renderer.fingerprint(structuredClone(ir)), first);
  const seen = new Set([first]);
  for (const [name, file] of Object.entries(files)) {
    await fs.writeFile(file, `${name} changed`);
    const next = await renderer.fingerprint(ir);
    assert.ok(!seen.has(next), name);
    seen.add(next);
  }
  await fs.rm(files.before);
  await assert.rejects(renderer.fingerprint(ir), { code: 'RENDER_ASSET_MISSING' });
  await fs.rm(files.font);
  await assert.rejects(renderer.fingerprint({ assets: { mascot: { file: files.mascot }, scenes: {} } }), { code: 'RENDER_FONT_MISSING' });
});
