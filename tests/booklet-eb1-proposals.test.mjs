import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FilePackProposalRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';
import { proposePackChange } from '../packages/booklet/application/propose-pack-change.mjs';
import { recordEb1Proposals } from '../scripts/booklet-proposals.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const proposals = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/eb1-pack-proposals.json'), 'utf8'));

test('the ten EB1 review findings are recorded as pack proposals with delegated decisions', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-eb1-proposals-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const repository = new FilePackProposalRepository({ dir });
  for (const proposal of proposals) await proposePackChange(proposal, { proposals: repository });
  const recorded = await repository.list();
  assert.equal(recorded.length, 10);
  assert.equal(new Set(recorded.map(item => item.summary)).size, 10);
  assert.ok(recorded.every(item => item.status === 'open' && item.card_id === 'EB1' && item.evidence.length));
  const references = recorded.flatMap(item => item.evidence.map(ref => ref.ref)).join(' ');
  for (const decision of ['D-R1', 'D-R2', 'D-P3', 'D-P5']) assert.ok(references.includes(decision), decision);
});

test('the EB1 proposal recorder calls the MCP handler once per finding', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-eb1-proposal-tool-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  assert.equal((await recordEb1Proposals({ dataDir })).recorded, 10);
  assert.equal((await recordEb1Proposals({ dataDir })).recorded, 0);
  assert.equal((await new FilePackProposalRepository({ dir: path.join(dataDir, 'pack-proposals') }).list()).length, 10);
});
