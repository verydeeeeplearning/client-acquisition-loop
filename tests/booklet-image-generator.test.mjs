import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodexImageGenerator } from '../packages/booklet/infrastructure/codex-image-generator.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const scene = path.join(root, 'master/packs/education/scenes/EB1/before.png');

async function setup(t, delay = 0, exitCode = 0) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-image-generator-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'fake-codex.mjs');
  await fs.writeFile(script, `import fs from 'node:fs/promises';\nawait fs.writeFile(process.env.CAL_TEST_ARGS_FILE, JSON.stringify(process.argv.slice(2)));\nawait new Promise(resolve => setTimeout(resolve, Number(process.env.CAL_TEST_DELAY_MS ?? 0)));\nif (Number(process.env.CAL_TEST_EXIT_CODE)) process.exit(Number(process.env.CAL_TEST_EXIT_CODE));\nawait fs.copyFile(process.env.CAL_TEST_IMAGE_SOURCE, process.env.CAL_IMAGE_OUTPUT_FILE);\n`);
  const inputDir = path.join(dir, 'generated');
  await fs.mkdir(inputDir);
  const reference = path.join(inputDir, 'reference.png');
  await fs.copyFile(scene, reference);
  const generator = new CodexImageGenerator({ root, executable: process.execPath, baseArgs: [script], allowedInputRoots: [inputDir], allowedOutputRoot: dir, timeoutMs: delay ? 100 : 10000, env: { CAL_TEST_ARGS_FILE: path.join(dir, 'args.json'), CAL_TEST_IMAGE_SOURCE: scene, CAL_TEST_DELAY_MS: String(delay), CAL_TEST_EXIT_CODE: String(exitCode) } });
  return { dir, reference, generator };
}

test('one Codex invocation creates one image with a bounded input path', async t => {
  const { dir, reference, generator } = await setup(t);
  const outputFile = path.join(dir, 'generated', 'result.png');
  const result = await generator.generate({ prompt: 'An empty classroom with prepared books', inputImages: [reference], outputFile });
  assert.equal(result.path, outputFile);
  assert.equal(result.mime, 'image/png');
  assert.ok(result.bytes > 100);
  assert.deepEqual(await fs.readFile(outputFile), await fs.readFile(scene));
  const args = JSON.parse(await fs.readFile(path.join(dir, 'args.json'), 'utf8'));
  assert.equal(args.filter(arg => arg === 'exec').length, 1);
  assert.equal(args.filter(arg => arg === '--image').length, 1);
  assert.ok(args.includes('--add-dir'));
  assert.ok(args.some(arg => arg.includes('An empty classroom with prepared books')));
});

test('mascot and customer files outside the generated-image root are refused as inputs', async t => {
  const { dir, generator } = await setup(t);
  const mascot = path.join(root, new AssetResolver({ root }).shared.R6);
  const customer = path.join(dir, 'customer-official-photo.png');
  await fs.copyFile(scene, customer);
  for (const input of [mascot, customer]) await assert.rejects(generator.generate({ prompt: 'scene', inputImages: [input], outputFile: path.join(dir, 'result.png') }), { code: 'IMAGE_INPUT_FORBIDDEN' });
  assert.equal(await fs.access(path.join(dir, 'args.json')).then(() => true, () => false), false);
});

test('a failed Codex process returns a retryable error', async t => {
  const { dir, generator } = await setup(t, 0, 2);
  await assert.rejects(generator.generate({ prompt: 'scene', outputFile: path.join(dir, 'result.png') }), error => error.code === 'IMAGE_GENERATION_RETRYABLE' && error.retryable === true);
});

test('a timed-out Codex call returns a retryable error and no image', async t => {
  const { dir, generator } = await setup(t, 10000);
  const outputFile = path.join(dir, 'result.png');
  await assert.rejects(generator.generate({ prompt: 'scene', outputFile }), error => error.code === 'IMAGE_GENERATION_RETRYABLE' && error.retryable === true);
  assert.equal(await fs.access(outputFile).then(() => true, () => false), false);
});
