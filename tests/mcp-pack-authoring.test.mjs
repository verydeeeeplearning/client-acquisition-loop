import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createMcpServer } from '../packages/mcp/protocol.mjs';
import { createPackTools, PACK_TOOL_NAMES } from '../packages/mcp/pack-tools.mjs';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { connectMcp } from './helpers/booklet-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = new YamlPackRepository({ root });
const { pack, card } = await repository.loadCard('EB1');
const profiles = await Promise.all(['fictional-academy', 'fictional-academy-149', 'fictional-academy-fallback'].map(async name => JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles', `${name}.json`), 'utf8'))));
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

test('pack authoring tools have bounded schemas and no approval or master-write tool', async () => {
  const fake = Object.fromEntries(['listPacks', 'getCard', 'validateProfile', 'previewBooklet', 'getRun', 'saveCardDraft', 'generateSceneImage', 'registerSceneImage', 'proposePackChange'].map(name => [name, async () => ({ called: name })]));
  const { request, tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet: fake }) }));
  const tools = (await request('tools/list')).result.tools;
  assert.deepEqual(tools.map(item => item.name), PACK_TOOL_NAMES);
  assert.deepEqual(PACK_TOOL_NAMES.slice(-4), ['save_card_draft', 'generate_scene_image', 'register_scene_image', 'propose_pack_change']);
  assert.ok(!tools.some(item => /approve|master_(write|update)|send/.test(item.name)));
  assert.equal((await tool('save_card_draft', { pack, card })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tool('generate_scene_image', { draft_id: '../escape', expected_version: 1, key: 'before', prompt: 'scene' })).error.code, 'INVALID_ARGUMENTS');
});

test('a saved card draft previews through MCP without changing master files', { timeout: 90000 }, async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-mcp-author-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const masterCard = path.join(root, 'master/packs/education/cards/EB1.yaml');
  const before = digest(await fs.readFile(masterCard));
  const booklet = createBookletService({ root, dataDir, env: { CAL_BROWSER_EXECUTABLE: process.env.CAL_BROWSER_EXECUTABLE } });
  const { tool } = await connectMcp(createMcpServer({ name: 'test', version: '1', tools: createPackTools({ booklet }) }));
  const saved = await tool('save_card_draft', { pack, card, profiles });
  assert.equal(saved.validation.ok, true, JSON.stringify(saved));
  const withheld = structuredClone(card);
  withheld.ir.pages[4].qa[0].a += ' 예약 접수 화면';
  const blocked = await tool('save_card_draft', { pack, card: withheld, profiles });
  assert.ok(blocked.validation.errors.some(item => item.code === 'WITHHELD_PHRASE'));
  const run = await tool('preview_booklet', { card_id: 'EB1', draft_id: saved.draft_id, profile: profiles[0] });
  assert.deepEqual(run.check.errors, [], JSON.stringify(run.error));
  assert.equal(run.files.pages.length, 6);
  assert.equal(digest(await fs.readFile(masterCard)), before);
  const proposal = await tool('propose_pack_change', { card_id: 'EB1', summary: '2쪽 표현', change: '답글 확인으로 정리', reason: '검토 m3', evidence: [{ ref: 'review/customer.md#m3' }] });
  assert.equal(proposal.status, 'open');
  assert.equal(digest(await fs.readFile(masterCard)), before);
  const missing = structuredClone(card);
  missing.scenes.before = 'scenes/EB1/before-missing.png';
  const incomplete = await tool('save_card_draft', { pack, card: missing, profiles });
  const failed = await tool('preview_booklet', { card_id: 'EB1', draft_id: incomplete.draft_id, profile: profiles[0] });
  assert.equal(failed.error.code, 'RENDER_ASSET_MISSING');
});
