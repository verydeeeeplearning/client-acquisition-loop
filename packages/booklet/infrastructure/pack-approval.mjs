import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { BookletError } from '../domain/errors.mjs';
import { FilePackDraftRepository } from './file-pack-repository.mjs';
import { SceneImageConverter } from './scene-image.mjs';
import { CARD_ID } from '../domain/card-draft.mjs';

const RUN_ID = /^run-[0-9a-f]{24}$/;
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fail = (code, message) => { throw new BookletError(code, message); };
const exists = file => fs.access(file).then(() => true, () => false);

async function replaceFile(file, body) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, body);
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { await fs.rename(temporary, file); return; }
      catch (error) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 4) throw error;
        await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
      }
    }
  } finally { await fs.rm(temporary, { force: true }); }
}

async function sceneSource({ key, draft, folder, packDir, browserExecutable }) {
  const source = draft.scenes?.[key];
  if (!source) {
    const file = path.resolve(packDir, draft.card.scenes[key]);
    if (!inside(packDir, file) || !await exists(file)) fail('PACK_SCENE_MISSING', `Scene ${key} is not in the approved pack`);
    return { file, keep: true };
  }
  const real = await fs.realpath(source.path).catch(() => null);
  if (!real || !inside(folder, real) || !['generated', 'registered'].includes(source.origin)) fail('PACK_SCENE_INVALID', `Scene ${key} is outside the draft folder`);
  if (path.extname(real).toLowerCase() === '.jpg') return { file: real, keep: false };
  if (path.extname(real).toLowerCase() !== '.png' || source.origin !== 'generated') fail('PACK_SCENE_INVALID', `Scene ${key} needs a PNG or registered JPEG`);
  const converter = new SceneImageConverter({ uploadsDir: path.join(folder, 'generated'), draftsDir: folder, browserExecutable });
  const outputFile = path.join(folder, 'approval-converted', `${key}-${crypto.randomUUID()}.jpg`);
  return { file: (await converter.convert({ sourceFile: real, outputFile })).path, keep: false };
}

// Only the operator CLI calls this function. MCP tools can write drafts and proposals, never master/packs.
export async function approvePackDraft({ root, dataDir, draftId, expectedVersion, approvalNote, reviewedWarnings = [], confirmScenes = false, previewRunIds = [], browserExecutable }) {
  if (typeof approvalNote !== 'string' || !approvalNote.trim()) fail('PACK_APPROVAL_NOTE', 'Approval needs an operator note');
  const repository = path.resolve(root), data = path.resolve(dataDir);
  const drafts = new FilePackDraftRepository({ dir: path.join(data, 'pack-drafts') });
  const draft = await drafts.get(draftId);
  if (!draft || draft.version !== expectedVersion) fail('DRAFT_VERSION_CONFLICT', 'Reload the latest draft before approval');
  if (draft.card?.status !== 'draft' || draft.validation?.ok !== true || draft.validation.errors?.length) fail('PACK_DRAFT_INVALID', 'Only a validated draft can be approved');
  const unresolved = (draft.validation.warnings ?? []).filter(warning => !reviewedWarnings.some(item => item.path === warning.path && item.text === warning.text && item.other_card === warning.other_card && typeof item.reason === 'string' && item.reason.trim()));
  if (unresolved.length) fail('PACK_REVIEW_REQUIRED', `${unresolved.length} cross-industry warnings need an operator reason`);
  if (!confirmScenes) fail('PACK_SCENE_REVIEW_REQUIRED', 'The operator must confirm the scene images');
  if (!Array.isArray(previewRunIds) || !previewRunIds.length || !previewRunIds.every(id => RUN_ID.test(id)) || new Set(previewRunIds).size !== previewRunIds.length) fail('PACK_PREVIEW_REQUIRED', 'Distinct passing preview runs are required');

  const industry = draft.pack?.industry_id, cardId = draft.card?.id;
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(industry ?? '') || !CARD_ID.test(cardId ?? '') || draft.card.industry_id !== industry) fail('PACK_ID_INVALID', 'Draft pack and card IDs are invalid');
  const packDir = path.join(repository, 'master', 'packs', industry);
  const cardFile = path.join(packDir, 'cards', `${cardId}.yaml`);
  const oldCardBytes = await fs.readFile(cardFile).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  const oldCard = oldCardBytes ? parse(oldCardBytes.toString('utf8')) : null;
  const version = oldCard ? oldCard.version + 1 : 1;
  if (!Number.isInteger(version)) fail('PACK_VERSION_CONFLICT', 'Existing card version is invalid');
  const approvalFile = path.join(packDir, 'approvals', `${cardId}-v${version}.json`);
  if (await exists(approvalFile)) fail('PACK_VERSION_CONFLICT', 'This approval version already exists');
  const sceneKeys = Object.keys(draft.card.scenes ?? {});
  if (sceneKeys.length !== 3) fail('PACK_SCENE_MISSING', 'A six-page card needs three scene images');
  const previews = [];
  for (const runId of previewRunIds) {
    const run = path.join(data, 'booklet-runs', runId);
    const real = await fs.realpath(run).catch(() => null);
    if (!real || !inside(path.join(data, 'booklet-runs'), real)) fail('PACK_PREVIEW_REQUIRED', `Preview ${runId} is unavailable`);
    const record = JSON.parse(await fs.readFile(path.join(real, 'run.json'), 'utf8'));
    if (record.check?.ok !== true || record.draft_id !== draftId || record.draft_version !== expectedVersion || record.card?.id !== cardId || record.card?.industry_id !== industry || record.card?.status !== 'draft') fail('PACK_PREVIEW_REQUIRED', `Preview ${runId} does not certify this draft version`);
    previews.push({ runId, real });
  }
  const draftFolder = await fs.realpath(drafts.folder(draftId));
  const card = { ...draft.card, status: 'approved', version, approval_note: approvalNote, reviewed_phrases: reviewedWarnings.map(({ path: where, text, other_card, reason }) => ({ where, text, other_card, reason, reviewed_by: 'operator' })), scenes: { ...draft.card.scenes } };
  const sceneRecords = [];
  for (const key of sceneKeys) {
    const { file, keep } = await sceneSource({ key, draft, folder: draftFolder, packDir, browserExecutable });
    const bytes = await fs.readFile(file);
    if (keep) {
      sceneRecords.push({ key, file: card.scenes[key], sha256: sha(bytes) });
      continue;
    }
    const relative = path.posix.join('scenes', cardId, `${key}-v${version}-${sha(bytes).slice(0, 12)}.jpg`);
    const target = path.join(packDir, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    try { await fs.copyFile(file, target, fs.constants.COPYFILE_EXCL); }
    catch (error) {
      if (error.code !== 'EEXIST' || sha(await fs.readFile(target)) !== sha(bytes)) throw error;
    }
    card.scenes[key] = relative;
    sceneRecords.push({ key, file: relative, sha256: sha(bytes) });
  }

  const archive = path.join(data, 'pack-approvals', industry, cardId, `v${version}`);
  await fs.mkdir(archive, { recursive: true });
  for (const { runId, real } of previews) {
    await fs.cp(real, path.join(archive, runId), { recursive: true, errorOnExist: true, force: false });
  }

  const existingPack = await fs.readFile(path.join(packDir, 'pack.yaml'), 'utf8').then(parse, error => { if (error.code === 'ENOENT') return null; throw error; });
  const pack = { ...draft.pack, cards: [...new Set([...(existingPack?.cards ?? []), ...(draft.pack.cards ?? []), cardId])] };
  const cardBody = stringify(card, { lineWidth: 0 });
  if (oldCard?.status === 'approved') {
    const history = path.join(packDir, 'history', cardId, `v${oldCard.version}.yaml`);
    await fs.mkdir(path.dirname(history), { recursive: true });
    try { await fs.writeFile(history, oldCardBytes, { flag: 'wx' }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (sha(await fs.readFile(history)) !== sha(oldCardBytes)) fail('PACK_VERSION_CONFLICT', 'The historical card bytes differ');
    }
  }
  await replaceFile(cardFile, cardBody);
  await replaceFile(path.join(packDir, 'pack.yaml'), stringify(pack, { lineWidth: 0 }));
  const record = { draft_id: draftId, draft_version: expectedVersion, industry_id: industry, card_id: cardId, version, status: 'approved', approval_note: approvalNote, reviewed_warnings: reviewedWarnings, scenes: sceneRecords, preview_run_ids: previewRunIds, card_sha256: sha(cardBody), approved_at: new Date().toISOString() };
  await fs.mkdir(path.dirname(approvalFile), { recursive: true });
  await fs.writeFile(approvalFile, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return { card_id: cardId, industry_id: industry, version, status: 'approved', approval_record: approvalFile };
}
