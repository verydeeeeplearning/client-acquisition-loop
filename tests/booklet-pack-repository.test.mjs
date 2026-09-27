import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FilePackDraftRepository, FilePackProposalRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-pack-repo-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { drafts: new FilePackDraftRepository({ dir: path.join(dir, 'drafts') }), proposals: new FilePackProposalRepository({ dir: path.join(dir, 'proposals') }) };
}

test('drafts are append-only versions and reject stale or unsafe updates', async t => {
  const { drafts } = await setup(t);
  const payload = { pack: { industry_id: 'education' }, card: { id: 'EB1', status: 'draft' }, profiles: [], validation: { ok: false, errors: [] }, scenes: {} };
  const first = await drafts.save(payload);
  assert.match(first.draft_id, /^draft-[0-9a-f-]{36}$/);
  assert.equal(first.version, 1);
  assert.deepEqual((await drafts.get(first.draft_id)).card, payload.card);
  const second = await drafts.save({ ...payload, draft_id: first.draft_id, expected_version: 1, card: { ...payload.card, version: 2 } });
  assert.equal(second.version, 2);
  await assert.rejects(drafts.save({ ...payload, draft_id: first.draft_id, expected_version: 1 }), { code: 'DRAFT_VERSION_CONFLICT' });
  await assert.rejects(drafts.get('../master'), { code: 'DRAFT_ID_INVALID' });
  const results = await Promise.allSettled([drafts.save({ ...payload, draft_id: first.draft_id, expected_version: 2 }), drafts.save({ ...payload, draft_id: first.draft_id, expected_version: 2 })]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await drafts.get(first.draft_id)).version, 3);
});

test('pack change proposals are immutable and listed for CLI review', async t => {
  const { proposals } = await setup(t);
  const first = await proposals.add({ card_id: 'EB1', summary: '2쪽 문구', change: '결과 문구를 수정한다.', reason: '검토 m3', evidence: [{ ref: 'review/customer.md#m3' }] });
  assert.match(first.proposal_id, /^proposal-[0-9a-f-]{36}$/);
  assert.equal(first.status, 'open');
  assert.deepEqual((await proposals.list()).map(item => item.proposal_id), [first.proposal_id]);
  assert.deepEqual(await proposals.get(first.proposal_id), first);
  await assert.rejects(proposals.get('../config'), { code: 'PROPOSAL_ID_INVALID' });
});

test('a draft folder symlink cannot redirect tool writes outside the data folder', async t => {
  const { drafts } = await setup(t);
  await fs.mkdir(drafts.dir, { recursive: true });
  const outside = path.join(path.dirname(drafts.dir), 'master');
  await fs.mkdir(outside);
  const id = 'draft-00000000-0000-0000-0000-000000000001';
  try { await fs.symlink(outside, path.join(drafts.dir, id), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('Directory symlinks are unavailable'); throw error; }
  await assert.rejects(drafts.get(id), { code: 'DRAFT_PATH_OUTSIDE' });
  await assert.rejects(drafts.save({ draft_id: id, expected_version: 1, pack: {}, card: {} }), { code: 'DRAFT_PATH_OUTSIDE' });
  assert.deepEqual(await fs.readdir(outside), []);
});
