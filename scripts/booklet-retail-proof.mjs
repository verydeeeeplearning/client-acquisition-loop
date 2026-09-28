import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = path.join(root, 'fixtures/booklet/drafts/retail/CR1');
const profileNames = ['maru', 'starlight', 'sunrise'];
const readYaml = async name => parse(await fs.readFile(path.join(fixture, name), 'utf8'));

export async function proveRetailDraft({ dataDir = path.join(root, 'runtime/booklet-stage7'), browserExecutable } = {}) {
  const booklet = createBookletService({ root, dataDir, env: { CAL_BROWSER_EXECUTABLE: browserExecutable } });
  const profiles = await Promise.all(profileNames.map(async name => JSON.parse(await fs.readFile(path.join(fixture, `profile-${name}.json`), 'utf8'))));
  const draft = await booklet.saveCardDraft({ pack: await readYaml('pack.yaml'), card: await readYaml('card.yaml'), profiles });
  if (!draft.validation.ok) throw new Error(`CR1 draft failed: ${JSON.stringify(draft.validation.errors)}`);
  const uploads = path.join(dataDir, 'pack-uploads');
  await fs.mkdir(uploads, { recursive: true });
  let version = draft.version;
  const scenes = [];
  for (const key of ['before', 'after', 'photos']) {
    const source = path.join(uploads, `${draft.draft_id}-${key}.jpg`);
    await fs.copyFile(path.join(fixture, 'scenes', `${key}.jpg`), source);
    const registered = await booklet.registerSceneImage({ draft_id: draft.draft_id, expected_version: version, key, source_file: source });
    version = registered.version;
    scenes.push({ key, sha256: registered.scene.sha256, human_review: registered.scene.human_review });
  }
  const previews = [];
  for (const [index, profile] of profiles.entries()) {
    const run = await booklet.previewBooklet({ draft_id: draft.draft_id, card_id: 'CR1', profile });
    previews.push({ name: profileNames[index], run_id: run.run_id, errors: run.check.errors, warnings: run.check.warnings, pdf: run.files.pdf, pages: run.files.pages });
  }
  return { draft_id: draft.draft_id, draft_version: version, approved: false, validation: draft.validation, scenes, previews };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const index = process.argv.indexOf('--data-dir');
  const dataDir = index < 0 ? undefined : process.argv[index + 1];
  proveRetailDraft({ dataDir, browserExecutable: process.env.CAL_BROWSER_EXECUTABLE }).then(result => console.log(JSON.stringify(result, null, 2)), error => { console.error(error); process.exitCode = 1; });
}
