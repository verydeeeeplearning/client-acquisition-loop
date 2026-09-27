import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BookletError } from '../domain/errors.mjs';

const DRAFT_ID = /^draft-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROPOSAL_ID = /^proposal-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const read = async file => fs.readFile(file, 'utf8').then(JSON.parse, error => { if (error.code === 'ENOENT') return null; throw error; });
const conflict = () => new BookletError('DRAFT_VERSION_CONFLICT', 'The draft changed; reload its latest version before saving');
const inside = (root, file) => { const relative = path.relative(root, file); return relative && !relative.startsWith('..') && !path.isAbsolute(relative); };

export class FilePackDraftRepository {
  constructor({ dir }) {
    if (!dir) throw new BookletError('DRAFT_CONFIG', 'A pack draft folder is required');
    this.dir = path.resolve(dir);
  }

  folder(id) {
    if (!DRAFT_ID.test(id ?? '')) throw new BookletError('DRAFT_ID_INVALID', `Invalid draft ID: ${id}`);
    return path.join(this.dir, id);
  }

  async safeFolder(id) {
    const folder = this.folder(id);
    const stat = await fs.lstat(folder).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!stat) return folder;
    if (stat.isSymbolicLink() || !inside(await fs.realpath(this.dir), await fs.realpath(folder))) throw new BookletError('DRAFT_PATH_OUTSIDE', 'Draft folder resolves outside pack draft storage');
    return folder;
  }

  async get(id) {
    const folder = await this.safeFolder(id);
    const entries = await fs.readdir(folder).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const versions = entries.map(name => /^v(\d+)\.json$/.exec(name)).filter(Boolean).map(match => Number(match[1]));
    if (!versions.length) return null;
    const latest = Math.max(...versions);
    const record = await read(path.join(folder, `v${latest}.json`));
    if (!record || record.version !== latest || record.draft_id !== id) throw new BookletError('DRAFT_CORRUPT', `Draft ${id} has an invalid latest version`);
    return record;
  }

  async save({ draft_id, expected_version, ...content }) {
    const id = draft_id ?? `draft-${crypto.randomUUID()}`;
    const folder = this.folder(id);
    const prior = await this.get(id);
    if (prior ? expected_version !== prior.version : draft_id !== undefined || expected_version !== undefined) throw conflict();
    const version = (prior?.version ?? 0) + 1;
    const record = { draft_id: id, version, ...content, created_at: prior?.created_at ?? new Date().toISOString(), updated_at: new Date().toISOString() };
    await fs.mkdir(folder, { recursive: true });
    await this.safeFolder(id);
    const file = path.join(folder, `v${version}.json`);
    try { await fs.writeFile(file, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code) && await fs.access(file).then(() => true, () => false)) throw conflict();
      throw error;
    }
    return record;
  }

  async list() {
    const entries = await fs.readdir(this.dir, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    return Promise.all(entries.filter(entry => entry.isDirectory() && DRAFT_ID.test(entry.name)).map(entry => this.get(entry.name)));
  }

  async allocateScene(id, key, origin, extension) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(key) || !['generated', 'registered'].includes(origin) || !['png', 'jpg'].includes(extension)) throw new BookletError('SCENE_KEY_INVALID', 'Invalid scene key or origin');
    const draftFolder = await this.safeFolder(id);
    const folder = path.join(draftFolder, origin);
    await fs.mkdir(folder, { recursive: true });
    const stat = await fs.lstat(folder);
    if (stat.isSymbolicLink() || !inside(await fs.realpath(draftFolder), await fs.realpath(folder))) throw new BookletError('DRAFT_PATH_OUTSIDE', 'Scene folder resolves outside the draft');
    return path.join(folder, `${key}-${crypto.randomUUID()}.${extension}`);
  }

  async discardScene(file) {
    const absolute = path.resolve(file);
    const relative = path.relative(this.dir, absolute);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new BookletError('SCENE_OUTPUT_OUTSIDE', 'Scene path is outside draft storage');
    const real = await fs.realpath(absolute).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (real && !inside(await fs.realpath(this.dir), real)) throw new BookletError('SCENE_OUTPUT_OUTSIDE', 'Scene path resolves outside draft storage');
    await fs.rm(absolute, { force: true });
  }
}

export class FilePackProposalRepository {
  constructor({ dir }) {
    if (!dir) throw new BookletError('PROPOSAL_CONFIG', 'A pack proposal folder is required');
    this.dir = path.resolve(dir);
  }

  file(id) {
    if (!PROPOSAL_ID.test(id ?? '')) throw new BookletError('PROPOSAL_ID_INVALID', `Invalid proposal ID: ${id}`);
    return path.join(this.dir, `${id}.json`);
  }

  async add(content) {
    const proposal_id = `proposal-${crypto.randomUUID()}`;
    const record = { proposal_id, ...content, status: 'open', created_at: new Date().toISOString() };
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(proposal_id), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return record;
  }

  async get(id) { return read(this.file(id)); }

  async list() {
    const names = await fs.readdir(this.dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const ids = names.filter(name => /^proposal-[0-9a-f-]{36}\.json$/.test(name)).map(name => name.slice(0, -5)).sort((a, b) => a.localeCompare(b, 'en'));
    return Promise.all(ids.map(id => this.get(id)));
  }
}
