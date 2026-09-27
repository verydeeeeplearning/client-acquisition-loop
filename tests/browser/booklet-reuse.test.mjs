import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';
import { createBookletService } from '../../packages/booklet/infrastructure/booklet-service.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const assets = new AssetResolver({ root });
const skip = (await assets.missing()).length ? 'The shared mascot is unavailable' : false;

test('one EB1 card renders three customer profiles without deterministic errors', { skip, timeout: 180000 }, async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-reuse-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const booklet = createBookletService({ root, dataDir, env: { CAL_BROWSER_EXECUTABLE: process.env.CAL_BROWSER_EXECUTABLE } });
  for (const name of ['hufshs', 'avalon', 'fictional-academy']) {
    const profile = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles', `${name}.json`), 'utf8'));
    const run = await booklet.previewBooklet({ card_id: 'EB1', profile });
    assert.equal(run.card.id, 'EB1');
    assert.deepEqual(run.check.errors, [], `${name}: ${JSON.stringify(run.check.errors)}`);
    assert.equal(run.files.pages.length, 6);
  }
});
