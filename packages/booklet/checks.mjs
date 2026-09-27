// Deterministic checks run before a booklet IR is saved (system design v0.7, section 9).
// Every rule reports {code, path, message}; the caller decides whether to reject or
// return repair instructions.
import { usableMaster, slotKeysIn, EXAMPLE_VARIABLES, STORE_LABEL, ANONYMOUS_STORE } from '../master/index.mjs';
import { validate } from '../master/schema.mjs';
import { composeBookletIr, allowedCards } from './compose.mjs';
import { bookletIrSchema, insideExample, ARCHETYPES } from './ir.mjs';
import { numberTokens, PRICE_PATTERN as PRICE, GUARANTEE_PATTERN as GUARANTEE } from './text.mjs';

const PLACEHOLDER = /\[[^\]]*(?:회사명|담당자|연락처|데모 링크)[^\]]*\]/;
// Positions inside example areas that name an entity (a store, customer or menu).
const ENTITY_LABEL = path => (path.at(-1) === 'label' && path.includes('rows')) || (path.at(-1) === 'name' && path.includes('series')) || (path.includes('rows') && path.at(-1) === 0 && path.at(-2) !== 'hits');

// Customer-visible strings with their paths. Identifiers, evidence records and the demo
// URL (checked separately) are skipped.
const TOP_LEVEL_SKIP = new Set(['schema', 'master', 'facts', 'slots', 'cards', 'features_used', 'planned_feature_ids', 'company', 'scene_adjustments']);
const KEY_SKIP = new Set(['card_id', 'topic', 'kind', 'tone', 'emphasis_tone', 'archetype', 'demo_link', 'n']);
function visibleStrings(ir) {
  const out = [];
  const walk = (value, path) => {
    if (typeof value === 'string') out.push({ path, text: value });
    else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
    else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
      if ((path.length === 0 && TOP_LEVEL_SKIP.has(key)) || KEY_SKIP.has(key)) continue;
      walk(item, [...path, key]);
    }
  };
  walk(ir, []);
  // The company name is shown on the cover badge and footers.
  out.push({ path: ['company', 'name'], text: ir.company.name });
  if (ir.company.fictional_label) out.push({ path: ['company', 'fictional_label'], text: ir.company.fictional_label });
  return out;
}
const pathText = path => path.map(part => (typeof part === 'number' ? `[${part}]` : `.${part}`)).join('').replace(/^\./, '');

// Numbers the master content, the pilot offer and evidence can justify.
export function allowedNumbers({ master, mode = 'fixture', cardIds, slotValues = [], facts = [] }) {
  const usable = usableMaster(master, { mode });
  const sources = [];
  const collect = value => { if (typeof value === 'string' || typeof value === 'number') sources.push(String(value)); else if (Array.isArray(value)) value.forEach(collect); else if (value && typeof value === 'object') Object.values(value).forEach(collect); };
  collect(usable.booklets.filter(item => cardIds.includes(item.card)));
  collect(usable.cards.filter(card => cardIds.includes(card.id)).map(card => card.title));
  collect(master.template);
  collect(master.pilot);
  collect(master.charter.checks.approved_values);
  collect(slotValues);
  collect(facts.map(fact => [fact.text, fact.quote, fact.value]));
  const weeks = master.pilot.duration.prepare_weeks + master.pilot.duration.run_weeks;
  collect([weeks, ...Array.from({ length: weeks }, (_, index) => index + 1)]);
  return new Set(sources.flatMap(numberTokens));
}

// Expression rules (charter section 9) for customer-visible text. The booklet, email
// drafts and Orchard plan sentences share them. entries: [{path, text, example}];
// example areas show fictional data, so prices and numbers are not checked there.
export function textIssues(entries, { master, mode = 'fixture', numbers }) {
  const { charter } = usableMaster(master, { mode });
  const withheld = charter.boundary_cases.items.filter(item => item.sales_use === 'withheld').flatMap(item => item.withheld_phrases);
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path: Array.isArray(path) ? pathText(path) : path, message });
  for (const { path, text: value, example = false } of entries) {
    for (const phrase of charter.checks.forbidden_phrases) if (value.includes(phrase)) add('FORBIDDEN_PHRASE', path, `contains ${phrase}`);
    for (const phrase of withheld) if (value.includes(phrase)) add('WITHHELD_PHRASE', path, `contains ${phrase}`);
    for (const name of charter.checks.competitor_names) if (value.includes(name)) add('COMPETITOR_NAME', path, `contains ${name}`);
    for (const phrase of charter.checks.catalogue_only_phrases) if (value.includes(phrase)) add('CATALOGUE_ONLY_PHRASE', path, `status phrase ${phrase} belongs only in the catalogue`);
    if (mode !== 'fixture' && PLACEHOLDER.test(value)) add('PLACEHOLDER', path, 'sender placeholders must be replaced outside fixture mode');
    if (GUARANTEE.test(value)) add('GUARANTEE_CLAIM', path, 'guarantees are not allowed');
    if (EXAMPLE_VARIABLES.some(key => value.includes(`{${key}}`)) || /\{[^{}]+\}/.test(value)) add('UNRESOLVED_SLOT', path, 'contains an unresolved slot');
    if (example) continue;
    if (PRICE.test(value) && !charter.checks.approved_values.some(item => value.includes(item.text))) add('PRICE_CLAIM', path, 'prices are allowed only as approved values');
    for (const token of numberTokens(value)) if (!numbers.has(token)) add('UNGROUNDED_NUMBER', path, `number ${token} has no fact, master content or example label`);
  }
  return errors;
}

// Compare an IR with the canonical composition. Returns the first differing paths.
function differences(actual, expected, path = [], out = []) {
  if (out.length >= 20) return out;
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) { out.push(path); return out; }
    actual.forEach((item, index) => differences(item, expected[index], [...path, index], out));
    return out;
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') { out.push(path); return out; }
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) differences(actual[key], expected[key], [...path, key], out);
    return out;
  }
  if (actual !== expected) out.push(path);
  return out;
}

// context: {master, mode, company, plan, facts, sender, demoLink}. With `plan` the IR is
// recomposed and locked fields are compared; without it only content rules run.
export function checkBookletIr(ir, context) {
  const { master, mode = 'fixture' } = context;
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path: Array.isArray(path) ? pathText(path) : path, message });
  for (const error of validate(bookletIrSchema, ir, 'ir')) add('IR_SCHEMA', error.path, error.message);
  if (errors.length) return { passed: false, errors };

  const usable = usableMaster(master, { mode });
  const { charter } = usable;
  ir.pages.forEach((page, index) => { if (page.number !== index + 1 || page.archetype !== ARCHETYPES[index]) add('IR_SCHEMA', ['pages', index], `page ${index + 1} must be ${ARCHETYPES[index]}`); });
  for (const page of ir.pages) if (!page.headline.some(line => line.includes(page.emphasis))) add('EMPHASIS_NOT_IN_HEADLINE', ['pages', page.number - 1, 'emphasis'], 'emphasis must appear in the headline');

  // Cards and features: allowed for the segment, supporting cards from other areas.
  const segment = { industry_id: ir.company.industry_id, entity_role: ir.company.entity_role, size_band: ir.company.size_band };
  const allowed = allowedCards(master, segment, { mode });
  const cardIds = [ir.cards.hero, ...ir.cards.supporting];
  for (const id of cardIds) if (!allowed.some(card => card.id === id)) add('CARD_NOT_ALLOWED', 'cards', `card ${id} is not allowed for ${segment.entity_role} ${segment.size_band}`);
  const cards = cardIds.map(id => allowed.find(card => card.id === id)).filter(Boolean);
  if (cards.length === 3 && new Set(cards.map(card => card.area)).size !== 3) add('SUPPORTING_AREA', 'cards', 'supporting cards must come from the other two areas');
  const expectedFeatures = [...new Set(cards.flatMap(card => card.features))];
  if (cards.length === 3 && JSON.stringify(expectedFeatures) !== JSON.stringify(ir.features_used)) add('FEATURES_MISMATCH', 'features_used', 'features_used must list the features of the three cards');
  for (const id of ir.features_used) {
    const feature = usable.features.find(item => item.id === id);
    if (!feature) add('FEATURE_NOT_USABLE', 'features_used', `feature ${id} is unknown, out of concept or not approved`);
  }
  const planned = ir.features_used.filter(id => usable.features.find(item => item.id === id)?.status === 'planned');
  if (JSON.stringify(planned) !== JSON.stringify(ir.planned_feature_ids)) add('FEATURES_MISMATCH', 'planned_feature_ids', 'planned_feature_ids must list the planned features in use');

  // Expression rules (charter section 9) over every customer-visible string.
  const numbers = allowedNumbers({ master, mode, cardIds, slotValues: ir.slots.filter(slot => slot.source !== 'fact' || slot.evidence_ids.length).map(slot => slot.value), facts: ir.facts });
  const entries = visibleStrings(ir).map(entry => ({ ...entry, example: insideExample(entry.path) }));
  errors.push(...textIssues(entries, { master, mode, numbers }));
  const factStoreNames = ir.facts.filter(fact => fact.kind === 'store_name').map(fact => String(fact.value ?? '')).filter(Boolean);
  for (const { path, text: value } of entries.filter(entry => entry.example)) {
    if (ENTITY_LABEL(path) && STORE_LABEL.test(value.trim()) && !ANONYMOUS_STORE.test(value.trim())) add('EXAMPLE_STORE_NAME', path, 'example screens use anonymous store labels such as 07번 매장');
    for (const name of factStoreNames) if (value.includes(name)) add('EXAMPLE_STORE_NAME', path, `example areas cannot show the confirmed store name ${name}`);
  }
  const demoLink = ir.pages[5].demo_link;
  const placeholderLink = demoLink === master.template.placeholders.demo_link;
  if (placeholderLink ? mode !== 'fixture' : !/^https?:\/\/[^\s]+$/.test(demoLink)) add('DEMO_LINK', 'pages[5].demo_link', 'the demo link must be the customer pack URL outside fixture mode');
  if (ir.company.is_fictional !== Boolean(ir.company.fictional_label) || (ir.company.fictional_label && ir.company.fictional_label !== charter.checks.labels.fictional_company)) add('FICTIONAL_LABEL', 'company', `fictional companies carry exactly the label ${charter.checks.labels.fictional_company}`);
  if (!ir.pages[1].example_note.startsWith(charter.checks.labels.example_scene_prefix)) add('EXAMPLE_NOTE', 'pages[1].example_note', `the scene must be introduced with ${charter.checks.labels.example_scene_prefix}`);
  const topics = ir.pages[5].faq.map(item => item.topic);
  if (['install', 'coexist', 'alternative', 'data'].some(topic => !topics.includes(topic))) add('FAQ_TOPICS', 'pages[5].faq', 'faq must answer install, coexist, alternative and data questions');

  // Slots must cite facts that carry the value.
  const factsById = new Map(ir.facts.map(fact => [fact.id, fact]));
  for (const slot of ir.slots) {
    if (slot.source === 'fact' && (!slot.evidence_ids.length || slot.evidence_ids.some(id => !factsById.has(id)))) add('SLOT_EVIDENCE', 'slots', `slot ${slot.key} needs cited facts`);
    if (slot.source !== 'fact' && slot.evidence_ids.length) add('SLOT_EVIDENCE', 'slots', `slot ${slot.key} cites evidence but is not a fact slot`);
  }
  for (const item of ir.scene_adjustments) if (item.evidence_ids.some(id => !factsById.has(id))) add('ADJUSTMENT_EVIDENCE', 'scene_adjustments', `adjustment ${item.target} cites unknown evidence`);

  // Locked fields: recompose from the stored plan with only the allowed overrides.
  if (context.plan && !errors.length) {
    const overrides = { headlines: { cover: ir.pages[0].headline, pain: ir.pages[1].headline, workflow: ir.pages[2].headline }, scene_adjustments: ir.scene_adjustments };
    let canonical;
    try { canonical = composeBookletIr({ ...context, overrides }); }
    catch (error) { add(error.code ?? 'COMPOSE_FAILED', 'ir', error.message); }
    if (canonical) for (const path of differences(ir, canonical)) add('IR_FIELD_LOCKED', path, 'this field comes from master content and cannot be edited');
  }
  return { passed: errors.length === 0, errors };
}

// Review criteria the app can check (system design v0.7, 10). Page 2 must show at least
// one customer fact, through a fact slot of the hero scene or a grounded scene
// adjustment, and page 6 must answer every FAQ topic of the template.
export function reviewCriteria(ir, { master, mode = 'fixture' }) {
  const usable = usableMaster(master, { mode });
  const problems = [];
  const hero = usable.booklets.find(item => item.card === ir.cards.hero);
  const sceneKeys = hero ? slotKeysIn(hero.pain) : new Set();
  const defs = new Map(usable.segments.slots.items.map(slot => [slot.key, slot]));
  const scene = [];
  const collect = value => { if (typeof value === 'string') scene.push(value); else if (Array.isArray(value)) value.forEach(collect); else if (value && typeof value === 'object') Object.values(value).forEach(collect); };
  collect(ir.pages[1]);
  const shown = slot => { const format = defs.get(slot.key)?.format; return scene.some(value => value.includes(format ? format.replace('{value}', slot.value) : slot.value)); };
  const factSlot = ir.slots.some(slot => slot.source === 'fact' && sceneKeys.has(slot.key) && shown(slot));
  const adjusted = ir.scene_adjustments.some(item => item.target.startsWith('pain.') && item.evidence_ids.length > 0);
  if (!factSlot && !adjusted) problems.push({ code: 'PAGE2_FACT', path: 'pages[1]', message: 'page 2 needs a customer fact: a fact slot in the scene or a grounded scene adjustment' });
  const topics = new Set(ir.pages[5].faq.map(item => item.topic));
  const missing = usable.template.faq_topics.map(topic => topic.id).filter(topic => !topics.has(topic));
  if (missing.length) problems.push({ code: 'FAQ_TOPICS', path: 'pages[5].faq', message: `page 6 must answer ${missing.join(', ')}` });
  return { passed: problems.length === 0, problems };
}
