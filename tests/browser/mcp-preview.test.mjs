import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
// The mascot belongs to the StoreManager checkout; the test is skipped without it or the font.
const skip = (await new AssetResolver({ root }).missing()).length ? 'The mascot or the font is missing from the shared asset root' : false;

// Starts scripts/mcp-server.mjs the way Hermes does and speaks JSON-RPC over its stdio. Every stdout line must be a protocol message.
function startServer(t, dataDir) {
  const child = spawn(process.execPath, ['scripts/mcp-server.mjs', '--data-dir', dataDir], { cwd: root, env: { ...process.env, CAL_MODE: 'fixture' }, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  const stray = [];
  const waiting = new Map();
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { stray.push(line); return; }
    if (message?.jsonrpc !== '2.0') stray.push(line);
    waiting.get(message.id)?.(message);
  });
  let id = 0;
  const request = (method, params) => new Promise((resolve, reject) => {
    const key = ++id;
    waiting.set(key, resolve);
    child.once('exit', code => reject(new Error(`server exited with ${code}: ${stderr}`)));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: key, method, params })}\n`);
  });
  const notify = method => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  const close = () => new Promise(resolve => { child.on('close', resolve); child.stdin.end(); });
  return { request, notify, close, stray };
}

test('Hermes can preview a customer booklet through the stdio server without a claim', { skip, timeout: 300000 }, async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-mcp-preview-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const server = startServer(t, dataDir);
  const init = await server.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'client-acquisition-loop');
  server.notify('notifications/initialized');
  const names = (await server.request('tools/list')).result.tools.map(tool => tool.name);
  for (const name of ['list_packs', 'get_card', 'validate_profile', 'preview_booklet', 'get_run']) assert.ok(names.includes(name), name);

  const profile = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles/hufshs.json'), 'utf8'));
  const preview = (await server.request('tools/call', { name: 'preview_booklet', arguments: { card_id: 'EB1', profile } })).result;
  assert.ok(!preview.isError, preview.content[0].text);
  const run = preview.structuredContent;
  assert.deepEqual([run.check.ok, run.check.errors], [true, []]);
  assert.equal(run.files.pages.length, 6);
  for (const file of [...run.files.pages, run.files.pdf]) {
    assert.ok(file.startsWith(path.join(dataDir, 'booklet-runs', run.run_id)), file);
    await fs.access(file);
  }
  const stored = (await server.request('tools/call', { name: 'get_run', arguments: { run_id: run.run_id } })).result.structuredContent;
  assert.deepEqual(stored.check, run.check);
  // Failures also come back as protocol messages only.
  const invalid = (await server.request('tools/call', { name: 'preview_booklet', arguments: { card_id: 'EB1', profile: { ...profile, values: {} } } })).result;
  assert.deepEqual([invalid.isError, invalid.structuredContent.error.code], [true, 'PROFILE_INVALID']);
  const unknown = (await server.request('tools/call', { name: 'get_card', arguments: { card_id: 'ZZ9' } })).result;
  assert.deepEqual([unknown.isError, unknown.structuredContent.error.code], [true, 'CARD_NOT_FOUND']);
  await server.close();
  assert.deepEqual(server.stray, []);
});
