// Master content: the user-approved concept charter, feature ledger, segment model,
// solution cards and pilot offer. YAML under master/ is the source of truth; the
// review Markdown in docs/master/ is generated from it (markdown.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { hash } from '../core/util.mjs';
import { validate, charterSchema, ledgerSchema, segmentsSchema, pilotSchema, cardsSchema } from './schema.mjs';

export const MASTER_DIRECTORY = fileURLToPath(new URL('../../master/', import.meta.url));
export const MASTER_FILES = Object.freeze({ charter: 'concept-charter.yaml', ledger: 'feature-ledger.yaml', segments: 'segments.yaml', pilot: 'pilot-offer.yaml' });
export const CARD_DIRECTORY = 'solution-cards';
const SCHEMAS = { charter: charterSchema, ledger: ledgerSchema, segments: segmentsSchema, pilot: pilotSchema };
const SLOT = /\{([^{}]+)\}/g;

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
  const cardNames = (await fs.readdir(path.join(directory, CARD_DIRECTORY))).filter(name => name.endsWith('.yaml')).sort();
  for (const name of cardNames) {
    const relative = `${CARD_DIRECTORY}/${name}`;
    const text = await fs.readFile(path.join(directory, relative), 'utf8');
    sources[relative] = text;
    files.cards[name.replace(/\.yaml$/, '')] = parseYaml(relative, text);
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
  return deepFreeze({
    schema: 'cal.master/v1',
    versions: {
      concept_charter: data.charter.version,
      feature_ledger: data.ledger.version,
      segments: data.segments.version,
      pilot_offer: data.pilot.version,
      solution_cards: Object.fromEntries(Object.entries(data.cards).map(([id, doc]) => [id, doc.version])),
    },
    content_hash: hash(files),
    charter: data.charter,
    ledger: data.ledger,
    segments: data.segments,
    pilot: data.pilot,
    card_files: data.cards,
    cards,
  });
}

export async function loadMaster({ directory = MASTER_DIRECTORY } = {}) {
  return buildMaster((await readMasterFiles(directory)).files);
}

const approved = item => item?.approval?.status === 'approved';

// Fixture mode may use drafts. dry_run and live use only content the user approved.
export function usableMaster(master, { mode = 'fixture' } = {}) {
  const concept = master.ledger.features.filter(feature => feature.status !== 'out_of_concept');
  if (mode === 'fixture') return { mode, fixture: true, charter: master.charter, segments: master.segments, pilot: master.pilot, features: concept, cards: master.cards, excluded: [], issues: [] };
  const issues = [], excluded = [];
  if (!approved(master.charter)) issues.push('Concept charter is not approved');
  if (!approved(master.segments)) issues.push('Segment model is not approved');
  if (!approved(master.pilot)) issues.push('Pilot offer is not approved');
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
  return { mode, fixture: false, charter: master.charter, segments: master.segments, pilot: master.pilot, features, cards, excluded, issues };
}
