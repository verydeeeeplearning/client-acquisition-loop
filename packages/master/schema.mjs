// Declarative schemas for the master content YAML. Each YAML file has one schema;
// unknown keys are errors so a typo cannot silently drop approved content.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z][a-z0-9_]*$/;
const FEATURE_ID = /^[A-Z][A-Z0-9]{1,3}$/;
const CARD_ID = /^[A-Z][0-9]{1,2}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const string = (options = {}) => ({ type: 'string', ...options });
const text = (max = 2000) => string({ min: 1, max });
const integer = (options = {}) => ({ type: 'integer', ...options });
const boolean = () => ({ type: 'boolean' });
const array = (items, options = {}) => ({ type: 'array', items, ...options });
const object = (properties, options = {}) => ({ type: 'object', properties, ...options });
const optional = schema => ({ ...schema, optional: true });
const literal = value => ({ type: 'literal', value });
const oneOf = (...enumValues) => string({ enum: enumValues });

const approval = object({
  status: oneOf('draft', 'approved'),
  approved_by: optional(text(80)),
  approved_on: optional(string({ pattern: DATE })),
  basis: optional(text(300)),
  note: optional(text(500)),
});
const version = string({ pattern: /^\d+\.\d+$/ });
const header = {
  version,
  title: text(120),
  written_on: string({ pattern: DATE }),
  state_note: text(200),
};
const section = (extra = {}) => object({ title: text(120), ...extra });
const paragraphs = (min = 1) => array(text(), { min });
const roleId = oneOf('independent_business', 'franchise_headquarters', 'franchisee');
const source = object({ repository: string({ pattern: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/ }), commit: string({ pattern: /^[a-f0-9]{40}$/ }) });

export const charterSchema = object({
  schema: literal('cal.master.concept_charter/v1'),
  ...header,
  applies_to: text(200),
  approval,
  source,
  product: object({
    name: text(40),
    name_en: text(40),
    name_by_role: object({ independent_business: text(40), franchise_headquarters: text(40), franchisee: text(40) }),
  }),
  preamble: paragraphs(),
  definition: section({ paragraphs: paragraphs() }),
  problem: section({ paragraphs: paragraphs() }),
  flow: section({
    steps: array(object({ id: string({ pattern: ID }), name: text(40), meaning: text(300), example: text(300) }), { min: 5, max: 5 }),
    notes: paragraphs(0),
  }),
  roles: section({
    items: array(object({ id: string({ pattern: ID }), user: text(80), device: text(80), promise: text(300) }), { min: 1 }),
    notes: paragraphs(0),
  }),
  principles: section({ items: array(object({ name: text(40), text: text(500) }), { min: 1 }) }),
  criteria: section({ intro: text(), items: array(text(300), { min: 5, max: 5 }), outro: text() }),
  out_of_concept: section({ items: array(object({ type: text(80), examples: text(300), basis: text(300) }), { min: 1 }) }),
  boundary_cases: section({
    recommendation_heading: text(120),
    items: array(object({
      id: string({ pattern: /^BC\d+$/ }),
      feature: text(120),
      draft_judgement: text(40),
      reason: text(400),
      recommended: text(600),
      feature_ids: array(string({ pattern: FEATURE_ID })),
      sales_use: oneOf('allowed', 'withheld'),
      withheld_phrases: array(text(60)),
      approval,
    }), { min: 1 }),
    notes: paragraphs(0),
  }),
  expression_rules: section({ items: array(text(600), { min: 1 }) }),
  judgement_examples: section({ items: array(object({ example: text(200), judgement: text(40), reason: text(300) }), { min: 1 }) }),
  checks: object({
    forbidden_phrases: array(text(60), { min: 1 }),
    competitor_names: array(text(60)),
    catalogue_only_phrases: array(text(60)),
    approved_values: array(object({ id: string({ pattern: ID }), text: text(120), basis: text(300) })),
    labels: object({ example_screen: text(40), example_short: text(40), fictional_company: text(40), demo: text(40), example_scene_prefix: text(40) }),
  }),
});

const feature = object({
  id: string({ pattern: FEATURE_ID }),
  name: text(60),
  short_name: optional(text(40)),
  status: oneOf('provided', 'planned', 'out_of_concept'),
  scene: text(400),
  users: array(string({ pattern: ID }), { min: 1 }),
  evidence: optional(array(text(200), { min: 1 })),
  screens: optional(array(text(120), { min: 1 })),
  limits: optional(text(400)),
  extends: optional(array(string({ pattern: FEATURE_ID }), { min: 1 })),
  extends_note: optional(text(300)),
  requirements: optional(text(400)),
  approval,
});

export const ledgerSchema = object({
  schema: literal('cal.master.feature_ledger/v1'),
  ...header,
  source,
  preamble: paragraphs(),
  users: array(object({ id: string({ pattern: ID }), label: text(20) }), { min: 1 }),
  statuses: section({
    items: array(object({ id: oneOf('provided', 'planned', 'out_of_concept'), label: text(20), meaning: text(300), customer_use: text(40), screen_asset: text(200) }), { min: 3, max: 3 }),
    notes: paragraphs(0),
  }),
  provided_section: section({ intro: text() }),
  planned_section: section({ intro: text() }),
  features: array(feature, { min: 1 }),
  out_of_concept: section({ items: array(object({ name: text(120), basis: text(300) }), { min: 1 }) }),
  screen_assets: section({ paragraphs: paragraphs() }),
});

export const segmentsSchema = object({
  schema: literal('cal.master.segments/v1'),
  ...header,
  approval,
  preamble: paragraphs(),
  industries: section({
    items: array(object({
      id: string({ pattern: ID }),
      label: text(40),
      subsegments: array(object({
        id: string({ pattern: ID }),
        label: text(40),
        ftc_categories: array(text(40), { min: 1 }),
        aliases: optional(array(string({ pattern: ID }), { min: 1 })),
        base_scene: boolean(),
      }), { min: 1 }),
    }), { min: 1 }),
    notes: paragraphs(0),
  }),
  roles: section({ items: array(object({ id: roleId, label: text(40), rule: text(400) }), { min: 3, max: 3 }), notes: paragraphs(0) }),
  size_bands: section({
    items: array(object({
      id: string({ pattern: /^(?:[LS]\d|U)$/ }),
      label: text(40),
      roles: array(roleId, { min: 1 }),
      min: optional(integer({ min: 1 })),
      max: optional(integer({ min: 1 })),
    }), { min: 2 }),
    notes: paragraphs(0),
  }),
  fact_kinds: section({
    items: array(object({ id: string({ pattern: ID }), label: text(40), value: oneOf('integer', 'text', 'color', 'none') }), { min: 1 }),
    notes: paragraphs(0),
  }),
  slots: section({
    items: array(object({
      key: string({ min: 1, max: 20, pattern: /^[^{}|[\]]+$/ }),
      source: optional(oneOf('company_name')),
      fact_kind: optional(string({ pattern: ID })),
      format: optional(string({ min: 1, max: 60, pattern: /\{value\}/ })),
      fallback: optional(text(40)),
      labels: array(text(40), { min: 1 }),
    }), { min: 1 }),
    notes: paragraphs(0),
  }),
});

export const pilotSchema = object({
  schema: literal('cal.master.pilot_offer/v1'),
  ...header,
  approval,
  preamble: paragraphs(),
  scope: section({ items: array(object({ role: roleId, stores: integer({ min: 1, max: 20 }), note: text(400), basis: text(200) }), { min: 3, max: 3 }) }),
  duration: section({ prepare_weeks: integer({ min: 1, max: 12 }), run_weeks: integer({ min: 1, max: 26 }), note: text(300), basis: text(200) }),
  cost: section({ value: text(40), franchisee_burden: text(40), franchisee_burden_roles: array(roleId), note: text(300), basis: text(200) }),
  agreement: section({ items: array(text(300), { min: 1 }), basis: text(300) }),
  report: section({ items: array(text(300), { min: 1 }), basis: text(300) }),
});

const card = object({
  id: string({ pattern: CARD_ID }),
  name: text(60),
  role: string({ pattern: ID }),
  area: string({ pattern: ID }),
  size_bands: array(string({ pattern: /^[A-Z0-9]{1,3}$/ }), { min: 1 }),
  title: text(80),
  lead_status: oneOf('제공 중', '개발 예정', '제공 중 + 개발 예정'),
  target: text(200),
  applies_when: text(400),
  scene: text(800),
  consequences: array(text(200), { min: 3, max: 3 }),
  cause: text(400),
  before: array(text(60), { min: 2, max: 6 }),
  after: array(text(60), { min: 2, max: 7 }),
  role_changes: text(600),
  features: array(string({ pattern: FEATURE_ID }), { min: 1, max: 6 }),
  outcomes: array(text(200), { min: 3, max: 3 }),
  objection: object({ q: text(200), a: text(600) }),
  demo_scene: array(text(60), { min: 3, max: 5 }),
  personalization: array(text(80), { min: 1 }),
  variants: text(600),
  approval,
});

export const cardsSchema = object({
  schema: literal('cal.master.solution_cards/v1'),
  ...header,
  industry_id: string({ pattern: ID }),
  usage: text(200),
  preamble: paragraphs(),
  areas: array(object({ id: string({ pattern: ID }), label: text(40) }), { min: 3, max: 3 }),
  perspectives: section({
    items: array(object({ key: string({ pattern: /^[A-Z]$/ }), label: text(40), role: roleId, size: text(80), buyer: text(80), reason: text(200) }), { min: 3, max: 3 }),
    notes: paragraphs(0),
  }),
  structure: section({ fields: array(object({ item: text(40), content: text(200), booklet_use: text(80) }), { min: 1 }), notes: paragraphs(0) }),
  list_section: section(),
  role_sections: array(object({ role: roleId, title: text(80) }), { min: 3, max: 3 }),
  cards: array(card, { min: 1 }),
  review_requests: section({ items: array(text(), { min: 1 }) }),
  review_log: section({ items: array(object({ card: string({ pattern: CARD_ID }), change: text(400), basis: text(300) })) }),
  candidates: array(object({ name: text(60), role: roleId, features: array(string({ pattern: FEATURE_ID }), { min: 1 }), status: literal('candidate') })),
});

// Returns a list of {code:'SCHEMA', path, message}; never throws on bad input.
export function validate(schema, value, path = '$', errors = []) {
  const fail = message => errors.push({ code: 'SCHEMA', path, message });
  switch (schema.type) {
    case 'literal':
      if (value !== schema.value) fail(`must equal ${JSON.stringify(schema.value)}`);
      break;
    case 'string':
      if (typeof value !== 'string') { fail('must be a string'); break; }
      if (CONTROL.test(value)) fail('contains control characters');
      if (schema.min !== undefined && value.trim().length < schema.min) fail(`must have at least ${schema.min} characters`);
      if (schema.max !== undefined && [...value].length > schema.max) fail(`must have at most ${schema.max} characters`);
      if (schema.pattern && !schema.pattern.test(value)) fail(`does not match ${schema.pattern}`);
      if (schema.enum && !schema.enum.includes(value)) fail(`must be one of ${schema.enum.join(', ')}`);
      break;
    case 'integer':
      if (!Number.isInteger(value)) { fail('must be an integer'); break; }
      if (schema.min !== undefined && value < schema.min) fail(`must be >= ${schema.min}`);
      if (schema.max !== undefined && value > schema.max) fail(`must be <= ${schema.max}`);
      break;
    case 'boolean':
      if (typeof value !== 'boolean') fail('must be true or false');
      break;
    case 'array':
      if (!Array.isArray(value)) { fail('must be a list'); break; }
      if (schema.min !== undefined && value.length < schema.min) fail(`must have at least ${schema.min} items`);
      if (schema.max !== undefined && value.length > schema.max) fail(`must have at most ${schema.max} items`);
      value.forEach((item, index) => validate(schema.items, item, `${path}[${index}]`, errors));
      break;
    case 'object':
      if (!value || typeof value !== 'object' || Array.isArray(value)) { fail('must be a mapping'); break; }
      for (const [key, child] of Object.entries(schema.properties)) {
        if (!(key in value) || value[key] === null || value[key] === undefined) { if (!child.optional) errors.push({ code: 'SCHEMA', path: `${path}.${key}`, message: 'is required' }); continue; }
        validate(child, value[key], `${path}.${key}`, errors);
      }
      for (const key of Object.keys(value)) if (!schema.properties[key]) errors.push({ code: 'SCHEMA', path: `${path}.${key}`, message: 'is not a known field' });
      break;
    default:
      throw new Error(`Unknown schema type: ${schema.type}`);
  }
  return errors;
}
