import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile } from '../packages/booklet/domain/profile.mjs';

const card = {
  id: 'X1',
  slots: {
    brand: { label: '브랜드명', required: true },
    site_total: { label: '사업장 수', type: 'integer', requires: ['count_basis'] },
    count_basis: { label: '기준 시점' },
    observed_notice: { label: '최근 공지', needs_text: true },
    course_name: { label: '과정 이름' },
  },
};
const profile = () => ({
  schema: 'cal-booklet-profile/v0.1',
  is_fictional: false,
  values: {
    brand: { value: '가상어학원', fact_ids: ['F1'] },
    site_total: { value: 12, fact_ids: ['F1'] },
    count_basis: { value: '2025년 말', fact_ids: ['F1'] },
    observed_notice: { value: '여름 특강', text: '가상어학원은 여름 특강을 안내했습니다.', fact_ids: ['F2'] },
    phone_number: { value: '000', fact_ids: ['F1'] },
  },
  brand_design: { colors: [{ hex: '#1F4E9C', role: 'primary', fact_ids: ['F3'], where: '로고' }] },
  facts: [{ id: 'F1', text: '정보공개서' }, { id: 'F2', text: '공지' }, { id: 'F3', text: '로고 색' }],
});
const codes = result => result.errors.map(e => e.code);

test('accepts a profile whose values cite existing facts and reports fallbacks and unused values', () => {
  const result = validateProfile(profile(), card);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.fallbacks, ['course_name']);
  assert.deepEqual(result.unused, ['phone_number']);
});

test('rejects values without evidence or with unknown fact ids', () => {
  const p = profile();
  p.values.site_total.fact_ids = [];
  p.values.count_basis.fact_ids = ['F9'];
  const result = validateProfile(p, card);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['PROFILE_EVIDENCE_MISSING', 'PROFILE_FACT_UNKNOWN']);
  assert.deepEqual(result.errors.map(e => e.path), ['values.site_total.fact_ids', 'values.count_basis.fact_ids']);
});

test('rejects a missing required slot, a wrong type, an empty value and a missing companion slot', () => {
  const p = profile();
  delete p.values.brand;
  p.values.site_total.value = '열두 곳';
  delete p.values.count_basis;
  p.values.observed_notice.value = ' ';
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_REQUIRED_MISSING', 'PROFILE_TYPE', 'PROFILE_REQUIRES', 'PROFILE_VALUE_EMPTY']);
});

test('text slots take strings of bounded length and integer slots take bounded integers, because the values reach the renderer', () => {
  // Preview input comes from an agent: a year written as a number broke the number rule, and 10^8 sites exhausted the heap.
  const p = profile();
  p.values.brand.value = '가'.repeat(61);
  p.values.site_total.value = 10001;
  p.values.count_basis.value = 2025;
  p.values.observed_notice.text = '가'.repeat(201);
  assert.deepEqual(validateProfile(p, card).errors.map(e => [e.code, e.path]), [
    ['PROFILE_LENGTH', 'values.brand.value'],
    ['PROFILE_RANGE', 'values.site_total.value'],
    ['PROFILE_TYPE', 'values.count_basis.value'],
    ['PROFILE_LENGTH', 'values.observed_notice.text'],
  ]);
  // A card may set its own limits; values that the card does not read keep the loose check.
  const wide = { ...card, slots: { ...card.slots, brand: { ...card.slots.brand, max_length: 80 }, site_total: { ...card.slots.site_total, min: 1, max: 20000 } } };
  const q = profile();
  q.values.brand.value = '가'.repeat(70);
  q.values.site_total.value = 17000;
  q.values.phone_number.value = 1588;
  assert.deepEqual(validateProfile(q, wide).errors, []);
  q.values.site_total.value = 0;
  assert.deepEqual(codes(validateProfile(q, wide)), ['PROFILE_RANGE']);
});

test('rejects a slot that needs a sentence but has none', () => {
  const p = profile();
  delete p.values.observed_notice.text;
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_TEXT_MISSING']);
});

test('rejects malformed brand colors', () => {
  const p = profile();
  p.brand_design.colors = [
    { hex: 'navy', role: 'primary', fact_ids: ['F3'] },
    { hex: '#002d56', role: 'accent', fact_ids: ['F3'] },
    { hex: '#b1872e', role: 'secondary', fact_ids: [] },
  ];
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_BRAND_COLOR', 'PROFILE_BRAND_COLOR', 'PROFILE_EVIDENCE_MISSING']);
  p.brand_design.colors = [{ hex: '#002d56', role: 'primary', fact_ids: ['F3'] }, { hex: '#003366', role: 'primary', fact_ids: ['F3'] }];
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_BRAND_COLOR']);
  p.brand_design.colors = [{ hex: '#b1872e', role: 'secondary', fact_ids: ['F3'] }];
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_BRAND_COLOR']);
});

test('rejects an unknown schema, duplicate facts and a non-boolean fictional flag', () => {
  const p = profile();
  p.schema = 'other/v1';
  p.facts.push({ id: 'F1', text: '중복' });
  p.is_fictional = 'no';
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_SCHEMA', 'PROFILE_FICTIONAL_FLAG', 'PROFILE_FACT_DUPLICATE']);
});

test('rejects facts that are not a list, value entries that are not objects and empty color lists', () => {
  const p = profile();
  p.facts = 'F1';
  p.values = { brand: 'plain text' };
  p.brand_design = { colors: [] };
  assert.deepEqual(codes(validateProfile(p, card)), ['PROFILE_FACT_INVALID', 'PROFILE_VALUE_INVALID', 'PROFILE_BRAND_COLOR']);
  const q = profile();
  q.facts.push({ id: 'F4' });
  assert.deepEqual(codes(validateProfile(q, card)), ['PROFILE_FACT_INVALID']);
});
