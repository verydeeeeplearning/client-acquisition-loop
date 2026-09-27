import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { FilePackProposalRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';
import { createPackTools } from '../packages/mcp/pack-tools.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function recordEb1Proposals({ dataDir }) {
  const proposals = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/eb1-pack-proposals.json'), 'utf8'));
  const repository = new FilePackProposalRepository({ dir: path.join(dataDir, 'pack-proposals') });
  const existing = await repository.list();
  const tool = createPackTools({ booklet: createBookletService({ root, dataDir }) }).find(item => item.name === 'propose_pack_change');
  const recorded = [];
  for (const proposal of proposals) {
    if (existing.some(item => item.card_id === proposal.card_id && item.summary === proposal.summary)) continue;
    recorded.push(await tool.handler(proposal));
  }
  return { total: proposals.length, recorded: recorded.length, proposal_ids: recorded.map(item => item.proposal_id) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = process.argv.indexOf('--data-dir');
  if (index < 0 || !process.argv[index + 1]) throw new Error('Use --data-dir PATH');
  process.stdout.write(`${JSON.stringify(await recordEb1Proposals({ dataDir: path.resolve(process.argv[index + 1]) }), null, 2)}\n`);
}
