import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BookletError } from '../domain/errors.mjs';
import { listPacks } from '../application/list-packs.mjs';
import { getCard } from '../application/get-card.mjs';
import { validateCustomerProfile } from '../application/validate-profile.mjs';
import { previewBooklet } from '../application/preview-booklet.mjs';
import { getRun } from '../application/get-run.mjs';
import { draftProfile } from '../application/draft-profile.mjs';
import { composeRecordedProfile } from '../application/compose-recorded-profile.mjs';
import { renderBooklet } from '../application/render-booklet.mjs';
import { checkRenderedBooklet } from '../application/check-booklet.mjs';
import { AssetResolver } from './asset-resolver.mjs';
import { FileRunRepository } from './file-run-repository.mjs';
import { MarkdownFeatureLedger } from './markdown-feature-ledger.mjs';
import { PlaywrightRenderer } from './playwright-renderer.mjs';
import { YamlPackRepository } from './yaml-pack-repository.mjs';

export const REPOSITORY_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const sha256 = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const CODE_FOLDERS = ['packages/booklet/domain', 'packages/booklet/application', 'packages/booklet/infrastructure'];

// The version of the code that composes, renders and checks booklets: a digest of its source files and the Playwright
// version. Stored preview runs are keyed on it, so a release that changes the renderer or the rules renders previews again.
export async function codeVersion(root = REPOSITORY_ROOT) {
  const digest = crypto.createHash('sha256');
  for (const folder of CODE_FOLDERS) {
    const names = (await fs.readdir(path.join(root, folder), { recursive: true })).map(name => name.split(path.sep).join('/')).filter(name => name.endsWith('.mjs')).sort();
    for (const name of names) digest.update(`${folder}/${name}\0`).update(await fs.readFile(path.join(root, folder, name)));
  }
  const playwright = await fs.readFile(path.join(root, 'node_modules/playwright/package.json'), 'utf8').then(text => JSON.parse(text).version, () => 'missing');
  return digest.update(`playwright@${playwright}`).digest('hex');
}

// Composition root of the booklet pipeline. Preview runs and the resampled image cache live in the data folder.
// env.CAL_STOREMANAGER_ROOT points at the StoreManager checkout that holds the mascot, env.CAL_BROWSER_EXECUTABLE at a browser.
export function createBookletService({ root = REPOSITORY_ROOT, dataDir, env = {}, clock = () => new Date(), renderer } = {}) {
  if (!dataDir) throw new BookletError('BOOKLET_CONFIG', 'The booklet service needs a data folder');
  const assets = new AssetResolver({ root, storeManagerRoot: env.CAL_STOREMANAGER_ROOT || undefined });
  let version;
  const ports = {
    codeVersion: () => (version ??= codeVersion(root)),
    packs: new YamlPackRepository({ root }),
    featureLedger: new MarkdownFeatureLedger({ root }),
    runs: new FileRunRepository({ dir: path.join(dataDir, 'booklet-runs') }),
    renderer: renderer ?? new PlaywrightRenderer({ root, fontPath: assets.font, cacheDir: path.join(dataDir, 'booklet-cache'), executablePath: env.CAL_BROWSER_EXECUTABLE, assetRoots: assets.roots }),
    assets: { shared: assets.shared },
    hash: sha256,
    clock,
  };
  return {
    listPacks: () => listPacks(ports),
    getCard: input => getCard(input, ports),
    validateProfile: input => validateCustomerProfile(input, ports),
    previewBooklet: input => previewBooklet(input, ports),
    getRun: input => getRun(input, ports),
    draftProfile: input => draftProfile(input, ports),
    composeRecordedProfile: input => composeRecordedProfile(input, ports),
    renderAndCheck: async ({ ir, outDir }) => {
      const rendered = await renderBooklet({ ir, outDir }, ports);
      return { rendered, check: await checkRenderedBooklet({ ir, rendered }, ports) };
    },
  };
}
