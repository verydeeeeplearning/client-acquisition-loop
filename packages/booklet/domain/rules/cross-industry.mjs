import { ID_KEYS, walk } from './strings.mjs';

// Cross-industry sentence comparison (EB1 customer review 4.2). A card sentence that keeps the word order of a sentence
// from another industry's card and swaps only some words can carry a meaning that does not fit the new industry
// (for example '물류 확인 후 {SITE} 안내' taken from a cafe card). The rule cannot judge the meaning, so it only warns.
const PARTICLES = ['으로', '에서', '에게', '까지', '마다', '부터', '처럼', '보다', '이', '가', '은', '는', '을', '를', '과', '와', '로', '에', '의', '도', '만'];
const PLACEHOLDER = /\{[^{}]*\}/g;
const WORD = /[가-힣A-Za-z0-9□]/;
const EDGE_PUNCTUATION = /^[.,?!'"()]+|[.,?!'"()]+$/g;

const stripParticle = token => {
  const particle = PARTICLES.find(p => token.length > p.length && token.endsWith(p));
  return particle ? token.slice(0, -particle.length) : token;
};

// Words of a template sentence: placeholders become '□', symbols are dropped and a trailing particle is removed.
export const phraseTokens = text => text.replace(PLACEHOLDER, '□').split(/\s+/)
  .map(token => token.replace(EDGE_PUNCTUATION, ''))
  .filter(token => WORD.test(token))
  .map(stripParticle);

function commonSubsequence(a, b) {
  const row = new Array(b.length + 1).fill(0);
  for (const x of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = above;
    }
  }
  return row[b.length];
}

const phrases = card => [...walk(card.derive ?? {}, 'derive'), ...walk(card.ir ?? {}, 'ir')]
  .filter(([where, text]) => !ID_KEYS.test(where) && !text.startsWith('$'))
  .map(([where, text]) => ({ card: card.id, where, text, tokens: phraseTokens(text) }));

// Warns once per sentence of `card` with the most similar sentence of a card from another industry.
// Similar means that at least `minShared` words and at least `threshold` of the words (of the longer sentence) appear in the same order.
// Sentences shorter than `minTokens` words and sentences that another industry uses word for word (common template text) are skipped.
export function crossIndustryPhrases(card, others, { threshold = 0.5, minTokens = 4, minShared = 3 } = {}) {
  const theirs = others.filter(other => other.industry_id !== card.industry_id).flatMap(phrases);
  const identical = new Set(theirs.map(y => y.text));
  const candidates = theirs.filter(y => y.tokens.length >= minTokens);
  const warnings = [];
  for (const x of phrases(card)) {
    if (x.tokens.length < minTokens || identical.has(x.text)) continue;
    let best = null;
    for (const y of candidates) {
      const shared = commonSubsequence(x.tokens, y.tokens);
      const total = Math.max(x.tokens.length, y.tokens.length);
      if (shared >= minShared && shared / total >= threshold && (!best || shared / total > best.shared / best.total)) best = { ...y, shared, total };
    }
    if (!best) continue;
    warnings.push({
      rule: '업종 간 문장 대조',
      where: `${card.id} ${x.where}`,
      msg: `다른 업종 카드 ${best.card}의 문장과 낱말 순서가 비슷함(같은 낱말 ${best.shared}/${best.total}개). ${best.card} ${best.where}: '${best.text}'. 업종에 맞는 문장인지 사람 확인`,
      detail: { text: x.text, other_card: best.card, other_where: best.where, other_text: best.text, shared: best.shared, total: best.total },
    });
  }
  return warnings;
}
