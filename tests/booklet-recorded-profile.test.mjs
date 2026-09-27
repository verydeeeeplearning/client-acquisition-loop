import test from 'node:test';
import assert from 'node:assert/strict';
import { composeRecordedProfile } from '../packages/booklet/application/compose-recorded-profile.mjs';

const card = {
  id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'approved', version: 2,
  slots: { brand: { required: true }, site_total: { type: 'integer' } },
  ir: { source: 'approved-card', company: { name: '{brand}', facts: '{=facts}', brand_colors: '{=brand_colors}' }, sender: '{=sender}' },
};
const pack = { industry_id: 'education', site_nouns: { franchise_headquarters: '분원' } };
const account = { name: '외대HS어학원', industry_id: 'education' };
const segment = { industry_id: 'education', subsegment_id: 'foreign_language_academy', entity_role: 'franchise_headquarters' };
const facts = [
  { id: 'F1', kind: 'franchise_disclosure', text: '외대HS어학원 정보공개서' },
  { id: 'F2', kind: 'store_count', value: 47, text: '2025년 말 사업장 47곳' },
  { id: 'F3', kind: 'brand_color', value: '#002d56', text: '공식 색' },
];
const profile = () => ({ schema: 'cal-booklet-profile/v0.1', is_fictional: false, values: { brand: { value: account.name, fact_ids: ['F1'] }, site_total: { value: 47, fact_ids: ['F2'] } }, brand_design: { colors: [{ hex: '#002d56', role: 'primary', fact_ids: ['F3'] }] }, facts: [{ id: 'F9', text: '주입된 사실' }] });
const input = () => ({ account, segment, facts, plan: { hero_card_id: 'EB1' }, profile: profile(), sender: { company: '테스트 회사' } });
const ports = { packs: { loadCard: async () => ({ pack, card, assets: { scenes: {} } }) }, assets: { shared: {} } };

test('rebuilds the IR from the approved card and canonical recorded facts', async () => {
  const result = await composeRecordedProfile(input(), ports);
  assert.equal(result.ir.source, 'approved-card');
  assert.equal(result.ir.company.name, account.name);
  assert.deepEqual(result.ir.company.facts, facts);
  assert.deepEqual(result.profile.facts, facts);
  assert.equal(result.ir.sender.company, '테스트 회사');
  assert.equal(result.card.id, 'EB1');
});

test('rejects unrecorded evidence and a color that differs from the recorded fact', async () => {
  const unknown = input();
  unknown.profile.values.brand.fact_ids = ['F9'];
  await assert.rejects(composeRecordedProfile(unknown, ports), { code: 'PROFILE_INVALID' });
  const color = input();
  color.profile.brand_design.colors[0].hex = '#ffffff';
  await assert.rejects(composeRecordedProfile(color, ports), { code: 'PROFILE_COLOR_UNRECORDED' });
  const number = input();
  number.profile.values.site_total.value = 999;
  await assert.rejects(composeRecordedProfile(number, ports), { code: 'PROFILE_VALUE_UNRECORDED' });
});

test('rejects changes to the account name and source card status', async () => {
  const other = input();
  other.profile.values.brand.value = '다른 회사';
  await assert.rejects(composeRecordedProfile(other, ports), { code: 'PROFILE_BRAND_MISMATCH' });
  await assert.rejects(composeRecordedProfile(input(), { ...ports, packs: { loadCard: async () => ({ pack, card: { ...card, status: 'draft' }, assets: {} }) } }), { code: 'CARD_NOT_APPROVED' });
});
