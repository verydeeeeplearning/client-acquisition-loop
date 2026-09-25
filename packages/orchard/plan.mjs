// booklet_plan contract (system design v0.7, section 6.3). The final Orchard call only
// chooses cards and personalization; the app checks every value against the facts
// before a booklet is written.
import { requireValue } from '../core/util.mjs';
import { usableMaster, slotKeysIn } from '../master/index.mjs';
import { validate, types } from '../master/schema.mjs';
import { allowedCards, slotSupported } from '../booklet/compose.mjs';
import { ADJUSTABLE_TARGETS } from '../booklet/ir.mjs';
import { allowedNumbers, textIssues } from '../booklet/checks.mjs';

const { text, array, object, oneOf } = types;
const ROLES = ['independent_business', 'franchise_headquarters', 'franchisee'];
const SEGMENT_KEYS = ['industry_id', 'subsegment_id', 'entity_role', 'size_band'];
// Facts that decide the segment are poor opening lines; menu and service facts come first.
const HOOK_KINDS = ['recent_menu', 'signature_menu', 'membership_program', 'delivery_apps', 'menu_category', 'region', 'business_hours', 'sv_count', 'store_count'];
const FIXTURE_READERS = { franchise_headquarters: '가맹본부 운영 담당자', independent_business: '사장님', franchisee: '점주님' };

const evidence = array(text(40), { min: 1, max: 6 });
const slotShape = object({ slot: text(20), value: text(80), evidence_ids: evidence });
const adjustmentShape = object({ target: text(40), text: text(160), evidence_ids: evidence });
export const bookletPlanShape = object({
  segment: object({ industry_id: text(40), subsegment_id: text(40), entity_role: oneOf(...ROLES), size_band: text(4) }),
  reader: text(40),
  hero_card_id: text(3),
  supporting_card_ids: array(text(3), { min: 2, max: 2 }),
  slots: array(slotShape, { max: 12 }),
  scene_adjustments: array(adjustmentShape, { max: 4 }),
  email_hook: object({ text: text(160), evidence_ids: evidence }),
  open_questions: array(text(180), { max: 8 }),
});

export const normalizeSegment = segment => ({ industry_id: segment.industry_id, subsegment_id: segment.subsegment_id ?? 'unknown', entity_role: segment.entity_role, size_band: segment.size_band });
const factSlotDefs = master => master.segments.slots.items.filter(slot => slot.fact_kind);
const basisDate = fact => fact.as_of_date ?? String(fact.collected_at ?? '').slice(0, 10);

// OpenAI Responses JSON schema (strict): every property required, no extra keys, and
// enums limited to the cards and slots the segment may use.
const str = (max, extra = {}) => ({ type: 'string', minLength: 1, maxLength: max, ...extra });
const list = (items, min, max) => ({ type: 'array', items, minItems: min, maxItems: max });
const record = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export function bookletPlanJsonSchema({ master, mode = 'fixture', segment }) {
  const target = normalizeSegment(segment);
  const cardIds = allowedCards(master, target, { mode }).map(card => card.id);
  requireValue(cardIds.length, `No usable cards for ${target.entity_role} ${target.size_band}`, 'NO_ALLOWED_CARDS');
  const industry = master.segments.industries.items.find(item => item.id === target.industry_id);
  const ids = list(str(40), 1, 6);
  return record({
    segment: record({
      industry_id: str(40, { enum: master.segments.industries.items.map(item => item.id) }),
      subsegment_id: str(40, { enum: [...industry.subsegments.map(item => item.id), 'unknown'] }),
      entity_role: str(40, { enum: ROLES }),
      size_band: str(4, { enum: master.segments.size_bands.items.map(item => item.id) }),
    }),
    reader: str(40),
    hero_card_id: str(3, { enum: cardIds }),
    supporting_card_ids: list(str(3, { enum: cardIds }), 2, 2),
    slots: list(record({ slot: str(20, { enum: factSlotDefs(master).map(slot => slot.key) }), value: str(80), evidence_ids: ids }), 0, 12),
    scene_adjustments: list(record({ target: str(40, { enum: [...ADJUSTABLE_TARGETS] }), text: str(160), evidence_ids: ids }), 0, 4),
    email_hook: record({ text: str(160), evidence_ids: ids }),
    open_questions: list(str(180), 0, 8),
  });
}

function contextOf({ master, mode = 'fixture', segment, facts = [], evidenceIds }) {
  return { master, mode, segment: normalizeSegment(segment), facts, factsById: new Map(facts.map(fact => [fact.id, fact])), known: evidenceIds ?? new Set(facts.map(fact => fact.id)), slotDefs: new Map(master.segments.slots.items.map(slot => [slot.key, slot])) };
}
const numbersFor = (ctx, cardIds, cited) => allowedNumbers({ master: ctx.master, mode: ctx.mode, cardIds, facts: ctx.facts.filter(fact => cited.includes(fact.id)) });

function slotProblems(slot, ctx) {
  const problems = validate(slotShape, slot, 'slot').map(error => ({ code: 'PLAN_SCHEMA', message: `${error.path} ${error.message}` }));
  if (problems.length) return problems;
  for (const id of slot.evidence_ids) if (!ctx.known.has(id)) problems.push({ code: 'UNKNOWN_EVIDENCE', message: `evidence ${id} is not in the analysis` });
  const def = ctx.slotDefs.get(slot.slot);
  if (!def?.fact_kind) problems.push({ code: 'SLOT_EVIDENCE', message: `${slot.slot} is not a slot filled from facts` });
  else if (!slot.evidence_ids.every(id => ctx.factsById.has(id))) problems.push({ code: 'SLOT_EVIDENCE', message: `${slot.slot} must cite customer facts` });
  else if (!slotSupported(slot, ctx.factsById, def)) problems.push({ code: 'SLOT_EVIDENCE', message: `the cited facts do not carry ${slot.slot} = ${slot.value}` });
  return problems;
}
function adjustmentProblems(item, ctx, cardIds) {
  const problems = validate(adjustmentShape, item, 'adjustment').map(error => ({ code: 'PLAN_SCHEMA', message: `${error.path} ${error.message}` }));
  if (problems.length) return problems;
  if (!ADJUSTABLE_TARGETS.includes(item.target)) problems.push({ code: 'ADJUSTMENT_TARGET', message: `${item.target} is a locked field` });
  for (const id of item.evidence_ids) if (!ctx.known.has(id)) problems.push({ code: 'UNKNOWN_EVIDENCE', message: `evidence ${id} is not in the analysis` });
  if (!item.evidence_ids.every(id => ctx.factsById.has(id))) problems.push({ code: 'ADJUSTMENT_EVIDENCE', message: 'scene adjustments must cite customer facts' });
  if (/[{}]/.test(item.text)) problems.push({ code: 'ADJUSTMENT_TEXT', message: 'scene adjustments are plain sentences' });
  if (cardIds) problems.push(...textIssues([{ path: item.target, text: item.text }], { master: ctx.master, mode: ctx.mode, numbers: numbersFor(ctx, cardIds, item.evidence_ids) }));
  return problems;
}
const cardIdsOf = plan => [plan.hero_card_id, ...(Array.isArray(plan.supporting_card_ids) ? plan.supporting_card_ids : [])];

// Returns {errors, hold}. `hold` (segment mismatch) sends the company to user review;
// errors mean the plan cannot be used.
export function checkBookletPlan(plan, options) {
  const ctx = contextOf(options);
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path, message });
  for (const error of validate(bookletPlanShape, plan, 'plan')) add('PLAN_SCHEMA', error.path, error.message);
  if (errors.length) return { errors, hold: null };

  const allowed = allowedCards(ctx.master, ctx.segment, { mode: ctx.mode });
  const ids = cardIdsOf(plan);
  for (const id of ids) if (!allowed.some(card => card.id === id)) add('CARD_NOT_ALLOWED', 'plan.cards', `card ${id} is not allowed for ${ctx.segment.entity_role} ${ctx.segment.size_band}`);
  const cards = ids.map(id => allowed.find(card => card.id === id));
  const cardsValid = cards.every(Boolean);
  if (cardsValid && (new Set(ids).size !== 3 || new Set(cards.map(card => card.area)).size !== 3)) add('SUPPORTING_AREA', 'plan.supporting_card_ids', 'supporting cards must come from the two other areas');

  const seen = new Set();
  plan.slots.forEach((slot, index) => {
    if (seen.has(slot.slot)) add('SLOT_EVIDENCE', `plan.slots[${index}]`, `${slot.slot} appears twice`);
    seen.add(slot.slot);
    for (const problem of slotProblems(slot, ctx)) add(problem.code, `plan.slots[${index}]`, problem.message);
  });
  const targets = new Set();
  plan.scene_adjustments.forEach((item, index) => {
    if (targets.has(item.target)) add('ADJUSTMENT_TARGET', `plan.scene_adjustments[${index}]`, `${item.target} is adjusted twice`);
    targets.add(item.target);
    for (const problem of adjustmentProblems(item, ctx, cardsValid ? ids : null)) add(problem.code, `plan.scene_adjustments[${index}]`, problem.message);
  });
  for (const id of plan.email_hook.evidence_ids) if (!ctx.known.has(id)) add('UNKNOWN_EVIDENCE', 'plan.email_hook', `evidence ${id} is not in the analysis`);
  if (!plan.email_hook.evidence_ids.some(id => ctx.factsById.has(id))) add('EMAIL_HOOK_EVIDENCE', 'plan.email_hook', 'the first sentence needs a customer fact');
  if (cardsValid) errors.push(...textIssues([{ path: 'plan.email_hook.text', text: plan.email_hook.text }], { master: ctx.master, mode: ctx.mode, numbers: numbersFor(ctx, ids, plan.email_hook.evidence_ids) }));

  const judged = normalizeSegment(plan.segment);
  const differs = SEGMENT_KEYS.filter(key => judged[key] !== ctx.segment[key]);
  const describe = segment => SEGMENT_KEYS.map(key => segment[key]).join('/');
  const hold = differs.length ? { code: 'SEGMENT_MISMATCH', message: `Orchard judged ${describe(judged)} but classification found ${describe(ctx.segment)}` } : null;
  return { errors, hold };
}

// Drops personalization and scene adjustments that fail on their own, so one unsupported
// value leaves that field to the card's fallback text (system design 6.4) instead of
// discarding the analysis. Everything else is left for checkBookletPlan.
export function sanitizeBookletPlan(plan, options) {
  const ctx = contextOf(options);
  if (!plan || typeof plan !== 'object') return { plan, dropped: [] };
  const copy = structuredClone(plan);
  const dropped = [];
  const ids = cardIdsOf(plan);
  const allowed = allowedCards(ctx.master, ctx.segment, { mode: ctx.mode });
  const cardIds = ids.every(id => allowed.some(card => card.id === id)) ? ids : null;
  if (Array.isArray(plan.slots)) {
    const seen = new Set();
    copy.slots = plan.slots.filter(slot => {
      const reasons = [...slotProblems(slot, ctx), ...(seen.has(slot?.slot) ? [{ code: 'SLOT_EVIDENCE', message: 'duplicate slot' }] : [])];
      seen.add(slot?.slot);
      if (reasons.length) dropped.push({ field: 'slots', item: slot, reasons });
      return !reasons.length;
    });
  }
  if (Array.isArray(plan.scene_adjustments)) {
    const seen = new Set();
    copy.scene_adjustments = plan.scene_adjustments.filter(item => {
      const reasons = [...adjustmentProblems(item, ctx, cardIds), ...(seen.has(item?.target) ? [{ code: 'ADJUSTMENT_TARGET', message: 'duplicate target' }] : [])];
      seen.add(item?.target);
      if (reasons.length) dropped.push({ field: 'scene_adjustments', item, reasons });
      return !reasons.length;
    });
  }
  return { plan: copy, dropped };
}

// Personalization values the facts support: the latest fact of each slot's kind.
export function factSlots(master, facts) {
  const slots = [];
  for (const def of factSlotDefs(master)) {
    const candidates = facts.filter(fact => fact.kind === def.fact_kind && fact.value !== undefined && fact.value !== null && String(fact.value).trim());
    const latest = candidates.sort((a, b) => basisDate(b).localeCompare(basisDate(a)))[0];
    if (latest) slots.push({ slot: def.key, value: String(latest.value), evidence_ids: [latest.id] });
  }
  return slots;
}

// Deterministic plan for fixture mode: the allowed card whose slots the facts fill best,
// the first allowed card of each other area, and a hook from the most specific fact.
export function fixtureBookletPlan({ master, mode = 'fixture', segment, facts = [] }) {
  const target = normalizeSegment(segment);
  const allowed = allowedCards(master, target, { mode });
  requireValue(allowed.length, `No usable cards for ${target.entity_role} ${target.size_band}`, 'NO_ALLOWED_CARDS');
  const usable = usableMaster(master, { mode });
  const copyOf = card => [card, usable.booklets.find(item => item.card === card.id)];
  const available = factSlots(master, facts);
  const filled = new Set(available.map(slot => slot.slot));
  const coverage = card => [...slotKeysIn(copyOf(card))].filter(key => filled.has(key)).length;
  const hero = [...allowed].sort((a, b) => coverage(b) - coverage(a))[0];
  const areas = master.card_files[target.industry_id].areas.map(area => area.id);
  const supporting = areas.filter(area => area !== hero.area).map(area => allowed.find(card => card.area === area)).filter(Boolean);
  requireValue(supporting.length === 2, `No supporting cards in the other areas for ${target.entity_role} ${target.size_band}`, 'NO_ALLOWED_CARDS');
  const used = slotKeysIn([hero, ...supporting].flatMap(copyOf));
  const slots = available.filter(slot => used.has(slot.slot));
  const cited = new Set(slots.flatMap(slot => slot.evidence_ids));
  const rank = fact => { const index = HOOK_KINDS.indexOf(fact.kind); return (index < 0 ? HOOK_KINDS.length : index) - (cited.has(fact.id) ? 0.5 : 0); };
  const hookFact = [...facts].sort((a, b) => rank(a) - rank(b))[0];
  requireValue(hookFact, 'A booklet plan needs at least one customer fact', 'PLAN_FACTS_REQUIRED');
  const title = hero.title.replace(/[.。]?$/, '.');
  return {
    segment: target,
    reader: FIXTURE_READERS[target.entity_role],
    hero_card_id: hero.id,
    supporting_card_ids: supporting.map(card => card.id),
    slots,
    scene_adjustments: [],
    email_hook: { text: [...`${hookFact.text} 소식을 보고 연락드립니다. ${title}`].slice(0, 160).join(''), evidence_ids: [hookFact.id] },
    open_questions: [],
  };
}
