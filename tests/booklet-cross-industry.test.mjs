import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { crossIndustryPhrases } from '../packages/booklet/domain/rules/cross-industry.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = new YamlPackRepository({ root });
const card = (id, industry_id, strings) => ({ id, industry_id, derive: {}, ir: { pages: [{ captions: strings.map(text => ({ icon: 'calendar', text })) }] } });

test('flags EB1 sentences that keep the structure of a cafe sentence (EB1 customer review 4.2)', async () => {
  const eb1 = (await repository.loadCard('EB1')).card;
  const b3 = (await repository.loadCard('B3')).card;
  const warnings = crossIndustryPhrases(eb1, [b3]);
  const flagged = new Map(warnings.map(w => [w.detail.text, w]));
  // The 3 sentences that the review asked to rewrite, and 1 sentence that it kept after a human check.
  for (const text of ['{SITE} 면담 대신 답글 확인과 확인 전화', '물류 확인 후 {SITE} 안내', '파일럿 {SITE}에 새 학기 수업 기준과 주간 운영 공지 배포', '보호자 문의로 먼저 알게 되는 미적용 {SITE}']) {
    assert.ok(flagged.has(text), text);
    assert.equal(flagged.get(text).rule, '업종 간 문장 대조');
    assert.equal(flagged.get(text).detail.other_card, 'B3');
  }
  assert.equal(flagged.get('{SITE} 면담 대신 답글 확인과 확인 전화').detail.other_text, '{SITE} 방문 대신 사진 대조와 확인 전화');
  assert.equal(flagged.get('{SITE} 면담 대신 답글 확인과 확인 전화').where, 'EB1 ir.pages[1].captions[0].text');
  assert.match(flagged.get('{SITE} 면담 대신 답글 확인과 확인 전화').msg, /B3/);
  // A sentence rewritten for the industry and a sentence shared word for word by the common template are not flagged.
  assert.ok(!flagged.has('강사가 앱을 설치해야 합니까?'));
  assert.ok(!flagged.has('{SITE}마다 달라지는 적용 시점'));
});

test('compares only cards of other industries and ignores short labels, weak matches and identical sentences', () => {
  const cafe = card('B3', 'cafe_restaurant', ['신메뉴 사진 대조 후 확인 전화', '오늘 할 일', '예시 화면 · 가상 데이터', '확인 요청 3건 검토']);
  const academy = card('EB1', 'education', ['새 교재 확인 후 확인 전화', '오늘 할 것', '예시 화면 · 가상 데이터', '원장에게 자료 확인 요청']);
  assert.deepEqual(crossIndustryPhrases(academy, [card('EB2', 'education', ['신메뉴 사진 대조 후 확인 전화'])]), []);
  const warnings = crossIndustryPhrases(academy, [cafe]);
  assert.deepEqual(warnings.map(w => w.detail.text), ['새 교재 확인 후 확인 전화']);
  assert.deepEqual(warnings[0].detail, { text: '새 교재 확인 후 확인 전화', other_card: 'B3', other_where: 'ir.pages[0].captions[0].text', other_text: '신메뉴 사진 대조 후 확인 전화', shared: 3, total: 6 });
});

test('reports the most similar sentence once per sentence', () => {
  const cafe = card('B3', 'cafe_restaurant', ['물류 확인 후 점장 안내', '물류 확인 후 점주 안내']);
  const academy = card('EB1', 'education', ['물류 확인 후 {SITE} 안내']);
  const warnings = crossIndustryPhrases(academy, [cafe]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].detail.other_text, '물류 확인 후 점장 안내');
  assert.equal(warnings[0].detail.shared, 4);
});
