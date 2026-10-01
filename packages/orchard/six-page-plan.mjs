import { cardSubsegment } from '../booklet/domain/profile.mjs';
import { CARD_ID } from '../booklet/domain/card-draft.mjs';
const READER = { franchise_headquarters: '본사 운영팀', franchisee: '가맹점주', independent_business: '사업장 운영자' };
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const segmentKeys = ['industry_id', 'subsegment_id', 'entity_role', 'size_band'];

export function approvedSixPageCards({ segment, cards = [], approvedCardIds }) {
  const configured = new Set(approvedCardIds ?? []);
  return cards.filter(card => card.status === 'approved' && configured.has(card.id) && card.industry_id === segment.industry_id && card.perspective === segment.entity_role && [card.segment_id, ...(card.segment_variants ?? [])].map(cardSubsegment).includes(cardSubsegment(segment.subsegment_id)));
}

export function sixPagePlanJsonSchema({ segment, cards, approvedCardIds }) {
  const allowed = approvedSixPageCards({ segment, cards, approvedCardIds });
  if (!allowed.length) fail('NO_ALLOWED_CARDS', 'No approved six-page pack card matches this company');
  const str = (max, extra = {}) => ({ type: 'string', minLength: 1, maxLength: max, ...extra });
  const evidenceIds = { type: 'array', items: str(4, { pattern: '^F\\d{1,3}$' }), minItems: 1, maxItems: 5 };
  const slotKeys = [...new Set(allowed.flatMap(card => Object.keys(card.slots ?? {})))];
  return {
    type: 'object', additionalProperties: false, required: ['segment', 'reader', 'hero_card_id', 'slots', 'email_hook', 'open_questions'],
    properties: {
      segment: { type: 'object', additionalProperties: false, required: segmentKeys, properties: Object.fromEntries(segmentKeys.map(key => [key, str(40)])) },
      reader: str(40),
      hero_card_id: str(16, { enum: allowed.map(card => card.id) }),
      slots: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['slot', 'value', 'evidence_ids'], properties: { slot: str(40, { enum: slotKeys }), value: { type: ['string', 'number'] }, evidence_ids: evidenceIds } } },
      email_hook: { type: 'object', additionalProperties: false, required: ['text', 'evidence_ids'], properties: { text: str(160), evidence_ids: evidenceIds } },
      open_questions: { type: 'array', maxItems: 8, items: str(180) },
    },
  };
}

export function checkSixPagePlan(plan, { segment, cards = [], facts = [], approvedCardIds }) {
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path, message });
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return { errors: [{ code: 'PLAN_SCHEMA', path: 'plan', message: 'A six-page plan must be an object' }], hold: null };
  if (Object.hasOwn(plan, 'supporting_card_ids')) add('PLAN_SUPPORTING_FORBIDDEN', 'supporting_card_ids', 'Six-page plans use only the hero pack card');
  for (const key of Object.keys(plan)) if (!['segment', 'reader', 'hero_card_id', 'slots', 'email_hook', 'open_questions', 'supporting_card_ids'].includes(key)) add('PLAN_SCHEMA', key, 'Unknown six-page plan field');
  if (!CARD_ID.test(plan.hero_card_id ?? '')) add('PLAN_SCHEMA', 'hero_card_id', 'A pack card ID is required');
  const allowed = approvedSixPageCards({ segment, cards, approvedCardIds });
  const card = allowed.find(item => item.id === plan.hero_card_id);
  if (!card) add('CARD_NOT_ALLOWED', 'hero_card_id', `Card ${plan.hero_card_id} is not approved for this detailed segment`);
  const hold = segmentKeys.some(key => plan.segment?.[key] !== segment[key]) ? { code: 'SEGMENT_MISMATCH', message: 'The plan segment differs from the recorded classification' } : null;
  if (typeof plan.reader !== 'string' || !plan.reader.trim() || plan.reader.length > 40) add('PLAN_SCHEMA', 'reader', 'A reader role of at most 40 characters is required');
  if (!Array.isArray(plan.slots) || plan.slots.length > 20) add('PLAN_SCHEMA', 'slots', 'Slots must be a list of at most 20 values');
  const factsById = new Map(facts.map(fact => [fact.id, fact]));
  for (const [index, slot] of (Array.isArray(plan.slots) ? plan.slots : []).entries()) {
    if (card && !Object.hasOwn(card.slots ?? {}, slot?.slot)) add('PLAN_SLOT', `slots[${index}].slot`, `Card ${card.id} does not declare ${slot?.slot}`);
    if (!Array.isArray(slot?.evidence_ids) || !slot.evidence_ids.length || !slot.evidence_ids.every(id => factsById.has(id))) add('PLAN_EVIDENCE', `slots[${index}].evidence_ids`, 'Every personalized value needs a recorded fact ID');
    else if (!slot.evidence_ids.some(id => {
      const fact = factsById.get(id);
      return fact.value === slot.value || String(fact.text ?? '').includes(String(slot.value)) || String(fact.quote ?? '').includes(String(slot.value));
    })) add('PLAN_EVIDENCE', `slots[${index}].value`, 'The cited fact does not carry this value');
  }
  if (typeof plan.email_hook?.text !== 'string' || !plan.email_hook.text.trim() || plan.email_hook.text.length > 160 || !Array.isArray(plan.email_hook?.evidence_ids) || !plan.email_hook.evidence_ids.length || !plan.email_hook.evidence_ids.every(id => factsById.has(id))) add('PLAN_EVIDENCE', 'email_hook', 'The email hook needs text and recorded fact IDs');
  if (!Array.isArray(plan.open_questions) || plan.open_questions.length > 8) add('PLAN_SCHEMA', 'open_questions', 'Open questions must be a list of at most eight');
  return { errors, hold };
}

export function fixtureSixPagePlan({ segment, cards, facts = [], approvedCardIds }) {
  const card = approvedSixPageCards({ segment, cards, approvedCardIds })[0];
  if (!card) fail('NO_ALLOWED_CARDS', 'No approved six-page pack card matches this company');
  const fact = facts[0];
  if (!fact) fail('PLAN_FACTS_REQUIRED', 'A six-page plan needs a customer fact');
  const observed = card.slots?.observed_note ? facts.filter(item => item.kind === 'observation').at(-1) : null;
  return {
    segment: Object.fromEntries(segmentKeys.map(key => [key, segment[key]])),
    reader: READER[segment.entity_role] ?? '사업장 담당자',
    hero_card_id: card.id,
    slots: observed ? [{ slot: 'observed_note', value: observed.text.slice(0, 60), evidence_ids: [observed.id] }] : [],
    email_hook: { text: `${String(fact.text).slice(0, 130)} 소식을 보고 연락드립니다.`.slice(0, 160), evidence_ids: [fact.id] },
    open_questions: [],
  };
}
