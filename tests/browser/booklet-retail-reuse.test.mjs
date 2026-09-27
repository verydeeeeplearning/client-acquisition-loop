import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';
import { createBookletService } from '../../packages/booklet/infrastructure/booklet-service.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = path.join(root, 'fixtures/booklet/drafts/retail/CR1');
const shared = new AssetResolver({ root });
const skip = (await shared.missing()).length ? 'StoreManager mascot or font is unavailable' : false;

test('CR1 draft registers three reviewed-size scenes and renders three customer profiles', { skip, timeout: 240000 }, async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-retail-draft-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const readYaml = async name => parse(await fs.readFile(path.join(fixture, name), 'utf8'));
  const profiles = await Promise.all(['maru', 'starlight', 'sunrise'].map(async name => JSON.parse(await fs.readFile(path.join(fixture, `profile-${name}.json`), 'utf8'))));
  const booklet = createBookletService({ root, dataDir, env: { CAL_BROWSER_EXECUTABLE: process.env.CAL_BROWSER_EXECUTABLE } });
  const draft = await booklet.saveCardDraft({ pack: await readYaml('pack.yaml'), card: await readYaml('card.yaml'), profiles });
  assert.equal(draft.validation.ok, true, JSON.stringify(draft.validation.errors));
  let version = draft.version;
  const uploads = path.join(dataDir, 'pack-uploads');
  await fs.mkdir(uploads, { recursive: true });
  for (const key of ['before', 'after', 'photos']) {
    const source = path.join(uploads, `${key}.jpg`);
    await fs.copyFile(path.join(fixture, 'scenes', `${key}.jpg`), source);
    const registered = await booklet.registerSceneImage({ draft_id: draft.draft_id, expected_version: version, key, source_file: source });
    version = registered.version;
    assert.deepEqual([registered.scene.width, registered.scene.height, registered.scene.human_review], [1400, 933, 'pending']);
  }
  const runs = [];
  for (const profile of profiles) {
    const run = await booklet.previewBooklet({ draft_id: draft.draft_id, card_id: 'CR1', profile });
    assert.deepEqual([run.draft_id, run.draft_version], [draft.draft_id, version]);
    assert.deepEqual(run.check.errors, [], `${profile.values.brand.value}: ${JSON.stringify(run.check.errors)}`);
    assert.equal(run.files.pages.length, 6);
    assert.ok((await fs.stat(run.files.pdf)).size > 1000);
    runs.push(run.run_id);
  }
  assert.equal(new Set(runs).size, 3);
});
