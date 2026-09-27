import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { BookletError } from '../domain/errors.mjs';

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
}
