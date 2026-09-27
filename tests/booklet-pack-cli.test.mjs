import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { FilePackProposalRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);

test('pack-proposals reads the proposal inbox without requiring a campaign or Node 24', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-pack-cli-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const proposals = new FilePackProposalRepository({ dir: path.join(dataDir, 'pack-proposals') });
  const proposal = await proposals.add({ card_id: 'EB1', summary: '검토 문구', change: '수정', reason: '검토', evidence: [{ ref: 'm3' }] });
  const { stdout } = await run(process.execPath, ['scripts/cli.mjs', 'pack-proposals', '--data-dir', dataDir], { cwd: root });
  assert.deepEqual(JSON.parse(stdout).proposals.map(item => item.proposal_id), [proposal.proposal_id]);
});
