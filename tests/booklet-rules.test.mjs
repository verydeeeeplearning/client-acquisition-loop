import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBooklet } from '../packages/booklet/domain/rules/check.mjs';
import { MarkdownFeatureLedger } from '../packages/booklet/infrastructure/markdown-feature-ledger.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { composeBooklet } from '../packages/booklet/domain/compose.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const ledgerIds = await new MarkdownFeatureLedger({ root }).ids('docs/master/feature-ledger-v0.1.md');

// Prototype render outputs (fixtures/booklet/render) and the reference check.json: the prototype checker result plus the
// documented rule changes of plan task 2.3 (fixtures/booklet/README.md section 3).
async function inputs(name) {
  const dir = `fixtures/booklet/render/${name}`;
  const html = await fs.readFile(path.join(root, dir, 'booklet.normalized.html'), 'utf8');
  return {
    ir: await readJson(`fixtures/booklet/golden/${name}.ir.json`),
    metrics: await readJson(`${dir}/metrics.json`),
    theme: await readJson(`${dir}/theme.json`),
    documentTitle: html.match(/<title>([^<]*)<\/title>/)[1],
    expected: await readJson(`${dir}/check.json`),
  };
}
const rulesOf = list => list.map(item => item.rule);

test('the feature ledger adapter reads provided and planned feature IDs from the ledger appendix', async () => {
  for (const id of ['F01', 'HQ', 'F02', 'N08', 'APR', 'ONB', 'N09', 'SUP', 'N12', 'N13']) assert.ok(ledgerIds.includes(id), id);
  // Deferred candidates (section 3.1, for example HS1) are not features.
  for (const id of ['ID', 'HS1', 'HS2']) assert.ok(!ledgerIds.includes(id), id);
  await assert.rejects(new MarkdownFeatureLedger({ root }).ids('../feature-ledger.md'), { code: 'LEDGER_PATH_OUTSIDE' });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-ledger-'));
  await fs.writeFile(path.join(dir, 'ledger.md'), '# 기능 대장\n\n| ID | 기능명 |\n|---|---|\n| F01 | 단골 |\n');
  await assert.rejects(new MarkdownFeatureLedger({ root: dir }).ids('ledger.md'), { code: 'LEDGER_FORMAT' });
  await fs.writeFile(path.join(dir, 'ledger.md'), '## 부록. 앱이 쓰는 값\n\n| ID | 상태 | 짧은 이름 | 승인 상태 |\n|---|---|---|---|\n| F01 | 제공 중 | - | 초안 |\n| N01 | 개발 예정 | - | 초안 |\n| X01 | 컨셉 밖 | - | 초안 |\n');
  assert.deepEqual(await new MarkdownFeatureLedger({ root: dir }).ids('ledger.md'), ['F01', 'N01']);
  await fs.rm(dir, { recursive: true, force: true });
});

test('uses the default avoided site noun and requires a brand color for a real company', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  // An IR without terms.avoid whose site noun is not '매장' checks '매장' only.
  input.ir.terms = { ...input.ir.terms, avoid: undefined };
  input.ir.pages[1].captions[0].text = '매장 면담 대신 답글 확인과 분원 확인 전화';
  const avoided = checkBooklet({ ...input, ledgerIds }).errors.filter(e => e.rule === '사업장 낱말').map(e => e.msg);
  assert.deepEqual(avoided, ["'브랜치' 대신 '매장' 사용: 매장 면담 대신 답글 확인과 분원 확인 전화"]);
  // A real-company sample without brand colors is an error; a fictional sample without brand colors is not.
  input.ir.company.brand_design = undefined;
  assert.deepEqual(checkBooklet({ ...input, ledgerIds }).errors.filter(e => e.rule === '고객 브랜드 층').map(e => e.where), ['company.brand_design']);
  input.ir.status = 'sample_fictional';
  assert.deepEqual(checkBooklet({ ...input, ledgerIds }).errors.filter(e => e.rule === '고객 브랜드 층'), []);
});

for (const name of ['EB1-hufshs', 'EB1-fictional-academy-149', 'EB1-fictional-academy-fallback', 'B3-coffeenie']) {
  test(`${name} check matches the reference result`, async () => {
    const { expected, ...input } = await inputs(name);
    assert.deepStrictEqual(checkBooklet({ ...input, ledgerIds }), expected);
  });
}

test('flags banned and exaggerated phrases, questions, unapproved numbers and avoided site nouns', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.ir.pages[1].captions[0].text = '효과를 보장하는 매장 확인 12% 개선';
  input.ir.pages[2].headline = ['확인이 필요한 브랜치만', '먼저 표시될까요?'];
  input.ir.pages[4].qa[0].a = '내 가게 매니저가 AI가 알아서 처리합니다 — 우리 제품';
  const result = checkBooklet({ ...input, ledgerIds });
  const rules = rulesOf(result.errors);
  for (const rule of ['과장 표현', '사업장 낱말', '숫자 출처', '제목', '질문형 문장', '서비스명', '컨셉 헌장 9-5', '문체 규칙 11(줄표)', '문체 규칙 2(우리 대신 제품명이나 공급사)']) assert.ok(rules.includes(rule), rule);
  assert.equal(result.ok, false);
});

test('flags real site names in example screens, unknown evidence and unknown features', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.ir.pages[0].visual.screen.rows[0].store = '용인보라 브랜치';
  input.ir.personalization[0].evidence_ids = ['ZZ'];
  input.ir.features_used = [...input.ir.features_used, 'XX9'];
  input.ir.pages[0].descriptor = '프랜차이즈와 브랜치를 위한 AI 운영 담당자';
  const rules = rulesOf(checkBooklet({ ...input, ledgerIds }).errors);
  for (const rule of ['익명 사업장 표기', '사실 범위', '기능 연결', '서비스 설명']) assert.ok(rules.includes(rule), rule);
});

test('flags mascot placement, layout issues, small fonts, missing example labels and budgets from metrics', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.metrics[1].mascots.push({ asset: 'R1', in_screen: true, in_answer: true, status_bg: 'rgb(243, 244, 246)' });
  input.metrics[2].issues.push({ kind: 'text_overlap', a: 'x', b: 'y' });
  input.metrics[3].min_font.copy = 18;
  input.metrics[4].min_font.copy = 22;
  input.metrics[0].labels = [];
  input.metrics[5].chars.copy = 400;
  input.ir.pages[1].mascot = { slot: 'guide', asset: 'R6' };
  input.ir.pages[4].mascot = { slot: 'answer_avatar', asset: 'R6' };
  const result = checkBooklet({ ...input, ledgerIds });
  const errors = result.errors.map(e => `${e.rule}|${e.where}`);
  for (const item of ['파이소 배치|page 2', '파이소 배치|pages[1].mascot', '파이소 배치|pages[4].mascot', '레이아웃|page 3', '글자 크기|page 4', '예시 표시|page 1']) assert.ok(errors.includes(item), item);
  assert.equal(result.errors.filter(e => e.rule === '파이소 배치' && e.where === 'page 2').length, 5);
  const warnings = result.warnings.map(w => `${w.rule}|${w.where}`);
  for (const item of ['글자 크기|page 5', '글 예산|page 6', '글 예산|total']) assert.ok(warnings.includes(item), item);
});

test('flags strings that the renderer added and a document title outside the IR', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.metrics[0].texts.push({ text: '렌더러가 넣은 문구' });
  input.documentTitle = '마이파이소 · 임의 제목';
  const found = checkBooklet({ ...input, ledgerIds }).errors.filter(e => e.rule === '렌더러 고정 문자열').map(e => e.where);
  assert.deepEqual(found, ['document title', 'page 1']);
});

test('checks the customer brand layer: evidence, primary color, contrast and status-color proximity', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  const low = structuredClone(input);
  low.theme.tokens = { ...low.theme.tokens, mode: 'text', contrast: 2.5, client: '#1f50d0' };
  low.ir.company.brand_design.colors[0].hex = 'navy';
  low.ir.company.brand_design.colors[1].evidence_ids = ['NOPE'];
  const result = checkBooklet({ ...low, ledgerIds });
  const brandErrors = result.errors.filter(e => e.rule === '고객 브랜드 층').map(e => e.msg);
  assert.equal(brandErrors.length, 3);
  assert.ok(result.warnings.some(w => w.rule === '고객 브랜드 층' && w.msg.includes('사용자 행동')));

  const band = structuredClone(input);
  band.theme.tokens = { ...band.theme.tokens, mode: 'band', contrast: 1.6 };
  assert.ok(checkBooklet({ ...band, ledgerIds }).notes.some(n => n.rule === '고객 브랜드 층'));

  const missing = structuredClone(input);
  missing.ir.company.brand_design.colors = [{ hex: '#002d56', role: 'secondary', evidence_ids: ['B1'] }];
  missing.theme = { brand: null, tokens: null };
  const rules = checkBooklet({ ...missing, ledgerIds }).errors.filter(e => e.rule === '고객 브랜드 층').map(e => e.where);
  assert.deepEqual(rules, ['company.brand_design', 'theme.json']);
});

test('checks example labels, the service descriptor and the page-3 nameplate at 26px', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.metrics[0].min_font.label = 25;
  input.metrics[0].min_font.descriptor = 25;
  input.metrics[2].min_font.guide_name = 25;
  const result = checkBooklet({ ...input, ledgerIds });
  assert.deepEqual(result.errors.filter(e => e.rule === '글자 크기').map(e => e.where), [
    'page 1 example label', 'page 1 descriptor', 'page 3 guide name',
  ]);
});

test('records the tint emphasis method in the deterministic check', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  input.theme.tokens.mode = 'tint';
  input.theme.derivation.ink = '주 색(기본 글자색과 대비 2 미만이므로 옅은 배경으로 제목 강조)';
  assert.ok(checkBooklet({ ...input, ledgerIds }).notes.some(n => n.rule === '고객 브랜드 층' && n.msg.includes('옅은 배경')));
});

test('rule 16 compares every brand color with the status colors (EB1 concept review issue 3)', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  const brandWarnings = result => result.warnings.filter(w => w.rule === '고객 브랜드 층');
  // The gold secondary color of 외대HS어학원 is 59.5 away from the product orange.
  assert.deepEqual(brandWarnings(checkBooklet({ ...input, ledgerIds })), [
    { rule: '고객 브랜드 층', where: 'company.brand_design.colors[1]', msg: '고객 브랜드 보조 색 #b1872e가 마이파이소 주황 색 #d97757과 비슷함(거리 59). 혼동 여부 사람 확인' },
  ]);
  const near = structuredClone(input);
  near.theme.tokens = { ...near.theme.tokens, client: '#1f50d0' };
  near.ir.company.brand_design.colors[1].hex = '#B0600A';
  assert.deepEqual(brandWarnings(checkBooklet({ ...near, ledgerIds })), [
    { rule: '고객 브랜드 층', where: 'theme.json', msg: '고객 브랜드 주 색 #1f50d0이 사용자 행동 색 #1d4ed8과 비슷함(거리 8). 혼동 여부 사람 확인' },
    { rule: '고객 브랜드 층', where: 'company.brand_design.colors[1]', msg: '고객 브랜드 보조 색 #b0600a가 대기 색 #b45309와 비슷함(거리 14). 혼동 여부 사람 확인' },
  ]);
  // A color with another role and an invalid hex value: the first is compared, the second is reported as a format error only.
  near.ir.company.brand_design.colors[1] = { hex: '#15803E', role: 'accent', evidence_ids: ['B1'] };
  near.ir.company.brand_design.colors.push({ hex: 'green', role: 'secondary', evidence_ids: ['B1'] });
  const result = checkBooklet({ ...near, ledgerIds });
  assert.deepEqual(brandWarnings(result).map(w => w.msg).slice(1), ['고객 브랜드 색 #15803e가 완료 색 #15803d와 비슷함(거리 1). 혼동 여부 사람 확인']);
  assert.deepEqual(result.errors.filter(e => e.rule === '고객 브랜드 층').map(e => e.msg), ['색 값 형식 오류: green']);
});

test('site nouns are compared as text, so that characters with a regular expression meaning cannot break the check', async () => {
  // preview_booklet takes the site noun from an agent; '브랜치(' threw a SyntaxError and '센터+' flagged every example site.
  const { expected, ...input } = await inputs('EB1-hufshs');
  const { pack, card, assets } = await new YamlPackRepository({ root }).loadCard('EB1');
  const profile = await readJson('fixtures/booklet/profiles/hufshs.json');
  // '(.+)+' kept the unescaped check busy for more than a minute and blocked every tool of the server.
  for (const site of ['센터+', '브랜치(', '캠퍼스[1]', '(.+)+']) {
    profile.values.site.value = site;
    const { ir } = composeBooklet({ pack, card, profile, assets: { ...assets, shared: { R6: 'mascot.png' } } });
    const started = Date.now();
    const result = checkBooklet({ ...input, ir, ledgerIds });
    assert.ok(Date.now() - started < 2000, `${site} took ${Date.now() - started} ms`);
    assert.deepEqual(result.errors.filter(e => e.rule === '익명 사업장 표기'), [], site);
  }
});

test('system-created account URLs are not treated as unsupported customer numbers', async () => {
  const { expected, ...input } = await inputs('EB1-hufshs');
  const url = 'https://cal.example.com/p/0123456789abcdef0123456789abcdef01234567';
  input.ir.pages[5].qr.url = url;
  input.ir.pages[5].link.url = url;
  delete input.ir.pages[5].qr.placeholder;
  delete input.ir.pages[5].link.placeholder;
  const result = checkBooklet({ ...input, ledgerIds });
  assert.deepEqual(result.errors.filter(item => item.rule === '숫자 출처'), []);
});
