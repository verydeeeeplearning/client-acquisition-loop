import { BookletError } from './errors.mjs';

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const RIEUL = 8;
// Korean readings of digits (영, 일, 이, 삼, ...) and Latin letters (엘, 엠, 엔, 알 end in a consonant).
const DIGIT_BATCHIM = { 0: true, 1: true, 2: false, 3: true, 4: false, 5: false, 6: true, 7: true, 8: true, 9: false };
const DIGIT_RIEUL = new Set(['1', '7', '8']);
const LETTER_BATCHIM = new Set(['L', 'M', 'N', 'R']);
const LETTER_RIEUL = new Set(['L', 'R']);
const TRAILING = /[)\]}'"’”」』>\s]+$/u;

export function finalSound(word) {
  const last = String(word).replace(TRAILING, '').at(-1);
  if (!last) return { batchim: null, rieul: false };
  const code = last.charCodeAt(0);
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) {
    const final = (code - HANGUL_FIRST) % 28;
    return { batchim: final !== 0, rieul: final === RIEUL };
  }
  if (/[0-9]/.test(last)) return { batchim: DIGIT_BATCHIM[last], rieul: DIGIT_RIEUL.has(last) };
  const letter = last.toUpperCase();
  if (/[A-Z]/.test(letter)) return { batchim: LETTER_BATCHIM.has(letter), rieul: LETTER_RIEUL.has(letter) };
  return { batchim: null, rieul: false };
}

export const hasBatchim = word => finalSound(word).batchim;

const PAIRS = { '이/가': ['이', '가'], '은/는': ['은', '는'], '을/를': ['을', '를'], '과/와': ['과', '와'], '으로/로': ['으로', '로'] };
export const PARTICLE_PAIRS = Object.freeze(Object.keys(PAIRS));

// An unknown final sound takes the consonant form, as the prototype builder did.
export function attachParticle(word, pair) {
  const forms = PAIRS[pair];
  if (!forms) throw new BookletError('TEMPLATE_PARTICLE_UNKNOWN', `Unsupported particle pair: ${pair}`, { pair });
  const { batchim, rieul } = finalSound(word);
  if (pair === '으로/로') return `${word}${batchim === false || rieul ? forms[1] : forms[0]}`;
  return `${word}${batchim === false ? forms[1] : forms[0]}`;
}
