import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export const run = async (command, args, options = {}) => (await execute(command, args, { maxBuffer: 16 * 1024 * 1024, ...options })).stdout.trim();
export const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
export async function atomicJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(temp, file);
}
export function requireMac(platform = process.platform, arch = process.arch) {
  if (platform !== 'darwin' || arch !== 'arm64') throw new Error('Apply requires macOS arm64; use the default plan on this host');
}
export function runtimeRoot(value) { return path.resolve(value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value); }
const exists = async file => fs.access(file).then(() => true, () => false);
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export async function withLock(root, action, { isAlive = alive } = {}) {
  await fs.mkdir(path.join(root, 'state'), { recursive: true });
  const file = path.join(root, 'state', 'deployment.lock');
  const owner = { pid: process.pid, host: os.hostname(), nonce: randomUUID(), startedAt: new Date().toISOString() };
  for (let attempt = 0; attempt < 2; attempt++) {
    try { const handle = await fs.open(file, 'wx', 0o600); await handle.writeFile(JSON.stringify(owner)); await handle.close(); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const previous = await readJson(file); // Corrupt/foreign locks fail closed.
      if (previous.host !== owner.host || isAlive(previous.pid)) throw new Error('Deployment owner is still alive or belongs to another host');
      await fs.rename(file, `${file}.abandoned.${randomUUID()}`);
      if (attempt === 1) throw new Error('Concurrent lock acquisition');
    }
  }
  try { return await action(owner); }
  finally { if ((await readJson(file)).nonce === owner.nonce) await fs.unlink(file); }
}

async function hashes(directory) {
  const result = {};
  async function walk(folder) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name), relative = path.relative(directory, full).split(path.sep).join('/');
      if (relative === 'release-manifest.json') continue;
      if (entry.isDirectory()) await walk(full);
      else if (entry.isSymbolicLink()) result[relative] = `link:${await fs.readlink(full)}`;
      else result[relative] = createHash('sha256').update(await fs.readFile(full)).digest('hex');
    }
  }
  await walk(directory); return result;
}
export async function verifyRelease(directory, expected = {}) {
  const manifest = await readJson(path.join(directory, 'release-manifest.json'));
  for (const [key, value] of Object.entries(expected)) if (manifest[key] !== value) throw new Error(`Release ${key} mismatch`);
  const actual = await hashes(directory);
  if (JSON.stringify(Object.entries(actual).sort()) !== JSON.stringify(Object.entries(manifest.files).sort())) throw new Error('Immutable release hash mismatch');
  return manifest;
}
export async function prepareRelease({ checkout, root, id, runner = run, platform = process.platform, arch = process.arch, nodeVersion = process.versions.node, npmVersion = '10.9.3', npmCommand = 'npm', hermesVersion, validateTarget }) {
  if (await runner('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: checkout })) throw new Error('Tracked checkout is dirty');
  const sha = await runner('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { cwd: checkout });
  if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('Invalid Git SHA');
  const release = path.join(root, 'releases', sha), expected = { git_sha: sha, platform, arch, node_version: nodeVersion, npm_version: npmVersion, hermes_version: hermesVersion };
  if (await exists(release)) {
    const manifest = await verifyRelease(release, expected);
    if (validateTarget) await validateTarget(release);
    return { release, manifest, reused: true };
  }
  const staging = path.join(root, 'staging', `${sha}-${id}`);
  await fs.mkdir(staging, { recursive: true });
  const archive = path.join(root, 'staging', `${id}.tar`);
  await runner('git', ['archive', '--format=tar', `--output=${archive}`, sha], { cwd: checkout });
  await runner('tar', ['-xf', archive, '-C', staging]);
  await fs.unlink(archive);
  const environment = { ...process.env, CAL_MODE: 'fixture', CAL_DATA_DIR: path.join(root, 'tmp', id), PLAYWRIGHT_BROWSERS_PATH: path.join(staging, '.browsers') };
  for (const key of Object.keys(environment)) if (/KEY|SECRET|TOKEN|DATABASE_URL/.test(key)) delete environment[key];
  delete environment.CAL_BROWSER_EXECUTABLE;
  delete environment.CAL_ARTIFACT_QA_DIR;
  await runner(npmCommand, ['ci', '--ignore-scripts'], { cwd: staging, env: environment });
  await runner(npmCommand, ['run', 'check'], { cwd: staging, env: environment });
  await runner(npmCommand, ['run', 'build'], { cwd: staging, env: environment });
  await runner(npmCommand, ['run', 'setup:browser'], { cwd: staging, env: environment });
  await runner(npmCommand, ['run', 'fixture'], { cwd: staging, env: environment });
  await runner(npmCommand, ['run', 'test:browser'], { cwd: staging, env: environment });
  if (validateTarget) await validateTarget(staging);
  const contract = await readJson(path.join(staging, 'release.contract.json'));
  const manifest = { ...contract, ...expected, built_at: new Date().toISOString(), checks: ['npm-ci', 'check', 'build', 'fixture', 'browser'], files: await hashes(staging) };
  await atomicJson(path.join(staging, 'release-manifest.json'), manifest);
  await fs.mkdir(path.dirname(release), { recursive: true });
  // Caller owns host lock. rename never mutates an existing finalized release.
  if (await exists(release)) {
    const manifest = await verifyRelease(release, expected);
    if (validateTarget) await validateTarget(release);
    return { release, manifest, reused: true };
  }
  await fs.rename(staging, release);
  return { release, manifest, reused: false };
}

export async function currentRelease(root) { try { return await fs.realpath(path.join(root, 'current')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
export async function switchPointer(root, release) {
  const temporary = path.join(root, `current.${randomUUID()}`);
  await fs.symlink(release, temporary, process.platform === 'win32' ? 'junction' : 'dir');
  await fs.rename(temporary, path.join(root, 'current'));
}
export class DeploymentManager {
  constructor({ root, checkout, db, service, hermes, web, prepare = prepareRelease, pointer = switchPointer, platform = process.platform, arch = process.arch, ...options }) {
    Object.assign(this, { root, checkout, db, service, hermes, web, prepare, pointer, platform, arch, options });
  }
  async save(record, phase) {
    await this.db.assertFence(record.id, record.generation);
    record.phase = phase; record.updated_at = new Date().toISOString();
    await this.db.saveDeployment(record); // Authoritative before local mirror.
    await atomicJson(path.join(this.root, 'state', `${record.id}.json`), record);
  }
  async effect(record, action) { await this.db.assertFence(record.id, record.generation); return action(); }
  async deploy({ rollbackSha } = {}) {
    requireMac(this.platform, this.arch);
    return withLock(this.root, async owner => {
      if ((await this.db.unfinished()).length) throw new Error('Incomplete authoritative deployment: run recover first');
      const id = randomUUID();
      let candidate;
      if (rollbackSha) {
        if (!/^[a-f0-9]{40,64}$/.test(rollbackSha)) throw new Error('Rollback requires a full recorded SHA');
        const release = path.join(this.root, 'releases', rollbackSha);
        candidate = { release, manifest: await verifyRelease(release, { platform: this.platform, arch: this.arch }) };
        if (this.options.validateTarget) await this.options.validateTarget(release);
      } else candidate = await this.prepare({ ...this.options, checkout: this.checkout, root: this.root, id, platform: this.platform, arch: this.arch });
      // Candidate preparation has no authoritative DB or service effects.
      const generation = await this.db.acquire(id, owner);
      const record = { id, generation, owner, previous: await currentRelease(this.root), pause_token: `deployment:${id}`, rollback: Boolean(rollbackSha) };
      await this.save(record, 'preparing');
      try {
        record.candidate = candidate.release; record.manifest = candidate.manifest;
        await this.save(record, 'prepared');
        await this.save(record, 'quiescing');
        await this.effect(record, () => this.db.pause(record.pause_token));
        if (!await this.db.drain({ timeoutMs: this.options.drainTimeoutMs ?? 900000 })) {
          await this.effect(record, () => this.db.resume(record.pause_token));
          await this.save(record, 'aborted'); throw new Error('Drain timeout: original service retained');
        }
        await this.save(record, 'drained');
        await this.db.preflight(record.manifest);
        if (!record.rollback) record.migrations = await this.effect(record, () => this.db.migrate(record.manifest));
        await this.save(record, 'schema_ready');
        const previousManifest = record.previous ? await verifyRelease(record.previous) : null;
        record.web = await this.effect(record, () => this.web.ensureCompatible(record.manifest, { rollback: record.rollback, previousManifest }));
        await this.save(record, 'web_ready');
        await this.save(record, 'switching_worker');
        await this.effect(record, () => this.service.stop());
        await this.effect(record, () => this.pointer(this.root, record.candidate));
        await this.effect(record, () => this.service.start(record.candidate, record.manifest));
        return await this.finish(record);
      } catch (error) {
        record.error = error.message;
        if (!['aborted', 'completed'].includes(record.phase)) await this.save(record, record.phase); // Preserve intent and pause for reconciliation.
        throw error;
      }
    });
  }
  async finish(record) {
    record.evidence = await this.service.verify(record.candidate, record.manifest.git_sha);
    await this.effect(record, () => this.hermes.sync(record));
    await this.db.reconcile();
    await this.db.readiness();
    await this.save(record, 'verified');
    await this.effect(record, () => this.db.resume(record.pause_token));
    await this.save(record, 'completed'); return record;
  }
  async recover() {
    requireMac(this.platform, this.arch);
    return withLock(this.root, async owner => {
      const results = [];
      for (const record of await this.db.unfinished()) {
        if (['switching_worker', 'verified'].includes(record.phase)) {
          await verifyRelease(record.candidate, { git_sha: record.manifest.git_sha });
          if (this.options.validateTarget) await this.options.validateTarget(record.candidate);
        }
        record.generation = await this.db.acquire(record.id, owner); record.owner = owner;
        await this.save(record, record.phase);
        // DB mirror is never trusted over authoritative state. Recovery does not rerun migrations.
        if (record.phase === 'preparing' && !record.manifest) {
          // A crash can precede the first complete record or candidate validation.
          // No pause/migration/service effect is permitted before prepared.
          const actual = await currentRelease(this.root);
          if (record.previous !== undefined && actual !== record.previous) throw new Error('Unexpected pointer during candidate preparation');
          if (actual) {
            const prior = await verifyRelease(actual);
            await this.service.verify(actual, prior.git_sha);
            await this.db.preflight(prior);
          }
          await this.save(record, 'aborted'); results.push(record); continue;
        }
        if (['preparing', 'prepared', 'quiescing', 'drained', 'schema_ready', 'web_ready'].includes(record.phase)) {
          if (await currentRelease(this.root) !== record.previous) throw new Error('Unexpected pointer; incident requires reconciliation');
          if (record.previous) await this.service.verify(record.previous, path.basename(record.previous));
          await this.db.preflight(record.previous ? await verifyRelease(record.previous) : record.manifest ?? {});
          await this.effect(record, () => this.db.resume(record.pause_token));
          await this.save(record, 'aborted'); results.push(record); continue;
        }
        if (!['switching_worker', 'verified'].includes(record.phase)) throw new Error(`Unknown deployment phase ${record.phase}`);
        await this.db.preflight(record.manifest);
        await this.web.verify(record.web, record.manifest);
        await this.effect(record, () => this.db.pause(record.pause_token));
        const actual = await currentRelease(this.root);
        if (actual !== record.candidate && actual !== record.previous) throw new Error('Unknown active pointer: deployment pause retained');
        try { if (actual !== record.candidate) throw new Error('Pointer handoff incomplete'); await this.service.verify(record.candidate, record.manifest.git_sha); }
        catch {
          await this.effect(record, () => this.service.stop());
          await this.effect(record, () => this.pointer(this.root, record.candidate));
          await this.effect(record, () => this.service.start(record.candidate, record.manifest));
        }
        results.push(await this.finish(record));
      }
      return results;
    });
  }
}
