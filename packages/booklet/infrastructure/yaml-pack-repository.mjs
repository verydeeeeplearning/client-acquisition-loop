import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { BookletError } from '../domain/errors.mjs';
import { CARD_ID } from '../domain/card-draft.mjs';
import { hash } from '../../core/util.mjs';
import { PACK_FINGERPRINT_VERSION } from '../../master/release.mjs';

export const PACK_SCHEMA = 'cal-booklet-pack/v0.1';
export const CARD_SCHEMA = 'cal-booklet-card/v0.1';

// Reads industry packs from master/packs/<industry_id>/pack.yaml and cards/<card_id>.yaml.
// Scene files are returned as repository-relative paths so that the renderer resolves them the same way on every host.
export class YamlPackRepository {
  constructor({ root, packsDir = 'master/packs' }) {
    this.root = path.resolve(root);
    this.base = path.join(this.root, packsDir);
  }

  relative(file) {
    return path.relative(this.root, file).split(path.sep).join('/');
  }

  async readYaml(file) {
    let text;
    try { text = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') throw new BookletError('PACK_FILE_MISSING', `Missing pack file: ${this.relative(file)}`, { file: this.relative(file) });
      throw error;
    }
    try { return parse(text); }
    catch (error) { throw new BookletError('PACK_YAML', `Invalid YAML in ${this.relative(file)}: ${error.message}`, { file: this.relative(file) }); }
  }

  async industryIds() {
    const entries = await fs.readdir(this.base, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  }

  async loadPack(industryId) {
    const file = path.join(this.base, industryId, 'pack.yaml');
    const pack = await this.readYaml(file);
    if (pack?.schema !== PACK_SCHEMA) throw new BookletError('PACK_SCHEMA', `${this.relative(file)} must use ${PACK_SCHEMA}`, { file: this.relative(file) });
    if (pack.industry_id !== industryId) throw new BookletError('PACK_ID_MISMATCH', `${this.relative(file)} declares ${pack.industry_id}`, { file: this.relative(file) });
    if (!Array.isArray(pack.cards)) throw new BookletError('PACK_SCHEMA', `${this.relative(file)} needs a cards list`, { file: this.relative(file) });
    return pack;
  }

  async readCard(industryId, cardId) {
    const file = path.join(this.base, industryId, 'cards', `${cardId}.yaml`);
    const card = await this.readYaml(file);
    if (card?.schema !== CARD_SCHEMA) throw new BookletError('CARD_SCHEMA', `${this.relative(file)} must use ${CARD_SCHEMA}`, { file: this.relative(file) });
    if (card.id !== cardId) throw new BookletError('CARD_ID_MISMATCH', `${this.relative(file)} declares card ${card.id}`, { file: this.relative(file) });
    return card;
  }

  async listPacks() {
    const packs = [];
    for (const industryId of await this.industryIds()) {
      const pack = await this.loadPack(industryId);
      const cards = [];
      for (const cardId of pack.cards) {
        const card = await this.readCard(industryId, cardId);
        cards.push({ id: card.id, segment_id: card.segment_id, perspective: card.perspective, status: card.status, version: card.version });
      }
      packs.push({ industry_id: pack.industry_id, label: pack.label, cards });
    }
    return packs;
  }

  async allCards() {
    const cards = [];
    for (const industryId of await this.industryIds()) {
      const pack = await this.loadPack(industryId);
      for (const cardId of pack.cards) cards.push(await this.readCard(industryId, cardId));
    }
    return cards;
  }

  async loadCard(cardId) {
    if (!CARD_ID.test(cardId ?? '')) throw new BookletError('CARD_NOT_FOUND', `Unknown card: ${cardId}`);
    for (const industryId of await this.industryIds()) {
      const pack = await this.loadPack(industryId);
      if (!pack.cards.includes(cardId)) continue;
      const card = await this.readCard(industryId, cardId);
      const packDir = path.join(this.base, industryId);
      const scenes = {};
      for (const [key, file] of Object.entries(card.scenes ?? {})) {
        const resolved = path.resolve(packDir, file);
        if (!resolved.startsWith(packDir + path.sep)) throw new BookletError('PACK_PATH_OUTSIDE', `Scene ${key} of ${cardId} points outside its pack`, { card_id: cardId, scene: key });
        scenes[key] = this.relative(resolved);
      }
      return { pack, card, assets: { scenes } };
    }
    throw new BookletError('CARD_NOT_FOUND', `Unknown card: ${cardId}`, { card_id: cardId });
  }

  // Capture the exact approved objects and scene bytes together; unrelated draft cards are not read or hashed.
  async snapshot(cardIds) {
    const inputs = [], entries = new Map();
    for (const cardId of [...new Set(cardIds)].sort()) {
      const loaded = await this.loadCard(cardId);
      const dir = path.join(this.base, loaded.card.industry_id);
      const cardFile = path.join(dir, 'cards', `${cardId}.yaml`);
      const packFile = path.join(dir, 'pack.yaml');
      const cardBytes = await fs.readFile(cardFile), packBytes = await fs.readFile(packFile);
      const card = parse(cardBytes.toString('utf8')), pack = parse(packBytes.toString('utf8'));
      const projection = Object.fromEntries(['schema', 'industry_id', 'label', 'frame', 'count_unit', 'site_nouns', 'descriptor_noun'].filter(key => pack[key] !== undefined).map(key => [key, pack[key]]));
      if (hash(card) !== hash(loaded.card) || !pack.cards.includes(cardId) || hash(projection) !== hash(Object.fromEntries(Object.keys(projection).map(key => [key, loaded.pack[key]])))) throw new BookletError('PACK_RELEASE_CHANGED', 'Pack inputs changed during capture');
      if (card.status !== 'approved') throw new BookletError('CARD_NOT_APPROVED', `Card ${cardId} is not approved`);
      const approvalFile = path.join(dir, 'approvals', `${cardId}-v${card.version}.json`);
      const approvalBytes = await fs.readFile(approvalFile);
      const approval = JSON.parse(approvalBytes);
      if (approval.status !== 'approved' || approval.card_id !== cardId || approval.industry_id !== card.industry_id || approval.version !== card.version || approval.card_sha256 !== hash(cardBytes)) throw new BookletError('PACK_APPROVAL_CHANGED', `Approval does not certify the bytes of ${cardId}`);
      const scenes = [], sceneBytes = new Map();
      for (const key of Object.keys(loaded.assets.scenes).sort()) {
        const file = loaded.assets.scenes[key];
        const real = await fs.realpath(path.resolve(this.root, file));
        const relative = path.relative(await fs.realpath(dir), real);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new BookletError('PACK_PATH_OUTSIDE', `Scene ${cardId}/${key} resolves outside its pack`);
        const bytes = await fs.readFile(real);
        const record = approval.scenes?.find(scene => scene.key === key);
        if (!record || record.file !== card.scenes[key] || record.sha256 !== hash(bytes)) throw new BookletError('PACK_APPROVAL_CHANGED', `Approval does not certify scene ${cardId}/${key}`);
        scenes.push({ key, path: file, sha256: hash(bytes) });
        sceneBytes.set(key, bytes);
      }
      if (scenes.length !== 3 || approval.scenes.length !== 3) throw new BookletError('PACK_APPROVAL_CHANGED', `Three certified scenes are required for ${cardId}`);
      inputs.push({ card_id: cardId, card_version: card.version, industry_id: card.industry_id, pack_path: this.relative(packFile), pack: projection, card_path: this.relative(cardFile), card, card_sha256: hash(cardBytes), approval_path: this.relative(approvalFile), approval, approval_sha256: hash(approvalBytes), scenes });
      entries.set(cardId, { ...loaded, pack: projection, card, sceneBytes });
    }
    return { version: PACK_FINGERPRINT_VERSION, inputs, content_hash: hash({ version: PACK_FINGERPRINT_VERSION, inputs }), entries };
  }
}
