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
import { hash, requireValue } from '../../core/util.mjs';
import { PACK_FINGERPRINT_VERSION } from '../../master/release.mjs';
import { LocalArtifactStore } from '../../providers/storage.mjs';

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
  async function verifyFrozen(product) {
    const frozen = product?.master;
    requireValue(frozen?.pack_fingerprint_version === PACK_FINGERPRINT_VERSION && frozen.pack_inputs?.length && frozen.pack_content_hash === hash({ version: PACK_FINGERPRINT_VERSION, inputs: frozen.pack_inputs }), 'A complete new six-page pack release is required', 'PACK_RELEASE_INVALID');
    let snapshot;
    try { snapshot = await ports.packs.snapshot(frozen.pack_inputs.map(input => input.card_id)); }
    catch (error) { throw Object.assign(new BookletError('PACK_RELEASE_CHANGED', `Frozen pack inputs cannot be verified: ${error.code ?? error.message}`), { cause: error }); }
    requireValue(snapshot.content_hash === frozen.pack_content_hash, 'Pack content changed after the batch froze its release', 'PACK_RELEASE_CHANGED');
    return snapshot;
  }
  async function snapshotPorts(snapshot, cardId) {
    if (!snapshot) return ports;
    const loaded = snapshot.entries.get(cardId);
    requireValue(loaded, 'The card is outside the frozen release', 'CARD_NOT_CONFIGURED');
    const store = new LocalArtifactStore({ root: path.join(dataDir, 'booklet-inputs') });
    const scenes = {};
    for (const [key, bytes] of loaded.sceneBytes) {
      const filename = `${hash(bytes)}${path.extname(loaded.assets.scenes[key])}`;
      try { await store.put({ key: filename, body: bytes, contentType: 'image/jpeg' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      requireValue(hash(await store.get(filename)) === hash(bytes), 'Verified scene cache bytes changed', 'PACK_RELEASE_CHANGED');
      scenes[key] = await store.path(filename);
    }
    return { ...ports, packs: { loadCard: async id => {
      requireValue(id === cardId, 'The composed card differs from its snapshot', 'CARD_NOT_CONFIGURED');
      return { ...loaded, assets: { scenes } };
    } } };
  }
  return {
    snapshot: cardIds => ports.packs.snapshot(cardIds),
    verifyFrozen,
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
    approvedCards: async ({ segment, approvedCardIds, product, industryIds }) => {
      const cards = product?.master?.pack_inputs?.map(input => input.card) ?? await ports.packs.allCards();
      const released = product ? new Set(product.scenarios.map(scenario => scenario.id)) : null;
      const configured = new Set(approvedCardIds ?? cards.map(card => card.id));
      const candidates = cards.filter(card => card.status === 'approved' && configured.has(card.id) && (!released || released.has(card.id)) && (!industryIds || industryIds.includes(card.industry_id)));
      return segment ? approvedSixPageCards({ segment, cards: candidates, approvedCardIds: [...configured] }) : candidates;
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
    draftProfile: async (input, snapshot) => draftProfile(input, snapshot ? { ...ports, packs: { loadCard: async id => {
      requireValue(snapshot.entries.has(id), 'The card is outside the frozen release', 'CARD_NOT_CONFIGURED');
      return snapshot.entries.get(id);
    } } } : ports),
    composeRecordedProfile: async (input, snapshot) => composeRecordedProfile(input, await snapshotPorts(snapshot, input.plan.hero_card_id)),
    renderAndCheck: async ({ ir, outDir, snapshot }) => {
      const captured = snapshot?.entries.get(ir.cards.hero)?.sceneBytes;
      requireValue(!snapshot || captured, 'The rendered card is outside the frozen release', 'CARD_NOT_CONFIGURED');
      const renderPorts = captured ? { ...ports, renderer: { render: (input, folder) => ports.renderer.render(input, folder, { sceneBytes: captured }) } } : ports;
      const rendered = await renderBooklet({ ir, outDir }, renderPorts);
      return { rendered, check: await checkRenderedBooklet({ ir, rendered }, ports) };
    },
  };
}
