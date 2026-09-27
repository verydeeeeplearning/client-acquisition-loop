import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBooklet, DEFAULT_SENDER } from '../packages/booklet/domain/compose.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = async file => JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet', file), 'utf8'));
const repository = new YamlPackRepository({ root });
const SHARED = { R6: 'shared/mascot/R6.png' };
async function compose(cardId, profile) {
  const { pack, card, assets } = await repository.loadCard(cardId);
  return composeBooklet({ pack, card, profile, assets: { ...assets, shared: SHARED } });
}

// Scene files moved from runtime/ into master/packs/ and the mascot now comes from the shared asset root.
// Every other value must match the IR that the prototype produced (fixtures/booklet/README.md).
function stripAssetPaths(ir) {
  const copy = structuredClone(ir);
  if (copy.assets?.mascot) copy.assets.mascot.file = '<asset>';
  for (const [key, value] of Object.entries(copy.assets?.scenes ?? {})) {
    if (typeof value === 'string' && /\.(png|jpe?g|webp)$/i.test(value)) copy.assets.scenes[key] = '<asset>';
  }
  return copy;
}

const cases = [
  ['EB1', 'hufshs'],
  ['EB1', 'fictional-academy'],
  ['EB1', 'fictional-academy-149'],
  ['EB1', 'fictional-academy-fallback'],
  ['B3', 'coffeenie'],
];
for (const [cardId, profileName] of cases) {
  test(`${cardId} composed for ${profileName} matches the prototype IR`, async () => {
    const { ir } = await compose(cardId, await fixture(`profiles/${profileName}.json`));
    assert.deepStrictEqual(stripAssetPaths(ir), stripAssetPaths(await fixture(`golden/${cardId}-${profileName}.ir.json`)));
  });
}

test('composition takes scene files from the pack and the mascot from the shared asset root', async () => {
  const { ir } = await compose('EB1', await fixture('profiles/hufshs.json'));
  assert.equal(ir.assets.scenes.before, 'master/packs/education/scenes/EB1/before.png');
  assert.equal(ir.assets.scenes.photos, 'master/packs/education/scenes/EB1/photos.png');
  assert.equal(ir.assets.mascot.file, 'shared/mascot/R6.png');
});

test('composition reports the slots that used fallback wording', async () => {
  const { fallbacks, unused } = await compose('EB1', await fixture('profiles/fictional-academy-fallback.json'));
  assert.deepEqual(fallbacks, ['legal_name', 'site', 'site_total', 'direct_count', 'franchise_count', 'observed_notice', 'course_name', 'direct_manager']);
  assert.deepEqual(unused, []);
});

test('composition refuses a profile that fails validation', async () => {
  const profile = await fixture('profiles/hufshs.json');
  profile.values.site_total.fact_ids = ['NOPE'];
  await assert.rejects(compose('EB1', profile), error => error.code === 'PROFILE_INVALID' && error.details.errors[0].code === 'PROFILE_FACT_UNKNOWN');
});

test('B3 uses the cafe frame fallback sentences when the store count and post count are missing', async () => {
  const profile = await fixture('profiles/coffeenie.json');
  for (const key of ['site_total', 'direct_count', 'franchise_count', 'new_product_posts']) delete profile.values[key];
  const { ir } = await compose('B3', profile);
  assert.deepEqual(ir.pages[0].headline, ['커피니 본사는', '확인이 필요한 매장에만 연락합니다.']);
  assert.equal('support' in ir.pages[0], false);
  assert.deepEqual(ir.pages[1].observed, { text: '커피니는 최근 공주 바밤 라떼를 소개했습니다.', evidence_ids: ['F8'] });
  assert.equal(ir.pages[3].support, '가맹점 직원에게는 점주가 배정합니다.');
  assert.equal(ir.pages[0].visual.screen.rows[1].store, 'B매장');
});

test('B3 shows the generic new product when the recent menu is missing', async () => {
  const profile = await fixture('profiles/coffeenie.json');
  delete profile.values.recent_menu;
  delete profile.values.new_product_posts;
  const { ir } = await compose('B3', profile);
  assert.equal(ir.pages[0].visual.screen.standard, '신제품 기준');
  assert.equal(ir.pages[3].steps[2].screen.task, '신제품 적용 사진 다시 등록');
  assert.equal('observed' in ir.pages[1], false);
  assert.equal('recent_menu' in ir.company, false);
});

test('the customer word replaces the site noun except in the page-1 descriptor', async () => {
  const profile = await fixture('profiles/fictional-academy.json');
  profile.values.site = { value: '캠퍼스', fact_ids: ['T1'] };
  const { ir } = await compose('EB1', profile);
  assert.equal(ir.terms.site, '캠퍼스');
  assert.deepEqual(ir.terms.avoid, ['매장', '분원']);
  assert.deepEqual(ir.pages[3].headline, ['파이소가 알리고, 본사가 승인하고,', '캠퍼스가 처리합니다.']);
  assert.equal(ir.pages[0].descriptor, '프랜차이즈와 학원을 위한 AI 운영 담당자');
});

test('the sender keeps visible placeholders until a sender profile is configured', () => {
  assert.deepEqual(DEFAULT_SENDER, {
    company: '[발신 회사명]',
    product: '마이파이소',
    product_en: 'MyPAISO',
    tagline: 'MY PIE, MY BUSINESS',
    contact: '[담당자 이름] · [연락처]',
  });
});

test('composition merges a configured sender and omits the color source when it is unknown', async () => {
  const profile = await fixture('profiles/fictional-academy.json');
  delete profile.brand_design.colors[0].where;
  const { ir } = await composeBooklet({ ...(await repository.loadCard('EB1')), profile, assets: { scenes: (await repository.loadCard('EB1')).assets.scenes, shared: SHARED }, sender: { company: '예시 공급사' } });
  assert.equal(ir.sender.company, '예시 공급사');
  assert.equal(ir.sender.contact, DEFAULT_SENDER.contact);
  assert.equal(ir.chrome.footer, '가상 고객사 예시 · 예시 공급사');
  assert.equal('where' in ir.company.brand_design.colors[0], false);
});

test('composition rejects cards without a site noun for their perspective, reserved slot names and non-object IR', async () => {
  const { pack, card } = await repository.loadCard('EB1');
  const profile = await fixture('profiles/hufshs.json');
  const assets = { shared: SHARED };
  assert.throws(() => composeBooklet({ pack: { ...pack, site_nouns: {} }, card, profile, assets }), { code: 'PACK_SITE_NOUN_MISSING' });
  assert.throws(() => composeBooklet({ pack, card: { ...card, slots: { ...card.slots, facts: { label: '사실' } } }, profile, assets }), { code: 'CARD_SLOT_RESERVED' });
  assert.throws(() => composeBooklet({ pack, card: { ...card, derive: {}, ir: '{brand}' }, profile, assets }), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => composeBooklet({ pack, card: { ...card, derive: undefined, ir: { $if: '$legal_name', $then: [] } }, profile, assets }), { code: 'TEMPLATE_SYNTAX' });
});

test('composition works for a minimal card without slots, features or assets', async () => {
  const { pack } = await repository.loadCard('EB1');
  const profile = { schema: 'cal-booklet-profile/v0.1', is_fictional: true, values: {}, facts: [] };
  const card = { id: 'T0', perspective: 'franchise_headquarters', ir: { site: '{pack.site_default}', features: '{=card.features_used}' } };
  const { ir, fallbacks, unused } = composeBooklet({ pack, card, profile });
  assert.deepEqual(ir, { site: '분원', features: [] });
  assert.deepEqual([fallbacks, unused], [[], []]);
});
