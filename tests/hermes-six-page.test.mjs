import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { agentSchedules, mcpServerBlock, mcpServerConfig, BOOKLET_SKILLS } from '../integrations/hermes/sync.mjs';
import { SIX_PAGE_TOOL_NAMES } from '../packages/mcp/tools.mjs';
import { PACK_TOOL_NAMES } from '../packages/mcp/pack-tools.mjs';

test('six-page Hermes MCP configuration includes every bounded tool and the StoreManager asset root', () => {
  const root = path.resolve('runtime/mac-host');
  const server = mcpServerConfig({ node: path.resolve('node'), root, config: path.resolve('campaign.json'), secrets: path.resolve('runtime.env'), proposalFormat: 'booklet-6p' });
  assert.deepEqual(server.tools.include, [...SIX_PAGE_TOOL_NAMES, ...PACK_TOOL_NAMES]);
  assert.equal(server.env.CAL_STOREMANAGER_ROOT, path.join(root, 'vendor', 'storemanager'));
  assert.equal(server.trust, 'full');
  assert.equal(server.timeout, 3600);
  assert.equal(server.connect_timeout, 60);
  assert.equal(server.sampling.enabled, false);
  assert.equal(server.tools.prompts, false);
  assert.equal(server.tools.resources, false);
  const block = mcpServerBlock(server);
  assert.match(block, /trust: full/);
  assert.match(block, /CAL_STOREMANAGER_ROOT:/);
  assert.match(block, /save_booklet_profile/);
  assert.ok(!block.includes('save_booklet_ir'));
  assert.ok(!server.tools.include.some(name => /send|approve_pack/.test(name)));
  assert.equal(mcpServerConfig({ node: path.resolve('node'), root, config: 'campaign.json', secrets: 'runtime.env', storeManagerRoot: path.resolve('existing-storemanager') }).env.CAL_STOREMANAGER_ROOT, path.resolve('existing-storemanager'));
});

test('six-page agent schedule names profile saving and installs the pack author Skill', () => {
  const campaign = { releases: { proposal_format: 'booklet-6p' }, agents: { executor: 'hermes_mcp', companies_per_run: 2 }, schedules: { booklet_preparation_interval_minutes: 60, feedback_aggregate: { weekday: 'FRI', local_time: '18:30' } } };
  const schedules = agentSchedules(campaign);
  assert.equal(schedules.length, 6);
  assert.match(schedules.find(item => item.key === 'booklet-build').prompt, /고객 정보/);
  assert.ok(BOOKLET_SKILLS.includes('booklet-pack-author'));
});
