import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, colorDistance, brandTheme } from '../packages/booklet/domain/brand.mjs';

const round = value => Math.round(value * 100) / 100;

test('contrastRatio follows the WCAG relative luminance formula', () => {
  assert.equal(round(contrastRatio('#002d56', '#ffffff')), 13.91);
  assert.equal(round(contrastRatio('#ffffff', '#002d56')), 13.91);
  assert.equal(round(contrastRatio('#ffffff', '#ffffff')), 1);
  assert.equal(round(contrastRatio('#000000', '#ffffff')), 21);
});

test('colorDistance measures the RGB distance used by the status-color rule', () => {
  // The concept review measured 59.5 between the gold secondary color and the product orange.
  assert.equal(Math.round(colorDistance('#b1872e', '#d97757') * 10) / 10, 59.5);
  assert.equal(colorDistance('#1d4ed8', '#1d4ed8'), 0);
});

test('brandTheme tints a primary color that is too close to the default ink', () => {
  const primary = { hex: '#002d56', role: 'primary', evidence_ids: ['B1'], where: '로고' };
  const theme = brandTheme({ colors: [primary, { hex: '#b1872e', role: 'secondary', evidence_ids: ['B1'] }] });
  assert.deepEqual(theme, {
    brand: primary,
    tokens: { client: '#002d56', mode: 'tint', ink: '#002d56', bg: '#e6eaee', contrast: 13.91, client2: '#b1872e' },
    // EB1 concept review observation 4: a reviewer must be able to trace every color that is not an official brand color.
    derivation: {
      client: '주 색',
      client2: '보조 색',
      ink: '주 색(기본 글자색과 대비 2 미만이므로 옅은 배경으로 제목 강조)',
      bg: '주 색 10%와 흰색 90%를 섞은 파생 색',
    },
  });
});

test('brandTheme uses plain text when the primary color is distinct from the default ink', () => {
  const theme = brandTheme({ colors: [{ hex: '#1F4E9C', role: 'primary', evidence_ids: ['B1'] }] });
  assert.equal(theme.tokens.mode, 'text');
  assert.equal(theme.tokens.ink, '#1f4e9c');
});

test('brandTheme shows a light primary as a band and keeps the ink color', () => {
  const theme = brandTheme({ colors: [{ hex: '#F5C400', role: 'primary', evidence_ids: ['T3'] }] });
  assert.equal(theme.tokens.mode, 'band');
  assert.equal(theme.tokens.ink, '#1a1d21');
  assert.equal(theme.tokens.client, '#f5c400');
  assert.equal(theme.tokens.client2, '#f5c400');
  assert.ok(theme.tokens.contrast < 3);
  assert.equal(theme.derivation.ink, '기본 글자색 #1a1d21(주 색의 흰 바탕 대비가 3 미만이므로 제목 강조는 색 띠로 표시)');
  assert.equal(theme.derivation.client2, '주 색(보조 색 없음)');
});

test('brandTheme rejects brand colors that are not #RRGGBB, because the tokens are written into CSS', () => {
  for (const colors of [
    [{ hex: '0000ff</style><script>alert(1)</script><style>x', role: 'primary', evidence_ids: ['B1'] }],
    [{ hex: '#002d56', role: 'primary', evidence_ids: ['B1'] }, { hex: 'red;}body{display:none', role: 'secondary', evidence_ids: ['B1'] }],
    [{ hex: null, role: 'primary', evidence_ids: ['B1'] }],
  ]) assert.throws(() => brandTheme({ colors }), { code: 'BRAND_COLOR_INVALID' });
});

test('brandTheme returns empty tokens without a brand design or a primary color', () => {
  const empty = { brand: null, tokens: null, derivation: null };
  assert.deepEqual(brandTheme(undefined), empty);
  assert.deepEqual(brandTheme(null), empty);
  assert.deepEqual(brandTheme({ colors: [{ hex: '#b1872e', role: 'secondary', evidence_ids: ['B1'] }] }), empty);
});
