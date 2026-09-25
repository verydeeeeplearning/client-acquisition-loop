// Slot filling for customer-facing master text. `{key}` is a slot; `{key}[이/가]` picks
// the particle that matches the filled value. A value is plain text or
// {text, fallback}; the fallback is used when any slot in `text` has no value.
const SLOT = /\{([^{}]+)\}(?:\[([^\]/]+)\/([^\]/]+)\])?/g;
const HANGUL_START = 0xac00, HANGUL_END = 0xd7a3;
// Final consonant of each digit and Latin letter as read aloud in Korean.
// 0 means the reading ends in a vowel; 8 is ㄹ.
const DIGIT_FINAL = { 0: 21, 1: 8, 2: 0, 3: 16, 4: 0, 5: 0, 6: 1, 7: 8, 8: 8, 9: 0 };
const LETTER_FINAL = { l: 8, m: 16, n: 4, r: 8 };

function finalConsonant(value) {
  const chars = [...String(value)].reverse();
  for (const char of chars) {
    const code = char.codePointAt(0);
    if (code >= HANGUL_START && code <= HANGUL_END) return (code - HANGUL_START) % 28;
    if (/[0-9]/.test(char)) return DIGIT_FINAL[char];
    if (/[A-Za-z]/.test(char)) return LETTER_FINAL[char.toLowerCase()] ?? 0;
    // Skip closing punctuation, quotes and spaces; they do not change the particle.
    if (/[\s'"’”)\]}.,·%]/.test(char)) continue;
    return 0;
  }
  return 0;
}

// `withConsonant` follows a final consonant, `withVowel` follows a vowel.
// 으로/로 also takes 로 after ㄹ.
export function particle(value, withConsonant, withVowel) {
  const final = finalConsonant(value);
  if (withConsonant === '으로' && final === 8) return withVowel;
  return final ? withConsonant : withVowel;
}

export const slotKeys = text => [...String(text).matchAll(SLOT)].map(match => match[1]);

// Fill one string. `lookup(key)` returns the display value or undefined when missing.
export function fill(text, lookup) {
  const missing = [];
  const result = String(text).replace(SLOT, (whole, key, withConsonant, withVowel) => {
    const value = lookup(key);
    if (value === undefined || value === null || value === '') { missing.push(key); return whole; }
    return withConsonant ? `${value}${particle(value, withConsonant, withVowel)}` : String(value);
  });
  return { text: result, missing };
}

// Resolve a master value (string, string[], or {text, fallback}). Throws when the
// chosen variant still has a missing slot: the master check guarantees fallbacks only
// use slots that always resolve, so this signals a composer bug or bad input.
export function resolve(value, lookup, where = 'value') {
  const variant = value && typeof value === 'object' && !Array.isArray(value) ? value : { text: value };
  const attempt = input => {
    if (Array.isArray(input)) {
      const parts = input.map(line => fill(line, lookup));
      return { text: parts.map(part => part.text), missing: parts.flatMap(part => part.missing) };
    }
    return fill(input, lookup);
  };
  const first = attempt(variant.text);
  if (!first.missing.length) return { value: first.text, used_fallback: false };
  if (variant.fallback === undefined) throw Object.assign(new Error(`${where} needs slot ${first.missing.join(', ')}`), { code: 'SLOT_REQUIRED', missing: first.missing });
  const second = attempt(variant.fallback);
  if (second.missing.length) throw Object.assign(new Error(`${where} fallback needs slot ${second.missing.join(', ')}`), { code: 'SLOT_REQUIRED', missing: second.missing });
  return { value: second.text, used_fallback: true };
}

// Customer text may not quote prices or promise results. A number followed by 원 is a
// price ("30만원으로", "3,000원"), except for words that only start with 원 such as
// 원칙, 원인 or 원가율; "원가량" still reads as a price.
export const PRICE_PATTERN = /\d[\d,.]*\s*(?:천|만|억)?\s*원(?!칙|인|리|료|두|본|래|형|점|문|고|활|격|재료|산지|가(?!량))/;
export const GUARANTEE_PATTERN = /성과\s*보장|무조건|100\s*%|확정 수익|보장합니다/;

// Number tokens as they appear in text ("1.5일" -> "1.5", "09:00" -> "09", "00").
export const numberTokens = text => String(text).match(/\d+(?:[.,]\d+)*/g) ?? [];
