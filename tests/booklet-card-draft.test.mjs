import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { validateCardDraft } from '../packages/booklet/domain/card-draft.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = async name => JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles', `${name}.json`), 'utf8'));
const repo = new YamlPackRepository({ root });
const { pack, card, assets } = await repo.loadCard('EB1');
const { card: cafe } = await repo.loadCard('B3');
const profiles = await Promise.all(['fictional-academy', 'fictional-academy-149', 'fictional-academy-fallback'].map(read));
const options = { profiles, assets: { ...assets, shared: { R6: 'mascot.png' } }, usableFeatureIds: card.features_used, forbiddenPhrases: ['AI가 알아서'], withheldPhrases: ['위촉계약'], otherCards: [cafe] };

test('an EB1 draft composes for three fictional profiles and reports cross-industry warnings', () => {
  const result = validateCardDraft({ pack, card }, options);
  assert.deepEqual(result.errors, []);
  assert.equal(result.irs.length, 3);
  assert.ok(result.warnings.some(item => item.code === 'CROSS_INDUSTRY'));
});

test('draft validation identifies schema, slot, feature and withheld phrase errors by path', () => {
  const bad = structuredClone(card);
  bad.schema = 'unknown';
  bad.slots.site.requires = ['missing_slot'];
  bad.features_used = [...bad.features_used, 'HS1'];
  bad.ir.pages[4].qa[0].a += ' 위촉계약 직원을 자동 처리합니다.';
  const result = validateCardDraft({ pack, card: bad }, options);
  for (const code of ['CARD_SCHEMA', 'CARD_SLOT_REQUIRES', 'CARD_FEATURE', 'WITHHELD_PHRASE']) assert.ok(result.errors.some(item => item.code === code), code);
  assert.ok(result.errors.every(item => item.path && item.rule && item.example));
});

test('an operator review record suppresses only the matching cross-industry warning', () => {
  const first = validateCardDraft({ pack, card }, options);
  const warning = first.warnings.find(item => item.code === 'CROSS_INDUSTRY');
  const reviewed = structuredClone(card);
  reviewed.reviewed_phrases = [{ where: warning.path, text: warning.text, other_card: warning.other_card, reason: '교육 업종에도 맞는 공통 문장', reviewed_by: 'operator' }];
  const second = validateCardDraft({ pack, card: reviewed }, options);
  assert.equal(second.warnings.length, first.warnings.length - 1);
  assert.ok(first.warnings.length > second.warnings.length);
});

test('missing or non-fictional samples cannot certify a reusable card', () => {
  const two = validateCardDraft({ pack, card }, { ...options, profiles: profiles.slice(0, 2) });
  assert.ok(two.errors.some(item => item.code === 'CARD_SAMPLES'));
  const real = validateCardDraft({ pack, card }, { ...options, profiles: [profiles[0], profiles[1], { ...profiles[2], is_fictional: false }] });
  assert.ok(real.errors.some(item => item.code === 'CARD_SAMPLE_FICTIONAL'));
});

test('scene paths cannot refer to other repository or customer images', () => {
  const bad = structuredClone(card);
  bad.scenes.before = '../../runtime/customer-photo.png';
  const result = validateCardDraft({ pack, card: bad }, options);
  assert.ok(result.errors.some(item => item.code === 'CARD_SCENE_PATH'));
});

test('unquoted YAML commas cannot silently discard reassurance copy', () => {
  const bad = structuredClone(card);
  bad.ir.pages[4].qa[0] = parse('{q: 보관 범위는 무엇입니까?, a: 필요한 정보만 입력하고, 보관 범위는 시작 전에 확인합니다.}');
  bad.ir.pages[4].coexist[1] = parse('{kind: app, title: 마이파이소, text: 근무표, 출근 기록과 교대 할 일만 기록}');
  const result = validateCardDraft({ pack, card: bad }, options);
  assert.equal(result.ok, false);
  for (const field of ['qa[0]', 'coexist[1]']) {
    assert.ok(result.errors.some(item => item.code === 'CARD_CONTENT_FIELDS' && item.path.endsWith(field)), field);
  }
});
