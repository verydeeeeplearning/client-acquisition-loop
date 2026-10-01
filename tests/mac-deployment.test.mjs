import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DeploymentManager, prepareRelease, verifyRelease, run, requireMac, withLock } from '../scripts/mac/deployment.mjs';
import { renderPlist, LaunchdService } from '../integrations/macos/launchd.mjs';
import { createWebAdapter } from '../scripts/mac/web-adapter.mjs';
import { hostEnvironment } from '../integrations/macos/worker-launcher.mjs';

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cal 한국 space '));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const checkout = path.join(base, 'repo'), root = path.join(base, 'runtime');
  await fs.mkdir(checkout);
  await fs.writeFile(path.join(checkout, 'release.contract.json'), JSON.stringify({ job_contract_versions: ['1'], database_schema: { min: 1, max: 1 } }));
  await fs.writeFile(path.join(checkout, 'source.txt'), 'version one');
  await run('git', ['init'], { cwd: checkout });
  await run('git', ['add', '.'], { cwd: checkout });
  await run('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture'], { cwd: checkout });
  await fs.writeFile(path.join(checkout, 'untracked-secret.txt'), 'not shipped');
  let installs = 0;
  const runner = async (cmd, args, options) => { if (cmd === 'npm') { assert.equal(options.env.CAL_BROWSER_EXECUTABLE, undefined); assert.equal(options.env.CAL_ARTIFACT_QA_DIR, undefined); installs++; return ''; } return run(cmd, args, options); };
  const prepare = options => prepareRelease({ ...options, runner, hermesVersion: 'fixture', nodeVersion: '24.21.0' });
  const rows = new Map(), tokens = new Set(['operator:paused']), events = [];
  let generation = 0, active = null, healthy = true, drain = true;
  const db = {
    acquire: async () => ++generation,
    assertFence: async (_id, gen) => assert.equal(gen, generation),
    saveDeployment: async record => rows.set(record.id, structuredClone(record)),
    unfinished: async () => [...rows.values()].filter(row => !['completed', 'aborted'].includes(row.phase)),
    pause: async token => tokens.add(token), resume: async token => tokens.delete(token),
    drain: async () => drain, preflight: async () => events.push('preflight'),
    migrate: async () => { events.push('migrate'); return []; }, readiness: async () => {}, reconcile: async () => {}
  };
  const service = {
    stop: async () => { events.push('stop'); active = null; },
    start: async (release, manifest) => { events.push('start'); active = { release, sha: manifest.git_sha, pid: 123, startedAt: 'now' }; },
    verify: async (release, sha) => { if (!healthy || active?.release !== release || active?.sha !== sha) throw new Error('fake service health failure'); return active; }
  };
  let pointer = null;
  const manager = new DeploymentManager({ root, checkout, db, service, prepare, platform: 'darwin', arch: 'arm64', pointer: async (_root, value) => { pointer = value; }, hermes: { sync: async () => {} }, web: { ensureCompatible: async () => ({ id: 'verified-web' }), verify: async () => {} } });
  return { root, checkout, prepare, manager, rows, tokens, events, installs: () => installs, pointer: () => pointer, health: value => { healthy = value; }, drain: value => { drain = value; } };
}
test('real Git archive excludes untracked files; same SHA is reused without installation; tampering rejected', async t => {
  const f = await fixture(t);
  const oldBrowser = process.env.CAL_BROWSER_EXECUTABLE, oldQa = process.env.CAL_ARTIFACT_QA_DIR;
  process.env.CAL_BROWSER_EXECUTABLE = 'existing-browser'; process.env.CAL_ARTIFACT_QA_DIR = 'existing-artifacts';
  t.after(() => { if (oldBrowser === undefined) delete process.env.CAL_BROWSER_EXECUTABLE; else process.env.CAL_BROWSER_EXECUTABLE = oldBrowser; if (oldQa === undefined) delete process.env.CAL_ARTIFACT_QA_DIR; else process.env.CAL_ARTIFACT_QA_DIR = oldQa; });
  const first = await f.prepare({ checkout: f.checkout, root: f.root, id: 'first', platform: 'darwin', arch: 'arm64' });
  await assert.rejects(fs.access(path.join(first.release, 'untracked-secret.txt')));
  const count = f.installs();
  const second = await f.prepare({ checkout: f.checkout, root: f.root, id: 'second', platform: 'darwin', arch: 'arm64' });
  assert.equal(second.reused, true); assert.equal(f.installs(), count);
  await fs.writeFile(path.join(first.release, 'source.txt'), 'tampered');
  await assert.rejects(verifyRelease(first.release), /hash mismatch/);
});

test('T50: cached release and rollback reject required assets before deployment writes', async t => {
  const f = await fixture(t);
  const first = await f.prepare({ checkout: f.checkout, root: f.root, id: 'first', platform: 'darwin', arch: 'arm64' });
  const rejectAssets = async release => { assert.equal(release, first.release); throw new Error('Fixed brochure mismatch'); };
  await assert.rejects(f.prepare({ checkout: f.checkout, root: f.root, id: 'reused', platform: 'darwin', arch: 'arm64', validateTarget: rejectAssets }), /Fixed brochure mismatch/);
  const live = await f.manager.deploy();
  f.events.length = 0;
  f.manager.options.validateTarget = rejectAssets;
  const rows = structuredClone([...f.rows]);
  await assert.rejects(f.manager.deploy(), /Fixed brochure mismatch/);
  assert.deepEqual([...f.rows], rows);
  await assert.rejects(f.manager.deploy({ rollbackSha: live.manifest.git_sha }), /Fixed brochure mismatch/);
  assert.deepEqual([...f.rows], rows);
  assert.deepEqual(f.events, []);
  assert.deepEqual([...f.tokens], ['operator:paused']);
  assert.equal(f.pointer(), live.candidate);
});
test('host configuration overrides inherited worker identity and pins executable search path', () => {
  const node = path.resolve('pinned', 'node'), binary = path.resolve('hermes', 'hermes');
  const env = hostEnvironment({ deployment_role: 'mac_mini_production_worker', dependencies: { node_binary: node }, hermes: { binary, profile_name: 'client-acquisition' } }, { HERMES_COMMAND: 'wrong', HERMES_PROFILE: 'wrong', CAL_DEPLOYMENT_ROLE: 'web', PATH: 'old-path' });
  assert.equal(env.HERMES_COMMAND, binary); assert.equal(env.HERMES_PROFILE, 'client-acquisition'); assert.equal(env.CAL_DEPLOYMENT_ROLE, 'mac_mini_production_worker'); assert.equal(env.PATH.split(path.delimiter)[0], path.dirname(node));
});
test('deploy preserves operator pause; rollback never migrates database', async t => {
  const f = await fixture(t);
  const result = await f.manager.deploy(); assert.equal(result.phase, 'completed');
  assert.deepEqual([...f.tokens], ['operator:paused']);
  f.events.length = 0;
  const rollback = await f.manager.deploy({ rollbackSha: result.manifest.git_sha });
  assert.equal(rollback.phase, 'completed'); assert.ok(!f.events.includes('migrate'));
});
test('drain timeout keeps old service and releases only deployment token', async t => {
  const f = await fixture(t); f.drain(false);
  await assert.rejects(f.manager.deploy(), /Drain timeout/);
  assert.ok(!f.events.includes('stop')); assert.deepEqual([...f.tokens], ['operator:paused']);
});
test('first-install candidate failure leaves no deployment to recover', async t => {
  const f = await fixture(t);
  f.manager.prepare = async () => { throw new Error('candidate build failed'); };
  await assert.rejects(f.manager.deploy(), /candidate build failed/);
  assert.equal(f.rows.size, 0);
  f.manager.db.preflight = async () => { throw new Error('Must not preflight absent release'); };
  const result = await f.manager.recover();
  assert.deepEqual(result, []); assert.ok(!f.events.includes('stop')); assert.deepEqual([...f.tokens], ['operator:paused']);
});
test('recovery aborts an acquisition that crashed before its first full preparation record', async t => {
  const f = await fixture(t);
  f.rows.set('crashed-acquire', { id: 'crashed-acquire', generation: 1, phase: 'preparing' });
  f.manager.db.preflight = async () => { throw new Error('No candidate exists'); };
  const result = await f.manager.recover(); assert.equal(result[0].phase, 'aborted');
});
test('partial handoff stays paused and recovers using authoritative ledger without reinstallation', async t => {
  const f = await fixture(t); f.health(false);
  await assert.rejects(f.manager.deploy(), /health failure/);
  assert.equal([...f.rows.values()][0].phase, 'switching_worker'); assert.equal(f.tokens.size, 2);
  const count = f.installs(); f.health(true);
  const events = [...f.events];
  const rows = structuredClone([...f.rows]);
  f.manager.options.validateTarget = async () => { throw new Error('Fixed brochure missing during recovery'); };
  await assert.rejects(f.manager.recover(), /Fixed brochure missing/);
  assert.deepEqual([...f.rows], rows);
  assert.deepEqual(f.events, events);
  assert.equal(f.tokens.size, 2);
  delete f.manager.options.validateTarget;
  const recovered = await f.manager.recover();
  assert.equal(recovered[0].phase, 'completed'); assert.equal(f.installs(), count); assert.equal(f.tokens.size, 1);
});
test('live lock cannot be stolen and non-Mac apply is rejected', async t => {
  const f = await fixture(t);
  await withLock(f.root, async () => assert.rejects(withLock(f.root, async () => {}), /still alive/));
  assert.throws(() => requireMac('win32', 'x64'), /macOS/);
});
test('launchd XML escapes paths and service calls use owned argument arrays', async () => {
  const plist = renderPlist({ label: 'local.clientacquisition.worker', node: '/node', launcher: '/a & b/launcher', config: '/한국/config', root: '/data' });
  assert.match(plist, /a &amp; b/); assert.throws(() => renderPlist({ label: 'other.service' }), /unowned/);
  const calls = [];
  const service = new LaunchdService({ root: '/runtime', config: '/config', launcher: '/launcher', platform: 'darwin', arch: 'arm64', uid: 501, runner: async (cmd, args) => { calls.push([cmd, args]); const error = new Error('Could not find service'); error.stderr = error.message; throw error; } });
  assert.deepEqual(await service.stop(), { loaded: false, pid: null });
  assert.ok(calls.every(([, args]) => args.includes('gui/501/local.clientacquisition.worker')));
});
test('prepared web adapter verifies schema/API/SHA and recovery refuses changed web identity', async () => {
  const sha = 'a'.repeat(40), next = 'b'.repeat(40);
  let health = { status: 'ok', git_sha: sha, api_contract_versions: ['1'], database_schema: 1, mode: 'dry_run' };
  const calls = [];
  const adapter = await createWebAdapter({ config: { cloud: { public_base_url: 'https://example.invalid', expected_web_sha: sha } }, fetcher: async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => health }; } });
  const manifest = { api_contract_versions: ['1'], database_schema: { min: 1, max: 1 } };
  const evidence = await adapter.ensureCompatible(manifest); assert.equal(evidence.git_sha, sha);
  await adapter.verify(evidence, manifest);
  assert.equal(calls[0].url, 'https://example.invalid/api/health'); assert.equal(calls[0].options.method, 'GET');
  health = { ...health, git_sha: next }; await assert.rejects(adapter.verify(evidence, manifest), /SHA/);
  health = { ...health, git_sha: sha, database_schema: 2 }; await assert.rejects(adapter.ensureCompatible(manifest), /schema/);
  health = { ...health, database_schema: 1, api_contract_versions: ['2'] }; await assert.rejects(adapter.ensureCompatible(manifest), /API/);
});
test('web adapter fails closed for unavailable endpoint and insecure public URL', async () => {
  await assert.rejects(createWebAdapter({ baseUrl: 'http://example.invalid' }), /HTTPS/);
  const adapter = await createWebAdapter({ baseUrl: 'http://localhost:3000', fetcher: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(adapter.ensureCompatible({}), /503/);
});
