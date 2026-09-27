import test from 'node:test';
import assert from 'node:assert/strict';
import { hasBatchim, attachParticle } from '../packages/booklet/domain/korean.mjs';

test('hasBatchim reads the final Hangul syllable', () => {
  assert.equal(hasBatchim('분원'), true);
  assert.equal(hasBatchim('브랜치'), false);
  assert.equal(hasBatchim('커피니'), false);
  assert.equal(hasBatchim('매장'), true);
});

test('hasBatchim reads digits and Latin letters by their Korean pronunciation', () => {
  assert.equal(hasBatchim('4.0'), true);   // 영
  assert.equal(hasBatchim('2'), false);    // 이
  assert.equal(hasBatchim('YBM'), true);   // 엠
  assert.equal(hasBatchim('SLP'), false);  // 피
  assert.equal(hasBatchim('HS'), false);   // 에스
});

test('hasBatchim ignores closing brackets and quotes and returns null for unknown endings', () => {
  assert.equal(hasBatchim('B매장(직영)'), true);
  assert.equal(hasBatchim("'브랜치'"), false);
  assert.equal(hasBatchim('★'), null);
  assert.equal(hasBatchim(''), null);
});

test('attachParticle selects each supported pair by the final sound', () => {
  const cases = [
    ['분원', '이/가', '분원이'], ['브랜치', '이/가', '브랜치가'],
    ['매장', '은/는', '매장은'], ['커피니', '은/는', '커피니는'],
    ['교재', '을/를', '교재를'], ['공주 바밤 라떼', '을/를', '공주 바밤 라떼를'], ['매장', '을/를', '매장을'],
    ['분원', '과/와', '분원과'], ['브랜치', '과/와', '브랜치와'],
    ['학원', '으로/로', '학원으로'], ['브랜치', '으로/로', '브랜치로'], ['교실', '으로/로', '교실로'],
    ['SLP', '이/가', 'SLP가'], ['YBM', '은/는', 'YBM은'],
  ];
  for (const [word, pair, expected] of cases) assert.equal(attachParticle(word, pair), expected, `${word} + ${pair}`);
});

test('attachParticle uses the consonant form when the final sound is unknown', () => {
  assert.equal(attachParticle('★', '이/가'), '★이');
});

test('attachParticle rejects unsupported particle pairs', () => {
  assert.throws(() => attachParticle('분원', '의/에'), { code: 'TEMPLATE_PARTICLE_UNKNOWN' });
});
