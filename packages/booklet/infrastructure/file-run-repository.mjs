import fs from 'node:fs/promises';
import path from 'node:path';
import { BookletError } from '../domain/errors.mjs';

export const RUN_ID = /^run-[0-9a-f]{24}$/;
// A rename onto an existing folder fails with EPERM (or EACCES, EBUSY) on Windows and with ENOTEMPTY or EEXIST elsewhere.
const FOLDER_EXISTS = new Set(['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES', 'EBUSY']);
// A render takes seconds, so a staging folder that has not changed for an hour belongs to a crashed preview.
const STALE_STAGING_MS = 3600 * 1000;
const RUN_RETENTION_MS = 30 * 24 * 3600 * 1000;
const PRUNABLE_FOLDER = /^(?:run-[0-9a-f]{24}|\.(?:staging|corrupt)-run-[0-9a-f]{24}-.+)$/;

// Stores booklet preview runs as <dir>/<run_id>/{run.json, ir.json, profile.json, render/}. A run is rendered into a
// staging folder and moved into place with one rename, so a run folder is either complete or absent, and the first
// finished preview of the same input wins. run.json keeps file paths relative to the run folder.
export class FileRunRepository {
  constructor({ dir }) {
    if (!dir) throw new BookletError('RUN_CONFIG', 'FileRunRepository needs a directory');
    this.dir = path.resolve(dir);
  }

  folder(runId) {
    if (typeof runId !== 'string' || !RUN_ID.test(runId)) throw new BookletError('RUN_ID_INVALID', `Invalid run ID: ${String(runId)}`, { run_id: runId });
    return path.join(this.dir, runId);
  }

  // The staging folder of a staged render folder, after checking that it belongs to the run.
  staging(runId, staged) {
    const staging = path.dirname(path.resolve(staged));
    if (path.basename(staged) !== 'render' || path.dirname(staging) !== this.dir || !path.basename(staging).startsWith(`.staging-${runId}-`)) {
      throw new BookletError('RUN_STAGE_INVALID', `The staged folder does not belong to ${runId}`, { run_id: runId });
    }
    return staging;
  }

  async get(runId) {
    const folder = this.folder(runId);
    let run;
    try { run = JSON.parse(await fs.readFile(path.join(folder, 'run.json'), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      if (!(error instanceof SyntaxError)) throw error;
    }
    if (!run || typeof run !== 'object' || Array.isArray(run)) {
      // A truncated run.json (for example after a power loss) would block this input for good. The folder is kept
      // aside for inspection, and the next preview renders again.
      await fs.rename(folder, path.join(this.dir, `.corrupt-${runId}-${Date.now()}`)).catch(moved => { if (moved.code !== 'ENOENT') throw moved; });
      return null;
    }
    return run.files ? { ...run, files: mapFiles(run.files, file => path.join(folder, ...file.split('/'))) } : run;
  }

  // Returns the folder that the renderer writes into.
  async stage(runId) {
    this.folder(runId);
    await fs.mkdir(this.dir, { recursive: true });
    await this.sweep();
    const staging = await fs.mkdtemp(path.join(this.dir, `.staging-${runId}-`));
    return path.join(staging, 'render');
  }

  // Removes the staged folder of a preview that failed before commit.
  async discard(runId, staged) {
    this.folder(runId);
    await fs.rm(this.staging(runId, staged), { recursive: true, force: true });
  }

  async commit(runId, staged, { record, ir, profile }) {
    const folder = this.folder(runId);
    const staging = this.staging(runId, staged);
    try {
      const files = record.files && mapFiles(record.files, file => {
        const relative = path.relative(staging, path.resolve(file));
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new BookletError('RUN_FILE_OUTSIDE', `A rendered file is outside the staged folder: ${file}`, { file });
        return relative.split(path.sep).join('/');
      });
      await fs.writeFile(path.join(staging, 'ir.json'), JSON.stringify(ir, null, 2));
      await fs.writeFile(path.join(staging, 'profile.json'), JSON.stringify(profile, null, 2));
      await fs.writeFile(path.join(staging, 'run.json'), JSON.stringify(files ? { ...record, files } : record, null, 2));
      await fs.rename(staging, folder);
    } catch (error) {
      await fs.rm(staging, { recursive: true, force: true });
      // Another preview of the same input finished first: its complete folder stays.
      const existing = FOLDER_EXISTS.has(error.code) ? await this.get(runId) : null;
      if (!existing) throw error;
      return existing;
    }
    return this.get(runId);
  }

  // Removes staging folders that crashed previews left behind.
  async sweep(now = Date.now()) {
    for (const entry of await fs.readdir(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('.staging-')) continue;
      const folder = path.join(this.dir, entry.name);
      const stat = await fs.stat(folder).catch(() => null);
      if (stat && now - stat.mtimeMs > STALE_STAGING_MS) await fs.rm(folder, { recursive: true, force: true });
    }
  }

  async pruneOld({ now = new Date(), apply = false } = {}) {
    const timestamp = new Date(now).getTime();
    if (!Number.isFinite(timestamp) || typeof apply !== 'boolean') throw new BookletError('RUN_PRUNE_INVALID', 'Pruning needs a valid date and an explicit apply flag');
    let root;
    try { root = await fs.realpath(this.dir); }
    catch (error) { if (error.code === 'ENOENT') return { retention_days: 30, applied: apply, candidates: [] }; throw error; }
    const candidates = [];
    for (const entry of await fs.readdir(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !PRUNABLE_FOLDER.test(entry.name)) continue;
      const target = path.join(this.dir, entry.name);
      const real = await fs.realpath(target);
      if (path.dirname(target) !== this.dir || path.dirname(real) !== root) throw new BookletError('RUN_PRUNE_OUTSIDE', `Run folder escaped the preview directory: ${entry.name}`);
      const age = timestamp - (await fs.stat(real)).mtimeMs;
      if (age < RUN_RETENTION_MS) continue;
      candidates.push({ name: entry.name, age_days: Math.floor(age / (24 * 3600 * 1000)) });
      if (apply) await fs.rm(target, { recursive: true, force: true });
    }
    candidates.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    return { retention_days: 30, applied: apply, candidates };
  }
}

// files: { name: path | [paths] } as the renderer returns them.
function mapFiles(files, convert) {
  return Object.fromEntries(Object.entries(files).map(([name, value]) => [name, Array.isArray(value) ? value.map(convert) : convert(value)]));
}
