import test from 'node:test';
import assert from 'node:assert/strict';
import { draftProfile } from '../packages/booklet/application/draft-profile.mjs';

const account = { id: 'hufshs', name: '외대HS어학원', industry_id: 'education' };
const segment = { industry_id: 'education', subsegment_id: 'foreign_language_academy', entity_role: 'franchise_headquarters' };
const card = {
  id: 'EB1', industry_id: 'education', segment_id: 'foreign_language_academy', perspective: 'franchise_headquarters', status: 'approved',
  slots: { brand: { label: '브랜드명', required: true }, site: { label: '사업장 낱말' }, site_total: { label: '사업장 수', type: 'integer' }, observed_notice: { label: '최근 공지', needs_text: true } },
};
const facts = [
  { id: 'F1', kind: 'franchise_disclosure', text: '외대HS어학원 정보공개서', source_url: 'https://franchise.ftc.go.kr/a' },
  { id: 'F2', kind: 'store_count', value: 47, text: '2025년 말 사업장 47곳', source_url: 'https://franchise.ftc.go.kr/a' },
  { id: 'F3', kind: 'brand_color', value: '#002d56', text: '공식 사이트 주 색', source_url: 'https://example.com/' },
];
const ports = given => ({ packs: { loadCard: async () => ({ pack: { industry_id: 'education' }, card: given ?? card }) } });
const input = () => ({ account, segment, facts, plan: { hero_card_id: 'EB1', slots: [] } });

test('declared factual slots retain current evidence and leave conflicting hours for review', async () => {
  const given = { ...input(), facts: [...facts,
    { id: 'F10', kind: 'business_hours', value: '오전 6시부터 밤 12시까지', text: '가상 매장은 오전 6시부터 밤 12시까지 운영합니다.', as_of_date: '2026-09-29' },
    { id: 'F11', kind: 'business_hours', value: '오전 9시부터 오후 6시까지', text: '이전 운영시간입니다.', as_of_date: '2026-09-01' }] };
  const withHours = { ...card, slots: { ...card.slots, opening_hours: { label: '영업시간', needs_text: true } } };
  const current = await draftProfile(given, ports(withHours));
  assert.deepEqual(current.profile.values.opening_hours, { value: given.facts.at(-2).value, text: given.facts.at(-2).text, fact_ids: ['F10'] });
  given.facts.push({ id: 'F12', kind: 'business_hours', value: '24시간', text: '상충하는 운영시간입니다.', as_of_date: '2026-09-29' });
  const ambiguous = await draftProfile(given, ports(withHours));
  assert.equal(ambiguous.profile.values.opening_hours, undefined);
  assert.deepEqual(ambiguous.missing.find(item => item.slot === 'opening_hours').candidate_fact_ids, ['F10', 'F11', 'F12']);
});

test('drafts a profile from recorded facts and lists missing card slots with evidence candidates', async () => {
  const result = await draftProfile(input(), ports());
  assert.equal(result.profile.schema, 'cal-booklet-profile/v0.1');
  assert.equal(result.profile.values.brand.value, account.name);
  assert.deepEqual(result.profile.values.brand.fact_ids, ['F1']);
  assert.deepEqual(result.profile.values.site_total, { value: 47, fact_ids: ['F2'] });
  assert.deepEqual(result.profile.brand_design.colors, [{ hex: '#002d56', role: 'primary', fact_ids: ['F3'], where: '공식 사이트 주 색' }]);
  assert.deepEqual(result.missing.map(item => item.slot), ['site', 'observed_notice']);
  assert.deepEqual(result.available_evidence.map(item => item.id), ['F1', 'F2', 'F3']);
  assert.equal(result.brand_roles_required, false);
});

test('keeps multiple official colors as candidates until a person assigns primary and secondary', async () => {
  const given = input();
  given.facts.push({ id: 'F4', kind: 'brand_color', value: '#b1872e', text: '공식 사이트 보조 색', source_url: 'https://example.com/' });
  const result = await draftProfile(given, ports());
  assert.equal(result.profile.brand_design, undefined);
  assert.deepEqual(result.brand_color_candidates.map(item => item.fact_id), ['F3', 'F4']);
  assert.equal(result.brand_roles_required, true);
});

test('a plan slot is copied only when its evidence is recorded', async () => {
  const given = input();
  given.plan.slots = [{ slot: 'site', value: '브랜치', evidence_ids: ['F1'] }, { slot: 'observed_notice', value: '새 과정', evidence_ids: ['NOPE'] }];
  const result = await draftProfile(given, ports());
  assert.deepEqual(result.profile.values.site, { value: '브랜치', fact_ids: ['F1'] });
  assert.equal(result.profile.values.observed_notice, undefined);
  assert.ok(result.missing.some(item => item.slot === 'observed_notice'));
});

test('rejects an unapproved card or a mismatched detailed industry and perspective', async () => {
  await assert.rejects(draftProfile(input(), ports({ ...card, status: 'draft' })), { code: 'CARD_NOT_APPROVED' });
  await assert.rejects(draftProfile({ ...input(), segment: { ...segment, subsegment_id: 'laundry' } }, ports()), { code: 'CARD_SEGMENT_MISMATCH' });
  await assert.rejects(draftProfile({ ...input(), segment: { ...segment, entity_role: 'independent_business' } }, ports()), { code: 'CARD_SEGMENT_MISMATCH' });
  await assert.rejects(draftProfile({ ...input(), plan: { hero_card_id: 'B3' } }, ports()), { code: 'PLAN_CARD_MISMATCH' });
  await assert.rejects(draftProfile({ ...input(), approved_card_ids: ['B3'] }, ports()), { code: 'CARD_NOT_CONFIGURED' });
  const variant = { ...card, segment_variants: ['english_academy'] };
  const accepted = await draftProfile({ ...input(), segment: { ...segment, subsegment_id: 'english_academy' } }, ports(variant));
  assert.equal(accepted.card_id, 'EB1');
});
