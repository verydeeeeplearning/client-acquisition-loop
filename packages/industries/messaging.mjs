import { readFileSync } from 'node:fs';

export const MESSAGE_AREAS = Object.freeze(['revenue_repeat', 'customer_care', 'operations_economics']);
export const MESSAGE_LIBRARY_VERSION = 'v1';

const taxonomy = JSON.parse(readFileSync(new URL('../../config/taxonomy.default.json', import.meta.url), 'utf8'));
const categoryIds = taxonomy.categories.map(category => category.id);
const FIELDS = ['id', 'industry_id', 'area', 'title', 'question', 'hypothesis', 'validation_question', 'disconfirming_signal'];
const unsafeCopy = /[<>]|\b(?:https?:\/\/|www\.|mailto:|javascript:|data:)\S*|\S+@\S+|\[[^\]]+\]\([^)]+\)|\b(?:StoreManager|OpenAI|Hermes)\b|마이파이소|보장합니다|해결합니다|높여드립니다|자동 발송|자동으로 해결|매출 증가/iu;
const fail = message => { throw Object.assign(new Error(message), { code: 'INVALID_MESSAGE_LIBRARY' }); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validCopy(value, maxLength = 240) {
  return typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/u.test(value) && !unsafeCopy.test(value);
}

export function validateMessageLibrary(library, { categoryIds: expectedCategories = categoryIds } = {}) {
  if (!object(library) || Object.keys(library).sort().join(',') !== 'cards,id,version' ||
      library.id !== 'storemanager-category-message-cards' || library.version !== MESSAGE_LIBRARY_VERSION || !object(library.cards)) {
    fail('Invalid message library envelope or version');
  }
  if (!Array.isArray(expectedCategories) || expectedCategories.length !== 7 ||
      new Set(expectedCategories).size !== expectedCategories.length || expectedCategories.some(id => typeof id !== 'string')) {
    fail('Expected seven unique taxonomy categories');
  }
  const actual = Object.keys(library.cards);
  if (actual.length !== expectedCategories.length || actual.some(id => !expectedCategories.includes(id))) fail('Message categories must match taxonomy');
  const ids = new Set();
  for (const industryId of expectedCategories) {
    const cards = library.cards[industryId];
    if (!Array.isArray(cards) || cards.length !== MESSAGE_AREAS.length) fail(`Expected three cards for ${industryId}`);
    for (const [index, card] of cards.entries()) {
      if (!object(card) || Object.keys(card).sort().join(',') !== [...FIELDS].sort().join(',')) fail(`Invalid card fields for ${industryId}`);
      if (card.industry_id !== industryId || card.area !== MESSAGE_AREAS[index] ||
          card.id !== `${industryId}--${card.area}` || ids.has(card.id)) fail(`Invalid or duplicate card ID/area for ${industryId}`);
      ids.add(card.id);
      for (const field of FIELDS.slice(3)) if (!validCopy(card[field])) fail(`Unsafe or empty ${field} for ${card.id}`);
      for (const field of ['question', 'validation_question']) if (!card[field].endsWith('?')) fail(`${field} must be a question for ${card.id}`);
      if (!/(?:수 있습니다|가능성이 있습니다)\.$/u.test(card.hypothesis)) fail(`Hypothesis must remain tentative for ${card.id}`);
      if (!card.disconfirming_signal.endsWith('.')) fail(`Disconfirming signal must be observable for ${card.id}`);
    }
  }
  return true;
}

const library = JSON.parse(readFileSync(new URL('../../config/message-cards.v1.json', import.meta.url), 'utf8'));
validateMessageLibrary(library);
const cardsByIndustry = new Map(categoryIds.map(id => [id, Object.freeze(library.cards[id].map(card => Object.freeze({ ...card })))]));

export function cardsForIndustry(industryId) {
  const cards = cardsByIndustry.get(industryId);
  if (!cards) fail(`Unknown industry: ${industryId}`);
  return cards;
}
