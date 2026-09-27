import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SceneImageConverter } from '../packages/booklet/infrastructure/scene-image.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'master/packs/education/scenes/EB1/before.png');

async function setup(t, maxBytes) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-scene-register-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const uploads = path.join(dir, 'uploads'), drafts = path.join(dir, 'drafts');
  await fs.mkdir(uploads);
  await fs.mkdir(drafts);
  const file = path.join(uploads, 'scene.png');
  await fs.copyFile(source, file);
  return { dir, file, drafts, converter: new SceneImageConverter({ uploadsDir: uploads, draftsDir: drafts, browserExecutable: process.env.CAL_BROWSER_EXECUTABLE, ...(maxBytes ? { maxBytes } : {}) }) };
}

test('registers an uploaded scene as a 1400px JPEG awaiting human review', { timeout: 30000 }, async t => {
  const { file, drafts, converter } = await setup(t);
  const outputFile = path.join(drafts, 'draft-one', 'registered', 'before.jpg');
  const result = await converter.convert({ sourceFile: file, outputFile });
  assert.equal(result.path, outputFile);
  assert.deepEqual([result.width, result.mime, result.human_review], [1400, 'image/jpeg', 'pending']);
  assert.ok(result.height > 0 && result.bytes > 1000);
  const bytes = await fs.readFile(outputFile);
  assert.deepEqual([...bytes.subarray(0, 3)], [255, 216, 255]);
  await assert.rejects(converter.convert({ sourceFile: file, outputFile }), { code: 'SCENE_OUTPUT_EXISTS' });
});

test('rejects unsupported, oversized and outside image inputs', async t => {
  const { dir, file, drafts, converter } = await setup(t, 10);
  const outputFile = path.join(drafts, 'draft-one', 'registered', 'before.jpg');
  await assert.rejects(converter.convert({ sourceFile: file, outputFile }), { code: 'SCENE_TOO_LARGE' });
  await assert.rejects(converter.convert({ sourceFile: path.join(root, 'master/packs/education/scenes/EB1/before.png'), outputFile }), { code: 'SCENE_INPUT_OUTSIDE' });
  const text = path.join(dir, 'uploads', 'scene.txt');
  await fs.writeFile(text, 'not an image');
  await assert.rejects(converter.convert({ sourceFile: text, outputFile }), { code: 'SCENE_FORMAT' });
});
