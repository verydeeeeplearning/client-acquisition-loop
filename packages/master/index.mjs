// Master content: the user-approved concept charter, feature ledger, segment model,
// solution cards and pilot offer. YAML under master/ is the source of truth; the
// review Markdown in docs/master/ is generated from it (markdown.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { hash } from '../core/util.mjs';
import { validate, charterSchema, ledgerSchema, segmentsSchema, pilotSchema, cardsSchema, templateSchema, bookletsSchema, demosSchema, screenAssetsSchema } from './schema.mjs';

export const MASTER_DIRECTORY = fileURLToPath(new URL('../../master/', import.meta.url));
export const MASTER_FILES = Object.freeze({ charter: 'concept-charter.yaml', ledger: 'feature-ledger.yaml', segments: 'segments.yaml', pilot: 'pilot-offer.yaml', template: 'booklet-template.yaml', screen_assets: 'screen-assets.yaml' });
export const CARD_DIRECTORY = 'solution-cards';
export const BOOKLET_DIRECTORY = 'booklets';
export const DEMO_DIRECTORY = 'demos';
const SCHEMAS = { charter: charterSchema, ledger: ledgerSchema, segments: segmentsSchema, pilot: pilotSchema, template: templateSchema, screen_assets: screenAssetsSchema };
// Example screens and demos name stores anonymously ("07번 매장"), never a real store.
export const STORE_LABEL = /(?:매장|지점|점)$/;
export const ANONYMOUS_STORE = /^(?:\d{1,3}번 매장|[A-Z]매장)$/;
const SLOT = /\{([^{}]+)\}/g;
// Slots the composer fills from campaign settings, the pilot offer and the chosen cards.
export const SYSTEM_SLOTS = Object.freeze(['제품명', '발신 회사', '발신 연락처', '독자 구분', '대표 업무', '보조 업무 1', '보조 업무 2', '전체 기간', '준비 기간', '운영 기간', '파일럿 매장 수']);
// Slots only the catalogue fills (page number and area label).
export const CATALOGUE_SLOTS = Object.freeze(['쪽 번호', '영역']);
// Values computed from the customer's store count; allowed only inside example areas.
export const EXAMPLE_VARIABLES = Object.freeze(['예시 매장 수', '예시 적용', '예시 확인 필요']);
// Booklet paths rendered with the '예시 화면 · 가상 데이터' label.
export const EXAMPLE_AREAS = Object.freeze(['cover.visual', 'workflow.screen', 'supporting.mini']);
const FAQ_TOPICS = ['install', 'coexist', 'alternative', 'data'];

function masterError(errors) {
  const shown = errors.slice(0, 8).map(error => `${error.code} ${error.path}: ${error.message}`).join('; ');
  return Object.assign(new Error(`Invalid master content (${errors.length}): ${shown}`), { code: 'INVALID_MASTER', errors });
}

function parseYaml(name, text) {
  const doc = YAML.parseDocument(text, { uniqueKeys: true, schema: 'core' });
  if (doc.errors.length) throw masterError(doc.errors.map(error => ({ code: 'YAML', path: name, message: error.message })));
  try { return doc.toJS({ maxAliasCount: 0 }); }
  catch (error) { throw masterError([{ code: 'YAML', path: name, message: error.message }]); }
}

export async function readMasterFiles(directory = MASTER_DIRECTORY) {
  const files = { cards: {} }, sources = {};
  for (const [key, name] of Object.entries(MASTER_FILES)) {
    const text = await fs.readFile(path.join(directory, name), 'utf8');
    sources[name] = text;
    files[key] = parseYaml(name, text);
  }
  files.booklets = {};
  files.demos = {};
  for (const [folder, target] of [[CARD_DIRECTORY, files.cards], [BOOKLET_DIRECTORY, files.booklets], [DEMO_DIRECTORY, files.demos]]) {
    const names = (await fs.readdir(path.join(directory, folder))).filter(name => name.endsWith('.yaml')).sort();
    for (const name of names) {
      const relative = `${folder}/${name}`;
      const text = await fs.readFile(path.join(directory, relative), 'utf8');
      sources[relative] = text;
      target[name.replace(/\.yaml$/, '')] = parseYaml(relative, text);
    }
  }
  return { files, sources };
}

// Every string value in a card (recursively), for slot and phrase checks.
function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach(item => strings(item, out));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (key !== 'approval') strings(item, out); });
  return out;
}
export function slotKeysIn(value) {
  const keys = new Set();
  for (const text of strings(value)) for (const match of text.matchAll(SLOT)) keys.add(match[1]);
  return keys;
}
const statusOf = (ledger, id) => ledger.features.find(feature => feature.id === id)?.status;
const personalizationLabel = label => label.replace(/\(.*\)$/, '');

export function inspectMaster(files) {
  const errors = [];
  for (const key of Object.keys(SCHEMAS)) validate(SCHEMAS[key], files[key], MASTER_FILES[key], errors);
  if (!files.cards || typeof files.cards !== 'object' || !Object.keys(files.cards).length) errors.push({ code: 'SCHEMA', path: CARD_DIRECTORY, message: 'at least one card file is required' });
  for (const [name, doc] of Object.entries(files.cards ?? {})) validate(cardsSchema, doc, `${CARD_DIRECTORY}/${name}.yaml`, errors);
  for (const [name, doc] of Object.entries(files.booklets ?? {})) validate(bookletsSchema, doc, `${BOOKLET_DIRECTORY}/${name}.yaml`, errors);
  for (const [name, doc] of Object.entries(files.demos ?? {})) validate(demosSchema, doc, `${DEMO_DIRECTORY}/${name}.yaml`, errors);
  if (errors.length) return { errors };

  const { charter, ledger, segments, pilot } = files;
  const add = (code, where, message) => errors.push({ code, path: where, message });
  const unique = (items, key, where) => {
    const seen = new Set();
    for (const item of items) { if (seen.has(item[key])) add('DUPLICATE_ID', where, `duplicate ${key}: ${item[key]}`); seen.add(item[key]); }
  };
  const approvals = [[MASTER_FILES.charter, charter.approval], [MASTER_FILES.segments, segments.approval], [MASTER_FILES.pilot, pilot.approval]];

  // Source commit and repository are the same evidence for the charter and the ledger.
  if (charter.source.commit !== ledger.source.commit || charter.source.repository !== ledger.source.repository) add('SOURCE_COMMIT_MISMATCH', 'source', 'concept charter and feature ledger cite different StoreManager sources');

  // Segments.
  unique(segments.industries.items, 'id', 'segments.industries');
  for (const industry of segments.industries.items) unique(industry.subsegments, 'id', `segments.industries.${industry.id}`);
  unique(segments.size_bands.items, 'id', 'segments.size_bands');
  unique(segments.fact_kinds.items, 'id', 'segments.fact_kinds');
  unique(segments.slots.items, 'key', 'segments.slots');
  const factKinds = new Set(segments.fact_kinds.items.map(kind => kind.id));
  for (const slot of segments.slots.items) {
    if (Boolean(slot.source) === Boolean(slot.fact_kind)) add('SLOT_SOURCE', `segments.slots.${slot.key}`, 'a slot needs exactly one of source or fact_kind');
    if (slot.fact_kind && !factKinds.has(slot.fact_kind)) add('UNKNOWN_FACT_KIND', `segments.slots.${slot.key}`, `unknown fact kind ${slot.fact_kind}`);
  }
  const labelOwners = new Map();
  for (const slot of segments.slots.items) for (const label of slot.labels) {
    if (labelOwners.has(label)) add('DUPLICATE_ID', `segments.slots.${slot.key}`, `label ${label} also belongs to ${labelOwners.get(label)}`);
    labelOwners.set(label, slot.key);
  }
  for (const band of segments.size_bands.items) {
    const bounded = band.min !== undefined || band.max !== undefined;
    if (band.id === 'U' ? bounded : !(Number.isInteger(band.min) && Number.isInteger(band.max) && band.min <= band.max)) add('BAND_RANGE', `segments.size_bands.${band.id}`, 'U has no range; other bands need min <= max');
  }
  for (const role of segments.roles.items) {
    const ranges = segments.size_bands.items.filter(band => band.id !== 'U' && band.roles.includes(role.id)).sort((a, b) => a.min - b.min);
    for (let i = 1; i < ranges.length; i++) if (ranges[i].min <= ranges[i - 1].max) add('BAND_RANGE', `segments.size_bands.${ranges[i].id}`, `overlaps ${ranges[i - 1].id} for ${role.id}`);
  }
  const roles = new Set(segments.roles.items.map(role => role.id));
  const bands = new Map(segments.size_bands.items.map(band => [band.id, band]));
  const slotKeys = new Set(segments.slots.items.map(slot => slot.key));
  const industries = new Set(segments.industries.items.map(industry => industry.id));

  // Feature ledger.
  unique(ledger.features, 'id', 'feature-ledger.features');
  unique(ledger.users, 'id', 'feature-ledger.users');
  const users = new Set(ledger.users.map(user => user.id));
  const featureIds = new Set(ledger.features.map(feature => feature.id));
  for (const feature of ledger.features) {
    const where = `feature-ledger.features.${feature.id}`;
    approvals.push([where, feature.approval]);
    for (const user of feature.users) if (!users.has(user)) add('UNKNOWN_USER', where, `unknown user ${user}`);
    if (feature.status === 'provided' && !(feature.evidence && feature.screens && feature.limits)) add('FEATURE_FIELDS', where, 'provided features need evidence, screens and limits');
    if (feature.status === 'planned' && !(feature.extends && feature.requirements)) add('FEATURE_FIELDS', where, 'planned features need extends and requirements');
    for (const id of feature.extends ?? []) if (!featureIds.has(id)) add('UNKNOWN_EXTENDS', where, `extends unknown feature ${id}`);
  }

  // Concept charter.
  unique(charter.boundary_cases.items, 'id', 'concept-charter.boundary_cases');
  for (const item of charter.boundary_cases.items) {
    approvals.push([`concept-charter.boundary_cases.${item.id}`, item.approval]);
    for (const id of item.feature_ids) if (!featureIds.has(id)) add('UNKNOWN_FEATURE', `concept-charter.boundary_cases.${item.id}`, `unknown feature ${id}`);
    if (item.sales_use === 'withheld' && !item.withheld_phrases.length) add('SCHEMA', `concept-charter.boundary_cases.${item.id}`, 'withheld cases need phrases to block');
  }
  const forbidden = charter.checks.forbidden_phrases;
  const withheld = charter.boundary_cases.items.filter(item => item.sales_use === 'withheld').flatMap(item => item.withheld_phrases);

  // Solution cards across all industry files.
  const cardIds = new Set();
  for (const [name, doc] of Object.entries(files.cards)) {
    const file = `${CARD_DIRECTORY}/${name}.yaml`;
    if (name !== doc.industry_id) add('SCHEMA', file, `file name must equal industry_id ${doc.industry_id}`);
    if (!industries.has(doc.industry_id)) add('UNKNOWN_INDUSTRY', file, `unknown industry ${doc.industry_id}`);
    unique(doc.areas, 'id', `${file} areas`);
    const areas = new Set(doc.areas.map(area => area.id));
    const keyOfRole = new Map(doc.perspectives.items.map(item => [item.role, item.key]));
    if (keyOfRole.size !== 3) add('DUPLICATE_ID', `${file} perspectives`, 'each role needs exactly one perspective');
    if (new Set(doc.role_sections.map(section => section.role)).size !== 3) add('DUPLICATE_ID', `${file} role_sections`, 'each role needs exactly one section');
    for (const card of doc.cards) {
      const where = `${file} ${card.id}`;
      if (cardIds.has(card.id)) add('DUPLICATE_ID', where, `duplicate card ${card.id}`);
      cardIds.add(card.id);
      approvals.push([where, card.approval]);
      if (!roles.has(card.role)) add('UNKNOWN_ROLE', where, `unknown role ${card.role}`);
      else if (keyOfRole.get(card.role) !== card.id[0]) add('SCHEMA', where, `card id must start with ${keyOfRole.get(card.role)} for ${card.role}`);
      if (!areas.has(card.area)) add('UNKNOWN_AREA', where, `unknown area ${card.area}`);
      for (const bandId of card.size_bands) {
        const band = bands.get(bandId);
        if (!band) add('UNKNOWN_BAND', where, `unknown size band ${bandId}`);
        else if (!band.roles.includes(card.role)) add('BAND_ROLE_MISMATCH', where, `band ${bandId} is not defined for ${card.role}`);
      }
      const statuses = [];
      for (const id of card.features) {
        const status = statusOf(ledger, id);
        if (!status) add('UNKNOWN_FEATURE', where, `unknown feature ${id}`);
        else if (status === 'out_of_concept') add('OUT_OF_CONCEPT_FEATURE', where, `feature ${id} is out of concept`);
        statuses.push(status);
      }
      const provided = statuses.includes('provided'), planned = statuses.includes('planned');
      const consistent = { '제공 중': provided && !planned, '개발 예정': planned, '제공 중 + 개발 예정': provided && planned }[card.lead_status];
      if (!consistent) add('LEAD_STATUS_MISMATCH', where, `lead status ${card.lead_status} does not match feature statuses`);
      for (const key of slotKeysIn(card)) if (!slotKeys.has(key)) add('UNKNOWN_SLOT', where, `unregistered slot {${key}}`);
      for (const label of card.personalization) if (!labelOwners.has(personalizationLabel(label))) add('UNMAPPED_PERSONALIZATION', where, `personalization ${label} has no slot`);
      const content = strings(card).join('\n');
      for (const phrase of forbidden) if (content.includes(phrase)) add('FORBIDDEN_PHRASE', where, `contains forbidden phrase ${phrase}`);
      for (const phrase of withheld) if (content.includes(phrase)) add('WITHHELD_PHRASE', where, `contains withheld phrase ${phrase}`);
    }
    // A booklet needs a hero card plus two supporting cards from other areas.
    for (const role of roles) {
      const used = doc.cards.filter(card => card.role === role);
      if (used.length && new Set(used.map(card => card.area)).size < 3) add('AREA_COVERAGE', file, `${role} cards need three distinct areas`);
    }
    for (const item of doc.review_log.items) if (!doc.cards.some(card => card.id === item.card)) add('UNKNOWN_FEATURE', `${file} review_log`, `unknown card ${item.card}`);
    for (const candidate of doc.candidates) for (const id of candidate.features) if (!featureIds.has(id)) add('UNKNOWN_FEATURE', `${file} candidates`, `unknown feature ${id}`);
  }
  // Booklet template and per-card booklet copy.
  const template = files.template;
  approvals.push([MASTER_FILES.template, template.approval]);
  const customerSlots = new Map(segments.slots.items.map(slot => [slot.key, slot]));
  const alwaysResolved = key => SYSTEM_SLOTS.includes(key) || customerSlots.get(key)?.source === 'company_name' || Boolean(customerSlots.get(key)?.fallback);
  const checkSlots = (value, where, { example = false, extra = [] } = {}) => {
    for (const key of slotKeysIn(value)) {
      if (EXAMPLE_VARIABLES.includes(key)) { if (!example) add('EXAMPLE_VARIABLE_OUTSIDE_EXAMPLE', where, `{${key}} is only allowed in example areas`); }
      else if (!customerSlots.has(key) && !SYSTEM_SLOTS.includes(key) && !extra.includes(key)) add('UNKNOWN_SLOT', where, `unregistered slot {${key}}`);
    }
    // A fallback is used when a slot has no evidence, so it may only use slots that always resolve.
    const walk = (node, at) => {
      if (Array.isArray(node)) node.forEach((item, index) => walk(item, `${at}[${index}]`));
      else if (node && typeof node === 'object') {
        if ('fallback' in node && 'text' in node) for (const key of slotKeysIn(node.fallback)) if (!alwaysResolved(key) && !(example && EXAMPLE_VARIABLES.includes(key))) add('FALLBACK_SLOT', `${at}.fallback`, `fallback uses optional slot {${key}}`);
        for (const [key, item] of Object.entries(node)) walk(item, `${at}.${key}`);
      }
    };
    walk(value, where);
  };
  checkSlots({ ...template, catalogue: undefined }, MASTER_FILES.template);
  checkSlots(template.catalogue, `${MASTER_FILES.template} catalogue`, { extra: CATALOGUE_SLOTS });
  for (const phrase of [...forbidden, ...withheld]) if (strings(template).join('\n').includes(phrase)) add(forbidden.includes(phrase) ? 'FORBIDDEN_PHRASE' : 'WITHHELD_PHRASE', MASTER_FILES.template, `contains ${phrase}`);
  const catalogueOnly = charter.checks.catalogue_only_phrases;
  const bookletCards = new Set();
  for (const [name, doc] of Object.entries(files.booklets ?? {})) {
    const file = `${BOOKLET_DIRECTORY}/${name}.yaml`;
    if (name !== doc.industry_id) add('SCHEMA', file, `file name must equal industry_id ${doc.industry_id}`);
    const cardDoc = files.cards[doc.industry_id];
    if (!cardDoc) add('UNKNOWN_INDUSTRY', file, `no solution cards for ${doc.industry_id}`);
    for (const item of doc.booklets) {
      const where = `${file} ${item.card}`;
      approvals.push([where, item.approval]);
      if (bookletCards.has(item.card)) add('DUPLICATE_ID', where, `duplicate booklet for ${item.card}`);
      bookletCards.add(item.card);
      if (cardDoc && !cardDoc.cards.some(card => card.id === item.card)) add('UNKNOWN_CARD', where, `unknown card ${item.card}`);
      const { cover, workflow, supporting, ...rest } = item;
      checkSlots({ ...rest, cover: { ...cover, visual: undefined }, workflow: { ...workflow, screen: undefined }, supporting: { ...supporting, mini: undefined } }, where);
      checkSlots({ visual: cover.visual, screen: workflow.screen, mini: supporting.mini }, `${where} example areas`, { example: true });
      const content = strings(item).join('\n');
      for (const phrase of forbidden) if (content.includes(phrase)) add('FORBIDDEN_PHRASE', where, `contains forbidden phrase ${phrase}`);
      for (const phrase of withheld) if (content.includes(phrase)) add('WITHHELD_PHRASE', where, `contains withheld phrase ${phrase}`);
      for (const phrase of catalogueOnly) if (content.includes(phrase)) add('CATALOGUE_ONLY_PHRASE', where, `status phrase ${phrase} belongs only in the catalogue`);
      // The renderer highlights the emphasis inside the headline, for both text variants.
      for (const [page, part] of [['cover', cover], ['pain', item.pain], ['workflow', workflow]]) {
        const headline = part.headline, emphasis = part.emphasis;
        const variants = [['text', h => (Array.isArray(h) ? h : h.text), e => (typeof e === 'string' ? e : e.text)], ['fallback', h => (Array.isArray(h) ? h : h.fallback), e => (typeof e === 'string' ? e : e.fallback)]];
        for (const [variant, pickHeadline, pickEmphasis] of variants) if (!pickHeadline(headline).some(line => line.includes(pickEmphasis(emphasis)))) add('EMPHASIS_NOT_IN_HEADLINE', `${where} ${page}`, `${variant} emphasis is not part of the headline`);
      }
      if (!item.pain.example_note.startsWith(charter.checks.labels.example_scene_prefix)) add('EXAMPLE_NOTE', `${where} pain`, `example note must start with ${charter.checks.labels.example_scene_prefix}`);
      const topics = item.pilot.faq.map(faq => faq.topic);
      if (FAQ_TOPICS.some(topic => topics.filter(t => t === topic).length !== 1)) add('FAQ_TOPICS', `${where} pilot`, 'faq needs install, coexist, alternative and data once each');
      for (const [area, shown] of [['cover.visual', cover.visual], ['supporting.mini', supporting.mini]]) {
        if (shown.kind === 'matrix' && (shown.highlight_row >= shown.rows.length || shown.hits.some(([r, c]) => r >= shown.rows.length || c >= shown.cols.length))) add('VISUAL_BOUNDS', `${where} ${area}`, 'matrix cells must be inside rows and columns');
        if (shown.kind === 'rows' && (shown.rows.some(row => row.length !== shown.columns.length) || (shown.highlight ?? []).some(index => index >= shown.rows.length))) add('VISUAL_BOUNDS', `${where} ${area}`, 'rows must match columns and highlights');
      }
    }
  }
  // Screen asset registry: neutral recaptures of provided features from the ledger repository.
  const registry = files.screen_assets.assets;
  const assetIds = new Set();
  for (const item of registry) {
    const where = `${MASTER_FILES.screen_assets} ${item.id}`;
    approvals.push([where, item.approval]);
    if (assetIds.has(item.id)) add('DUPLICATE_ID', where, `duplicate screen asset ${item.id}`);
    assetIds.add(item.id);
    for (const id of item.feature_ids) {
      const status = statusOf(ledger, id);
      if (!status) add('UNKNOWN_FEATURE', where, `unknown feature ${id}`);
      else if (status !== 'provided') add('SCREEN_ASSET_FEATURE', where, `${id} is ${status}; only provided features have real screens`);
    }
    if (item.capture.repository !== ledger.source.repository) add('SCREEN_ASSET_SOURCE', where, 'screens must come from the repository in the feature ledger');
  }
  // Demos: the card's demo scene in order, the company name as the only customer slot.
  const companySlots = new Set(segments.slots.items.filter(slot => slot.source === 'company_name').map(slot => slot.key));
  const demoCards = new Set();
  for (const [name, doc] of Object.entries(files.demos ?? {})) {
    const file = `${DEMO_DIRECTORY}/${name}.yaml`;
    if (name !== doc.industry_id) add('SCHEMA', file, `file name must equal industry_id ${doc.industry_id}`);
    const cardDoc = files.cards[doc.industry_id];
    if (!cardDoc) add('UNKNOWN_INDUSTRY', file, `no solution cards for ${doc.industry_id}`);
    const closing = strings(doc.closing).join('\n');
    for (const phrase of [...forbidden, ...withheld, ...catalogueOnly]) if (closing.includes(phrase)) add(forbidden.includes(phrase) ? 'FORBIDDEN_PHRASE' : withheld.includes(phrase) ? 'WITHHELD_PHRASE' : 'CATALOGUE_ONLY_PHRASE', `${file} closing`, `contains ${phrase}`);
    for (const item of doc.demos) {
      const where = `${file} ${item.card}`;
      approvals.push([where, item.approval]);
      if (demoCards.has(item.card)) add('DUPLICATE_ID', where, `duplicate demo for ${item.card}`);
      demoCards.add(item.card);
      const card = cardDoc?.cards.find(entry => entry.id === item.card);
      if (cardDoc && !card) add('UNKNOWN_CARD', where, `unknown card ${item.card}`);
      if (card && (item.steps.length !== card.demo_scene.length || item.steps.some((step, index) => step.scene !== card.demo_scene[index]))) add('DEMO_SCENE_MISMATCH', where, 'steps must follow the card demo_scene in order');
      for (const key of slotKeysIn(item)) if (!companySlots.has(key) && key !== '제품명') add('DEMO_SLOT', where, `demos may use only the company name, not {${key}}`);
      const content = strings(item).join('\n');
      for (const phrase of forbidden) if (content.includes(phrase)) add('FORBIDDEN_PHRASE', where, `contains forbidden phrase ${phrase}`);
      for (const phrase of withheld) if (content.includes(phrase)) add('WITHHELD_PHRASE', where, `contains withheld phrase ${phrase}`);
      for (const phrase of catalogueOnly) if (content.includes(phrase)) add('CATALOGUE_ONLY_PHRASE', where, `status phrase ${phrase} belongs only in the catalogue`);
      item.steps.forEach((step, index) => {
        for (const row of step.screen.rows) if (STORE_LABEL.test(row.label.trim()) && !ANONYMOUS_STORE.test(row.label.trim())) add('DEMO_STORE_NAME', `${where} step ${index + 1}`, `rows use anonymous store labels, not ${row.label}`);
        if (!step.asset) return;
        const registered = registry.find(entry => entry.id === step.asset);
        if (!registered) add('UNKNOWN_SCREEN_ASSET', `${where} step ${index + 1}`, `screen asset ${step.asset} is not registered`);
        else if (card && registered.feature_ids.some(id => !card.features.includes(id))) add('SCREEN_ASSET_FEATURE', `${where} step ${index + 1}`, 'the recaptured screen shows features the card does not use');
      });
    }
  }
  for (const [where, value] of approvals) if (value.status === 'approved' && !(value.approved_by && value.approved_on)) add('APPROVAL_INCOMPLETE', where, 'approved items need approved_by and approved_on');
  for (const item of pilot.scope.items) if (!roles.has(item.role)) add('UNKNOWN_ROLE', 'pilot-offer.scope', `unknown role ${item.role}`);
  return { errors };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(deepFreeze); }
  return value;
}

export function buildMaster(files) {
  const { errors } = inspectMaster(files);
  if (errors.length) throw masterError(errors);
  const data = structuredClone(files);
  const cards = Object.values(data.cards).flatMap(doc => doc.cards.map(card => ({ ...card, industry_id: doc.industry_id })));
  const booklets = Object.values(data.booklets).flatMap(doc => doc.booklets.map(item => ({ ...item, industry_id: doc.industry_id })));
  const demos = Object.values(data.demos ?? {}).flatMap(doc => doc.demos.map(item => ({ ...item, industry_id: doc.industry_id })));
  return deepFreeze({
    schema: 'cal.master/v1',
    versions: {
      concept_charter: data.charter.version,
      feature_ledger: data.ledger.version,
      segments: data.segments.version,
      pilot_offer: data.pilot.version,
      booklet_template: data.template.version,
      solution_cards: Object.fromEntries(Object.entries(data.cards).map(([id, doc]) => [id, doc.version])),
      booklets: Object.fromEntries(Object.entries(data.booklets).map(([id, doc]) => [id, doc.version])),
      demos: Object.fromEntries(Object.entries(data.demos ?? {}).map(([id, doc]) => [id, doc.version])),
      screen_assets: data.screen_assets.version,
    },
    content_hash: hash(files),
    charter: data.charter,
    ledger: data.ledger,
    segments: data.segments,
    pilot: data.pilot,
    template: data.template,
    card_files: data.cards,
    booklet_files: data.booklets,
    demo_files: data.demos ?? {},
    screen_asset_file: data.screen_assets,
    cards,
    booklets,
    demos,
    screen_assets: data.screen_assets.assets,
  });
}

export async function loadMaster({ directory = MASTER_DIRECTORY } = {}) {
  return buildMaster((await readMasterFiles(directory)).files);
}

const approved = item => item?.approval?.status === 'approved';

// Fixture mode may use drafts. dry_run and live use only content the user approved.
export function usableMaster(master, { mode = 'fixture' } = {}) {
  const concept = master.ledger.features.filter(feature => feature.status !== 'out_of_concept');
  const shared = { charter: master.charter, segments: master.segments, pilot: master.pilot, template: master.template };
  if (mode === 'fixture') return { mode, fixture: true, ...shared, features: concept, cards: master.cards, booklets: master.booklets, demos: master.demos, screen_assets: master.screen_assets, excluded: [], issues: [] };
  const issues = [], excluded = [];
  if (!approved(master.charter)) issues.push('Concept charter is not approved');
  if (!approved(master.segments)) issues.push('Segment model is not approved');
  if (!approved(master.pilot)) issues.push('Pilot offer is not approved');
  if (!approved(master.template)) issues.push('Booklet template is not approved');
  const features = concept.filter(approved);
  const allowed = new Set(features.map(feature => feature.id));
  const cards = [];
  for (const card of master.cards) {
    if (!approved(card)) { excluded.push({ kind: 'card', id: card.id, reason: 'card_not_approved' }); continue; }
    const missing = card.features.filter(id => !allowed.has(id));
    if (missing.length) { excluded.push({ kind: 'card', id: card.id, reason: 'feature_not_approved', feature_ids: missing }); continue; }
    cards.push(card);
  }
  if (!cards.length) issues.push('No approved solution cards with approved features');
  const usableCards = new Set(cards.map(card => card.id));
  const booklets = [];
  for (const item of master.booklets) {
    if (!usableCards.has(item.card)) continue;
    if (!approved(item)) { excluded.push({ kind: 'booklet', id: item.card, reason: 'booklet_not_approved' }); continue; }
    booklets.push(item);
  }
  const demos = [];
  for (const item of master.demos) {
    if (!usableCards.has(item.card)) continue;
    if (!approved(item)) { excluded.push({ kind: 'demo', id: item.card, reason: 'demo_not_approved' }); continue; }
    demos.push(item);
  }
  const screenAssets = master.screen_assets.filter(approved);
  return { mode, fixture: false, ...shared, features, cards, booklets, demos, screen_assets: screenAssets, excluded, issues };
}
