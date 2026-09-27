import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import { SIX_PAGE_TOOL_NAMES } from '../packages/mcp/tools.mjs';
import { PACK_TOOL_NAMES } from '../packages/mcp/pack-tools.mjs';
import { seedBooklet, connectMcp } from './helpers/booklet-fixture.mjs';

test('a six-page campaign exposes profile saving and no tool that stores a supplied IR', async t => {
  const ctx = await seedBooklet(t, { configure: config => { config.releases.proposal_format = 'booklet-6p'; } });
  const { request, tool } = await connectMcp(await createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: ctx.env }));
  const names = (await request('tools/list')).result.tools.map(item => item.name);
  assert.deepEqual(names, [...SIX_PAGE_TOOL_NAMES, ...PACK_TOOL_NAMES]);
  assert.ok(names.includes('save_booklet_profile'));
  assert.ok(!names.includes('save_booklet_ir'));
  assert.ok(!names.some(name => /send|dispatch|approve_pack/.test(name)), 'MCP cannot send mail or approve a pack');
  assert.equal((await tool('save_booklet_profile', { claim_id: 'claim-00000000-0000-0000-0000-000000000000' })).error.code, 'INVALID_ARGUMENTS');
  const review = (await request('tools/list')).result.tools.find(item => item.name === 'record_review');
  assert.deepEqual(review.inputSchema.properties.lenses.required, ['concept']);
});
