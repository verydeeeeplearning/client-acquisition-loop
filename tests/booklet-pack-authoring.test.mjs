import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { FilePackDraftRepository, FilePackProposalRepository } from '../packages/booklet/infrastructure/file-pack-repository.mjs';
import { saveCardDraft } from '../packages/booklet/application/save-card-draft.mjs';
import { generateSceneImage } from '../packages/booklet/application/generate-scene-image.mjs';
import { registerSceneImage } from '../packages/booklet/application/register-scene-image.mjs';
import { proposePackChange } from '../packages/booklet/application/propose-pack-change.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = new YamlPackRepository({ root });
const { pack, card, assets } = await repo.loadCard('EB1');
const { card: cafe } = await repo.loadCard('B3');
const profiles = await Promise.all(['fictional-academy', 'fictional-academy-149', 'fictional-academy-fallback'].map(async name => JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles', `${name}.json`), 'utf8'))));

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-pack-author-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const drafts = new FilePackDraftRepository({ dir: path.join(dir, 'drafts') });
  const proposals = new FilePackProposalRepository({ dir: path.join(dir, 'proposals') });
  const ports = { drafts, proposals, policy: async () => ({ forbiddenPhrases: ['AI가 알아서'], withheldPhrases: ['위촉계약'] }), featureLedger: { ids: async () => card.features_used }, packs: { allCards: async () => [cafe] }, assets: { shared: { R6: 'mascot.png' } } };
  return { dir, drafts, proposals, ports };
}

test('saving a card draft records validation and never grants approval', async t => {
  const { drafts, ports } = await setup(t);
  const saved = await saveCardDraft({ pack, card, profiles, assets }, ports);
  assert.equal(saved.validation.ok, true);
  const stored = await drafts.get(saved.draft_id);
  assert.equal(stored.card.status, 'draft');
  assert.equal(stored.version, 1);
  assert.equal(stored.validation.warnings.some(item => item.code === 'CROSS_INDUSTRY'), true);
  const changed = structuredClone(card);
  changed.ir.pages[4].qa[0].a += ' 위촉계약';
  const invalid = await saveCardDraft({ draft_id: saved.draft_id, expected_version: 1, pack, card: changed, profiles, assets }, ports);
  assert.equal(invalid.validation.ok, false);
  assert.ok(invalid.validation.errors.some(item => item.code === 'WITHHELD_PHRASE'));
  await assert.rejects(saveCardDraft({ pack, card: { ...card, status: 'approved' }, profiles, assets }, ports), { code: 'CARD_APPROVAL_FORBIDDEN' });
  await assert.rejects(saveCardDraft({ pack, card: { ...card, reviewed_phrases: [{ reviewed_by: 'operator' }] }, profiles, assets }, ports), { code: 'CARD_REVIEW_FORBIDDEN' });
});

test('generated and registered scenes create draft versions with pending human review', async t => {
  const { drafts, ports } = await setup(t);
  const saved = await saveCardDraft({ pack, card, profiles, assets }, ports);
  const generator = { generate: async ({ outputFile, inputImages }) => { assert.deepEqual(inputImages, []); await fs.mkdir(path.dirname(outputFile), { recursive: true }); await fs.writeFile(outputFile, 'generated image'); return { path: outputFile, mime: 'image/png', sha256: 'a'.repeat(64) }; } };
  const generated = await generateSceneImage({ draft_id: saved.draft_id, expected_version: 1, key: 'before', prompt: 'An empty classroom' }, { ...ports, imageGenerator: generator });
  assert.equal(generated.version, 2);
  assert.equal(generated.scene.origin, 'generated');
  assert.equal(generated.scene.human_review, 'pending');
  const converter = { convert: async ({ outputFile }) => { await fs.mkdir(path.dirname(outputFile), { recursive: true }); await fs.writeFile(outputFile, 'registered image'); return { path: outputFile, mime: 'image/jpeg', width: 1400, human_review: 'pending', sha256: 'b'.repeat(64) }; } };
  const registered = await registerSceneImage({ draft_id: saved.draft_id, expected_version: 2, key: 'after', source_file: 'upload.png' }, { ...ports, sceneConverter: converter });
  assert.equal(registered.version, 3);
  assert.equal(registered.scene.origin, 'registered');
  assert.equal((await drafts.get(saved.draft_id)).scenes.after.human_review, 'pending');
});

test('a pack change proposal stores evidence without editing a card', async t => {
  const { drafts, proposals, ports } = await setup(t);
  const saved = await saveCardDraft({ pack, card, profiles, assets }, ports);
  const proposal = await proposePackChange({ card_id: 'EB1', summary: '2쪽 결과 문구', change: '답글 확인과 확인 전화로 수정한다.', reason: '고객 검토 m3', evidence: [{ ref: 'review/customer.md#m3' }] }, ports);
  assert.equal(proposal.status, 'open');
  assert.equal((await proposals.list()).length, 1);
  assert.equal((await drafts.get(saved.draft_id)).card.ir.pages[1].captions[0].text, card.ir.pages[1].captions[0].text);
  await assert.rejects(proposePackChange({ card_id: '../x', summary: 'bad', change: 'x', reason: 'x', evidence: [] }, ports), { code: 'PACK_PROPOSAL_INVALID' });
});
