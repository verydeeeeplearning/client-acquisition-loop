import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceFromEnv } from '../packages/runtime/bootstrap.mjs';
import { createCalMcpServer } from '../packages/mcp/index.mjs';

test('the local fixture can expose six-page account and pack tools without live settings', async t => {
  const env = { CAL_MODE: 'fixture', CAL_FIXTURE_PROPOSAL_FORMAT: 'booklet-6p' };
  const service = await createServiceFromEnv({ env, inMemory: true });
  t.after(() => service.close());
  assert.equal(service.config.mode, 'fixture');
  assert.equal(service.config.releases.proposal_format, 'booklet-6p');
  assert.equal(service.config.releases.summary_total_pages, 6);
  const server = await createCalMcpServer({ db: service.db, config: service.config, dataDir: service.dataDir, env });
  await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  const names = (await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.map(tool => tool.name);
  assert.ok(names.includes('save_booklet_profile'));
  assert.ok(names.includes('preview_booklet'));
  assert.ok(!names.includes('save_booklet_ir'));
});
