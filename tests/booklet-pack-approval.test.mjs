import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { FilePackDraftRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';
import { approvePackDraft } from '../packages/booklet/infrastructure/pack-approval.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-pack-approval-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'repo'), dataDir = path.join(dir, 'data');
  const packDir = path.join(root, 'master', 'packs', 'education');
  await fs.mkdir(path.join(packDir, 'cards'), { recursive: true });
  await fs.mkdir(path.join(packDir, 'scenes', 'EB1'), { recursive: true });
  for (const key of ['before', 'after', 'photos']) await fs.copyFile(path.join(repositoryRoot, 'master', 'packs', 'education', 'scenes', 'EB1', `${key}.png`), path.join(packDir, 'scenes', 'EB1', `${key}.png`));
  await fs.writeFile(path.join(packDir, 'pack.yaml'), 'schema: cal-booklet-pack/v0.1\nindustry_id: education\nsite_nouns:\n  franchise_headquarters: 분원\ncards: [EB1]\n');
  await fs.writeFile(path.join(packDir, 'cards', 'EB1.yaml'), 'schema: cal-booklet-card/v0.1\nid: EB1\nstatus: draft\nversion: 1\n');
  const drafts = new FilePackDraftRepository({ dir: path.join(dataDir, 'pack-drafts') });
  const warning = { code: 'CROSS_INDUSTRY', path: 'EB1 ir.pages[1].headline[0]', text: '업종 간 공통 문장', other_card: 'B3' };
  const draft = await drafts.save({
    pack: { schema: 'cal-booklet-pack/v0.1', industry_id: 'education', site_nouns: { franchise_headquarters: '분원' }, cards: ['EB1'] },
    card: { schema: 'cal-booklet-card/v0.1', id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'draft', version: 1, scenes: { before: 'scenes/EB1/before.png', after: 'scenes/EB1/after.png', photos: 'scenes/EB1/photos.png' }, slots: {}, ir: {} },
    profiles: [], validation: { ok: true, errors: [], warnings: [warning] }, scenes: {},
  });
  const runId = 'run-0123456789abcdef01234567';
  await fs.mkdir(path.join(dataDir, 'booklet-runs', runId), { recursive: true });
  await fs.writeFile(path.join(dataDir, 'booklet-runs', runId, 'run.json'), JSON.stringify({ draft_id: draft.draft_id, draft_version: draft.version, card: { id: 'EB1', industry_id: 'education', status: 'draft' }, check: { ok: true } }));
  return { root, dataDir, drafts, draft, warning, runId, packDir };
}

test('approval is refused until the operator records warnings and confirms scenes', async t => {
  const ctx = await setup(t);
  const args = { root: ctx.root, dataDir: ctx.dataDir, draftId: ctx.draft.draft_id, expectedVersion: 1, approvalNote: '교육 카드 검토' };
  await assert.rejects(approvePackDraft(args), { code: 'PACK_REVIEW_REQUIRED' });
  await assert.rejects(approvePackDraft({ ...args, reviewedWarnings: [{ path: ctx.warning.path, text: ctx.warning.text, other_card: ctx.warning.other_card, reason: '교육 업종에도 맞음' }] }), { code: 'PACK_SCENE_REVIEW_REQUIRED' });
  assert.equal(parse(await fs.readFile(path.join(ctx.packDir, 'cards', 'EB1.yaml'), 'utf8')).status, 'draft');
});

test('operator approval writes an approved version and retains the preview basis', async t => {
  const ctx = await setup(t);
  const reviewedWarnings = [{ path: ctx.warning.path, text: ctx.warning.text, other_card: ctx.warning.other_card, reason: '교육 업종에도 맞음' }];
  const result = await approvePackDraft({ root: ctx.root, dataDir: ctx.dataDir, draftId: ctx.draft.draft_id, expectedVersion: 1, approvalNote: '교육 카드 검토', reviewedWarnings, confirmScenes: true, previewRunIds: [ctx.runId] });
  assert.deepEqual([result.card_id, result.version, result.status], ['EB1', 2, 'approved']);
  const approved = parse(await fs.readFile(path.join(ctx.packDir, 'cards', 'EB1.yaml'), 'utf8'));
  assert.equal(approved.status, 'approved');
  assert.equal(approved.version, 2);
  assert.deepEqual(approved.reviewed_phrases, [{ ...reviewedWarnings[0], where: reviewedWarnings[0].path, reviewed_by: 'operator' }].map(({ path: ignored, ...item }) => item));
  assert.equal((await ctx.drafts.get(ctx.draft.draft_id)).card.status, 'draft');
  assert.equal((await fs.readFile(path.join(ctx.dataDir, 'pack-approvals', 'education', 'EB1', 'v2', ctx.runId, 'run.json'), 'utf8')).includes('"ok":true'), true);
  const record = JSON.parse(await fs.readFile(path.join(ctx.packDir, 'approvals', 'EB1-v2.json'), 'utf8'));
  assert.equal(record.draft_id, ctx.draft.draft_id);
  assert.deepEqual(record.preview_run_ids, [ctx.runId]);
  assert.equal(record.scenes.length, 3);
  await new YamlPackRepository({ root: ctx.root }).snapshot(['EB1']);
  const oldCard = await fs.readFile(path.join(ctx.packDir, 'cards', 'EB1.yaml'));
  const oldApproval = await fs.readFile(path.join(ctx.packDir, 'approvals', 'EB1-v2.json'));
  await approvePackDraft({ root: ctx.root, dataDir: ctx.dataDir, draftId: ctx.draft.draft_id, expectedVersion: 1, approvalNote: '교육 카드 새 버전 검토', reviewedWarnings, confirmScenes: true, previewRunIds: [ctx.runId] });
  assert.deepEqual(await fs.readFile(path.join(ctx.packDir, 'history', 'EB1', 'v2.yaml')), oldCard);
  assert.deepEqual(await fs.readFile(path.join(ctx.packDir, 'approvals', 'EB1-v2.json')), oldApproval);
  await new YamlPackRepository({ root: ctx.root }).snapshot(['EB1']);
});

test('a changed draft version cannot be approved', async t => {
  const ctx = await setup(t);
  await assert.rejects(approvePackDraft({ root: ctx.root, dataDir: ctx.dataDir, draftId: ctx.draft.draft_id, expectedVersion: 2, approvalNote: '검토', confirmScenes: true }), { code: 'DRAFT_VERSION_CONFLICT' });
});

test('a passing preview from another draft or version cannot authorize approval', async t => {
  const ctx = await setup(t);
  const runFile = path.join(ctx.dataDir, 'booklet-runs', ctx.runId, 'run.json');
  const valid = JSON.parse(await fs.readFile(runFile, 'utf8'));
  const args = { root: ctx.root, dataDir: ctx.dataDir, draftId: ctx.draft.draft_id, expectedVersion: 1, approvalNote: '교육 카드 검토', reviewedWarnings: [{ path: ctx.warning.path, text: ctx.warning.text, other_card: ctx.warning.other_card, reason: '검토함' }], confirmScenes: true, previewRunIds: [ctx.runId] };
  for (const change of [{ draft_id: 'draft-other' }, { draft_version: 2 }, { card: { ...valid.card, id: 'CR1' } }]) {
    await fs.writeFile(runFile, JSON.stringify({ ...valid, ...change }));
    await assert.rejects(approvePackDraft(args), { code: 'PACK_PREVIEW_REQUIRED' });
    await assert.rejects(fs.stat(path.join(ctx.packDir, 'approvals', 'EB1-v2.json')), { code: 'ENOENT' });
  }
});
