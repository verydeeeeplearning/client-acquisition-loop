import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderBooklet } from '../packages/booklet/application/render-booklet.mjs';
import { checkRenderedBooklet } from '../packages/booklet/application/check-booklet.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));

test('renderBooklet passes the IR to the renderer port and returns its result', async () => {
  const calls = [];
  const renderer = { render: async (ir, outDir) => { calls.push([ir.chrome.context, outDir]); return { title: 't', metrics: [], theme: { brand: null, tokens: null }, files: {} }; } };
  const ir = await readJson('fixtures/booklet/golden/B3-coffeenie.ir.json');
  const result = await renderBooklet({ ir, outDir: 'out/b3' }, { renderer });
  assert.deepEqual(calls, [['커피니 본사 제안', 'out/b3']]);
  assert.equal(result.title, 't');
});

test('checkRenderedBooklet reads ledger IDs through the port named by the IR and applies the rules', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  const dir = 'fixtures/booklet/render/EB1-hufshs';
  const rendered = { title: '마이파이소 · 외대HS어학원 본사 제안', metrics: await readJson(`${dir}/metrics.json`), theme: await readJson(`${dir}/theme.json`) };
  const asked = [];
  const featureLedger = { ids: async file => { asked.push(file); return ['F01', 'HQ', 'F02', 'N08', 'APR', 'ONB']; } };
  const result = await checkRenderedBooklet({ ir, rendered }, { featureLedger });
  assert.deepEqual(asked, ['docs/master/feature-ledger-v0.1.md']);
  assert.deepStrictEqual(result, await readJson(`${dir}/check.json`));
});
