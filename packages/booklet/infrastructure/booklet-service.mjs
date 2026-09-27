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
import { saveCardDraft } from '../application/save-card-draft.mjs';
import { generateSceneImage } from '../application/generate-scene-image.mjs';
import { registerSceneImage } from '../application/register-scene-image.mjs';
import { proposePackChange } from '../application/propose-pack-change.mjs';
import { draftProfile } from '../application/draft-profile.mjs';
import { composeRecordedProfile } from '../application/compose-recorded-profile.mjs';
import { renderBooklet } from '../application/render-booklet.mjs';
import { checkRenderedBooklet } from '../application/check-booklet.mjs';
import { AssetResolver } from './asset-resolver.mjs';
import { FileRunRepository } from './file-run-repository.mjs';
import { FilePackDraftRepository, FilePackProposalRepository } from './file-pack-repository.mjs';
import { CodexImageGenerator } from './codex-image-generator.mjs';
import { SceneImageConverter } from './scene-image.mjs';
import { MarkdownFeatureLedger } from './markdown-feature-ledger.mjs';
import { PlaywrightRenderer } from './playwright-renderer.mjs';
import { YamlPackRepository } from './yaml-pack-repository.mjs';
import { loadMaster } from '../../master/index.mjs';
import { approvedSixPageCards } from '../../orchard/six-page-plan.mjs';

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
  const drafts = new FilePackDraftRepository({ dir: path.join(dataDir, 'pack-drafts') });
  const proposals = new FilePackProposalRepository({ dir: path.join(dataDir, 'pack-proposals') });
  const sceneConverter = new SceneImageConverter({ uploadsDir: path.join(dataDir, 'pack-uploads'), draftsDir: drafts.dir, browserExecutable: env.CAL_BROWSER_EXECUTABLE });
  let version;
  let masterPolicy;
  const ports = {
    codeVersion: () => (version ??= codeVersion(root)),
    packs: new YamlPackRepository({ root }),
    featureLedger: new MarkdownFeatureLedger({ root }),
    runs: new FileRunRepository({ dir: path.join(dataDir, 'booklet-runs') }),
    renderer: renderer ?? new PlaywrightRenderer({ root, fontPath: assets.font, cacheDir: path.join(dataDir, 'booklet-cache'), executablePath: env.CAL_BROWSER_EXECUTABLE, assetRoots: [...assets.roots, dataDir] }),
    assets: { shared: assets.shared },
    drafts,
    proposals,
    sceneConverter,
    policy: async () => {
      masterPolicy ??= loadMaster({ directory: path.join(root, 'master') }).then(master => ({
        forbiddenPhrases: master.charter.checks.forbidden_phrases,
        withheldPhrases: master.charter.boundary_cases.items.flatMap(item => item.withheld_phrases),
      }));
      return masterPolicy;
    },
    hash: sha256,
    clock,
  };
  return {
    listPacks: () => listPacks(ports),
    getCard: input => getCard(input, ports),
    validateProfile: input => validateCustomerProfile(input, ports),
    previewBooklet: async input => {
      if (!input.draft_id) return previewBooklet(input, ports);
      const draft = await drafts.get(input.draft_id);
      if (!draft) throw new BookletError('DRAFT_NOT_FOUND', `Unknown card draft: ${input.draft_id}`);
      if (draft.validation?.errors?.some(error => error.code === 'CARD_SCENE_PATH')) throw new BookletError('CARD_SCENE_PATH', 'Draft scene paths are unsafe');
      if (draft.card.id !== input.card_id) throw new BookletError('DRAFT_CARD_MISMATCH', 'The draft and card ID differ');
      const scenes = { ...(draft.assets?.scenes ?? {}), ...Object.fromEntries(Object.entries(draft.scenes ?? {}).map(([key, scene]) => [key, scene.path])) };
      return previewBooklet({ ...input, draft_version: draft.version }, { ...ports, packs: { loadCard: async () => ({ pack: draft.pack, card: draft.card, assets: { scenes } }) } });
    },
    getRun: input => getRun(input, ports),
    approvedCards: async ({ segment, approvedCardIds }) => {
      const cards = await ports.packs.allCards();
      return approvedSixPageCards({ segment, cards, approvedCardIds: approvedCardIds ?? cards.map(card => card.id) });
    },
    saveCardDraft: input => {
      const scenes = Object.fromEntries(Object.entries(input.card?.scenes ?? {}).map(([key, file]) => [key, path.join('master', 'packs', input.pack.industry_id, file).split(path.sep).join('/')]));
      return saveCardDraft({ ...input, assets: { scenes } }, ports);
    },
    generateSceneImage: input => generateSceneImage(input, { ...ports, imageGenerator: { generate: ({ draft_id, ...args }) => new CodexImageGenerator({
      root, executable: env.CAL_CODEX_IMAGE_EXECUTABLE || 'codex', allowedInputRoots: [path.join(drafts.folder(draft_id), 'generated')], allowedOutputRoot: drafts.dir,
    }).generate(args) } }),
    registerSceneImage: input => registerSceneImage(input, ports),
    proposePackChange: input => proposePackChange(input, ports),
    draftProfile: input => draftProfile(input, ports),
    composeRecordedProfile: input => composeRecordedProfile(input, ports),
    renderAndCheck: async ({ ir, outDir }) => {
      const rendered = await renderBooklet({ ir, outDir }, ports);
      return { rendered, check: await checkRenderedBooklet({ ir, rendered }, ports) };
    },
  };
}
