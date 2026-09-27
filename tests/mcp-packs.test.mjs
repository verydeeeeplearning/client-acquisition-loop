import test from 'node:test';
import assert from 'node:assert/strict';
import { createMcpServer } from '../packages/mcp/protocol.mjs';
import { createPackTools, PACK_TOOL_NAMES } from '../packages/mcp/pack-tools.mjs';
import { TOOL_NAMES } from '../packages/mcp/tools.mjs';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import { BookletError } from '../packages/booklet/domain/errors.mjs';
import { seedBooklet, connectMcp } from './helpers/booklet-fixture.mjs';

// A booklet service stand-in: records calls and throws the configured booklet errors.
function fakeBooklet(failures = {}) {
  const calls = [];
  const method = name => async input => {
    calls.push([name, input]);
    if (failures[name]) throw failures[name];
    return { called: name };
  };
  return { calls, listPacks: method('listPacks'), getCard: method('getCard'), validateProfile: method('validateProfile'), previewBooklet: method('previewBooklet'), getRun: method('getRun') };
}

test('the pack tools need no claim and mark only the preview as a write', async () => {
  const booklet = fakeBooklet();
  const { request, tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet }) }));
  const { tools } = (await request('tools/list')).result;
  assert.deepEqual(tools.map(item => item.name), [...PACK_TOOL_NAMES]);
  assert.deepEqual(PACK_TOOL_NAMES, ['list_packs', 'get_card', 'validate_profile', 'preview_booklet', 'get_run', 'save_card_draft', 'generate_scene_image', 'register_scene_image', 'propose_pack_change']);
  assert.deepEqual(tools.filter(item => item.annotations.readOnlyHint).map(item => item.name), ['list_packs', 'get_card', 'validate_profile', 'get_run']);
  assert.deepEqual(tools.find(item => item.name === 'preview_booklet').annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  for (const item of tools) {
    assert.equal(item.inputSchema.type, 'object', item.name);
    assert.equal(item.inputSchema.additionalProperties, false, item.name);
    assert.ok(!Object.hasOwn(item.inputSchema.properties, 'claim_id'), item.name);
    assert.ok(item.description.length > 20, item.name);
  }
  const profile = { schema: 'cal-booklet-profile/v0.1' };
  assert.deepEqual(await tool('list_packs'), { called: 'listPacks' });
  assert.deepEqual(await tool('get_card', { card_id: 'EB1' }), { called: 'getCard' });
  assert.deepEqual(await tool('validate_profile', { card_id: 'EB1', profile }), { called: 'validateProfile' });
  assert.deepEqual(await tool('preview_booklet', { card_id: 'EB1', profile }), { called: 'previewBooklet' });
  assert.deepEqual(await tool('get_run', { run_id: 'run-0123456789abcdef01234567' }), { called: 'getRun' });
  assert.deepEqual(booklet.calls.map(([name]) => name), ['listPacks', 'getCard', 'validateProfile', 'previewBooklet', 'getRun']);
  assert.deepEqual(booklet.calls[3][1], { card_id: 'EB1', profile });
});

test('the pack tools reject unsafe identifiers before calling the booklet service', async () => {
  const booklet = fakeBooklet();
  const { tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet }) }));
  for (const [name, args] of [
    ['get_card', { card_id: '../EB1' }],
    ['get_card', { card_id: 'EB1', extra: true }],
    ['preview_booklet', { card_id: 'EB1' }],
    ['validate_profile', { card_id: 'EB1', profile: 'text' }],
    ['get_run', { run_id: 'run-1' }],
    ['get_run', { run_id: '../run-0123456789abcdef01234567' }],
  ]) assert.equal((await tool(name, args)).error.code, 'INVALID_ARGUMENTS', `${name} ${JSON.stringify(args)}`);
  assert.deepEqual(booklet.calls, []);
});

test('booklet errors reach Hermes with their code and a list of details', async () => {
  const booklet = fakeBooklet({
    previewBooklet: new BookletError('PROFILE_INVALID', 'Profile does not satisfy card EB1', { errors: [{ code: 'PROFILE_REQUIRED_MISSING', path: 'values.brand', message: 'brand is required by card EB1' }] }),
    getCard: new BookletError('CARD_NOT_FOUND', 'Unknown card: ZZ9', { card_id: 'ZZ9' }),
    getRun: new BookletError('RUN_NOT_FOUND', 'Unknown run'),
  });
  const { tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet }) }));
  assert.deepEqual((await tool('preview_booklet', { card_id: 'EB1', profile: {} })).error, {
    code: 'PROFILE_INVALID', message: 'Profile does not satisfy card EB1', details: [{ code: 'PROFILE_REQUIRED_MISSING', path: 'values.brand', message: 'brand is required by card EB1' }],
  });
  assert.deepEqual((await tool('get_card', { card_id: 'ZZ9' })).error, { code: 'CARD_NOT_FOUND', message: 'Unknown card: ZZ9', details: [{ card_id: 'ZZ9' }] });
  assert.deepEqual((await tool('get_run', { run_id: 'run-0123456789abcdef01234567' })).error, { code: 'RUN_NOT_FOUND', message: 'Unknown run' });
});

test('the CAL server adds the pack tools to a booklet campaign and serves them alone for other campaigns', async t => {
  const ctx = await seedBooklet(t);
  const booklet = fakeBooklet();
  const campaign = await connectMcp(await createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: ctx.env, booklet, prepOptions: { renderer: ctx.renderer, catalogueRenderer: ctx.catalogueRenderer } }));
  assert.deepEqual((await campaign.request('tools/list')).result.tools.map(item => item.name), [...TOOL_NAMES, ...PACK_TOOL_NAMES]);
  assert.match(campaign.init.result.instructions, /처리권/);
  assert.match(campaign.init.result.instructions, /list_packs/);

  const other = structuredClone(ctx.config);
  Object.assign(other.releases, { proposal_format: 'legacy-v1', summary_total_pages: 3 });
  const packsOnly = await connectMcp(await createCalMcpServer({ db: ctx.db, config: other, dataDir: ctx.dataDir, env: ctx.env, booklet }));
  assert.deepEqual((await packsOnly.request('tools/list')).result.tools.map(item => item.name), [...PACK_TOOL_NAMES]);
  assert.deepEqual(await packsOnly.tool('list_packs'), { called: 'listPacks' });
  // Outside fixture mode a pack-only server still needs the production role and an enabled campaign.
  const production = { ...structuredClone(other), mode: 'dry_run', enabled: true };
  await assert.rejects(createCalMcpServer({ db: ctx.db, config: production, dataDir: ctx.dataDir, env: {}, booklet }), { code: 'WORKER_ROLE_REQUIRED' });
});

test('other errors reach Hermes as TOOL_FAILED with secrets redacted and without details', async () => {
  const failure = Object.assign(new TypeError('boom api_key=abc123'), { details: { internal: true } });
  const { tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet: fakeBooklet({ listPacks: failure }) }) }));
  assert.deepEqual((await tool('list_packs')).error, { code: 'TOOL_FAILED', message: 'boom [redacted]' });
});
