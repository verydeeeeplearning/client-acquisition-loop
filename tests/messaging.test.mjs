import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MESSAGE_AREAS, MESSAGE_LIBRARY_VERSION, cardsForIndustry, validateMessageLibrary } from '../packages/industries/messaging.mjs';

const taxonomy = JSON.parse(readFileSync(new URL('../config/taxonomy.default.json', import.meta.url), 'utf8'));
const library = JSON.parse(readFileSync(new URL('../config/message-cards.v1.json', import.meta.url), 'utf8'));
const categoryIds = taxonomy.categories.map(category => category.id);
const check = candidate => validateMessageLibrary(candidate, { categoryIds });

test('versioned cards cover every taxonomy industry with three distinct, immutable areas', () => {
  assert.equal(MESSAGE_LIBRARY_VERSION, 'v1');
  assert.deepEqual(MESSAGE_AREAS, ['revenue_repeat', 'customer_care', 'operations_economics']);
  assert.equal(Object.isFrozen(MESSAGE_AREAS), true);
  assert.equal(check(library), true);
  const allIds = [];
  for (const industryId of categoryIds) {
    const cards = cardsForIndustry(industryId);
    assert.equal(cards.length, 3);
    assert.equal(Object.isFrozen(cards), true);
    assert.deepEqual(cards.map(card => card.area), MESSAGE_AREAS);
    assert.ok(cards.every(card => card.industry_id === industryId && Object.isFrozen(card)));
    assert.ok(cards.every(card => card.question.endsWith('?') && card.validation_question.endsWith('?')));
    allIds.push(...cards.map(card => card.id));
  }
  assert.equal(new Set(allIds).size, 21);
  assert.equal(cardsForIndustry('fitness'), cardsForIndustry('fitness'));
  assert.throws(() => { cardsForIndustry('fitness')[0].title = '수정'; }, TypeError);
  assert.throws(() => cardsForIndustry('unknown_industry'), { code: 'INVALID_MESSAGE_LIBRARY' });
});

test('cards preserve the industry-specific pain point in each planned area', () => {
  const expected = {
    cafe_restaurant: [/첫 주문/, /단체 주문/, /메뉴/],
    retail: [/상품/, /재입고/, /품절/],
    beauty_wellness: [/시술/, /시술자/, /공석/],
    fitness: [/회원권/, /체험/, /기구/],
    education: [/다음 과정/, /수강 상담/, /보강/],
    home_services: [/작업 완료/, /같은 문제/, /현장 조건/],
    professional_services: [/첫 의뢰/, /담당자/, /검토자/]
  };
  for (const [industryId, patterns] of Object.entries(expected)) {
    cardsForIndustry(industryId).forEach((card, index) => assert.match(`${card.title} ${card.question}`, patterns[index]));
  }
});

test('malformed, duplicate, missing-area and unsafe copy fail closed', () => {
  const variants = [
    candidate => { candidate.version = 'v2'; },
    candidate => { delete candidate.cards.fitness; },
    candidate => { candidate.cards.other = candidate.cards.fitness; },
    candidate => { candidate.cards.fitness.pop(); },
    candidate => { candidate.cards.fitness[1].id = candidate.cards.fitness[0].id; },
    candidate => { candidate.cards.fitness[1].area = 'revenue_repeat'; },
    candidate => { candidate.cards.fitness[0].industry_id = 'retail'; },
    candidate => { candidate.cards.fitness[0].question = 'StoreManager가 재등록을 보장합니다?'; },
    candidate => { candidate.cards.fitness[0].hypothesis = '재등록률이 올라갑니다.'; },
    candidate => { candidate.cards.fitness[0].title = '<script>alert(1)</script>'; },
    candidate => { candidate.cards.fitness[0].validation_question = 'sales@example.com?'; },
    candidate => { candidate.cards.fitness[0].disconfirming_signal = 'https://example.com'; },
    candidate => { candidate.cards.fitness[0].unknown = 'unexpected'; }
  ];
  for (const mutate of variants) {
    const candidate = structuredClone(library);
    mutate(candidate);
    assert.throws(() => check(candidate), { code: 'INVALID_MESSAGE_LIBRARY' });
  }
});
