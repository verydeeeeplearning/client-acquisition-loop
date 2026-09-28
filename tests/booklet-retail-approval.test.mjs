import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { approvePackDraft } from '../packages/booklet/infrastructure/pack-approval.mjs';
import { proveRetailDraft } from '../scripts/booklet-retail-proof.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('CR1 can be promoted with matching previews and review inputs only in an isolated checkout', { timeout: 240000 }, async t => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-retail-approval-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const dataDir = path.join(work, 'data');
  const repository = path.join(work, 'repo');
  const proof = await proveRetailDraft({ dataDir });
  const reviewedWarnings = proof.validation.warnings.map(({ path, text, other_card }) => ({ path, text, other_card, reason: 'Isolated approval contract test; not a content review' }));
  const args = { root: repository, dataDir, draftId: proof.draft_id, expectedVersion: proof.draft_version, approvalNote: 'Isolated contract test only', reviewedWarnings, confirmScenes: true, previewRunIds: proof.previews.map(preview => preview.run_id) };
  const result = await approvePackDraft(args);
  assert.deepEqual([result.card_id, result.industry_id, result.version, result.status], ['CR1', 'retail', 1, 'approved']);
  const card = parse(await fs.readFile(path.join(repository, 'master/packs/retail/cards/CR1.yaml'), 'utf8'));
  assert.equal(card.status, 'approved');
  assert.equal(card.reviewed_phrases.length, reviewedWarnings.length);
  for (const scene of Object.values(card.scenes)) assert.ok((await fs.stat(path.join(repository, 'master/packs/retail', scene))).size > 0);
  const record = JSON.parse(await fs.readFile(result.approval_record, 'utf8'));
  assert.deepEqual(record.preview_run_ids, args.previewRunIds);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'pack-approvals/retail/CR1/v1')).then(names => names.sort()), args.previewRunIds.slice().sort());
});
