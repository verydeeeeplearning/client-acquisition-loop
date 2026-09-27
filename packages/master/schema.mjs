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
const anyOf = (...schemas) => ({ type: 'anyOf', schemas });
const map = values => ({ type: 'map', values });
const number = (options = {}) => ({ type: 'number', ...options });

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
  planned_section: section({
    intro: anyOf(text(), paragraphs()),
    // Candidates proposed by the industry frames but not registered (2026-09-27 common decision 5). They are not features.
    deferred: optional(section({
      intro: text(),
      items: array(object({
        id: string({ pattern: /^[A-Z]{2,3}(?:-N?\d+|\d+)$/ }),
        name: text(60),
        frame: text(40),
        reason: text(300),
        recheck: text(300),
      }), { min: 1 }),
    })),
  }),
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

// Booklet copy: a value is plain text, or {text, fallback} when it uses a slot that may
// have no evidence. Headlines and CTAs are one or two lines.
const textish = (max = 400) => anyOf(text(max), object({ text: text(max), fallback: text(max) }));
const lines = (max = 40) => array(text(max), { min: 1, max: 2 });
const linesish = (max = 40) => anyOf(lines(max), object({ text: lines(max), fallback: lines(max) }));
const tone = oneOf('action', 'warning');
const visualKinds = {
  store_grid: object({ kind: literal('store_grid'), title: textish(80), pending_fractions: array(number({ min: 0, max: 1 }), { min: 1, max: 6 }), unit: text(4), done_label: text(20), pending_label: text(20), note: textish(80) }),
  sparklines: object({ kind: literal('sparklines'), title: text(60), source: text(60), series: array(object({ name: text(12), values: array(number(), { min: 2, max: 12 }), last: text(8), tone: optional(tone) }), { min: 2, max: 6 }) }),
  matrix: object({ kind: literal('matrix'), title: text(60), source: text(60), rows: array(text(12), { min: 2, max: 5 }), cols: array(text(3), { min: 3, max: 10 }), hits: array(array(integer({ min: 0 }), { min: 2, max: 2 })), highlight_row: integer({ min: 0 }), flag: text(20) }),
  bars: object({ kind: literal('bars'), title: text(60), source: text(60), unit: text(4), threshold: optional(number()), threshold_label: optional(text(20)), items: array(object({ name: text(12), value: number({ min: 0 }), tone: optional(tone) }), { min: 2, max: 6 }) }),
  rows: object({ kind: literal('rows'), title: text(60), source: optional(text(60)), columns: array(text(20), { min: 2, max: 4 }), rows: array(array(text(40), { min: 2, max: 4 }), { min: 2, max: 4 }), highlight: optional(array(integer({ min: 0 }))), note: optional(text(80)) }),
};
const visual = anyOf(...Object.values(visualKinds));
const miniVisual = anyOf(visualKinds.sparklines, visualKinds.matrix, visualKinds.bars, visualKinds.rows);

export const templateSchema = object({
  schema: literal('cal.master.booklet_template/v1'),
  ...header,
  approval,
  preamble: paragraphs(),
  page: object({ width: integer({ min: 600 }), height: integer({ min: 600 }), count: integer({ min: 6, max: 6 }) }),
  design_tokens: object(Object.fromEntries(['canvas', 'panel', 'inverse', 'text', 'text_secondary', 'action', 'action_tint', 'warning', 'warning_tint', 'inverse_text', 'inverse_text_secondary', 'inverse_panel', 'action_on_dark', 'warning_on_dark'].map(key => [key, string({ pattern: /^#[0-9A-Fa-f]{6}$/ })]))),
  token_notes: paragraphs(0),
  reader_labels: object({ franchise_headquarters: text(20), independent_business: text(20), franchisee: text(20) }),
  sections: object({ cover: text(60), workflow: text(60), more_solutions: text(60), results: text(60), pilot: text(60) }),
  pain_section_prefix: text(10),
  toc: array(text(20), { min: 5, max: 5 }),
  footer: text(120),
  last_footer: text(120),
  labels: object({
    consequence_title: text(40), cause_title: text(20), before_label: text(20), after_label: text(40),
    row_labels: object({ scene: text(20), change: text(20), result: text(20) }),
    loop_label: text(120), loop_steps: array(text(12), { min: 5, max: 5 }),
    metric_labels: object({ how: text(20), record: text(20) }),
    week_label: text(4), report_title: text(60), report_tag: text(20), report_item_column: text(20), report_result_column: text(40), report_placeholder: text(40),
    faq_title: text(40), demo_label: text(20), qr_label: text(20), cta_support: text(120),
    scope_stores: text(20), scope_duration: text(20), scope_cost: text(20),
    phase_prepare: text(20), phase_run: text(20), phase_report: text(20), phase_report_duration: text(10),
  }),
  badges: object({ franchise_headquarters: textish(60), independent_business: textish(60), franchisee: textish(60) }),
  headlines: object({ more_solutions: lines(), more_solutions_emphasis: text(40), results: lines(), results_emphasis: text(40), pilot: lines(), pilot_emphasis: text(40) }),
  phases: object({ run_common: array(text(40), { min: 0, max: 2 }), report: array(text(40), { min: 1, max: 3 }) }),
  faq_topics: array(object({ id: oneOf('install', 'coexist', 'alternative', 'data'), label: text(20) }), { min: 4, max: 4 }),
  placeholders: object({ sender_company: text(40), sender_contact: text(60), demo_link: text(40) }),
  catalogue: object({
    footer: text(120),
    area_section: text(60),
    definition: object({ section: text(40), headline: lines(), emphasis: text(40), lead: text(300), flow_title: text(20), approval_title: text(20), approval_rules: array(object({ name: text(20), text: text(160) }), { min: 3, max: 3 }) }),
    roles: object({
      section: text(40), headline: lines(), emphasis: text(40), features_label: text(20),
      by_role: object(Object.fromEntries(['franchise_headquarters', 'independent_business', 'franchisee'].map(role => [role, array(object({ name: text(20), device: text(20), promise: text(100), users: array(string({ pattern: ID }), { min: 1 }) }), { min: 3, max: 3 })]))),
    }),
    area: object({ flow_label: text(20), roles_label: text(20), features_headline: text(40), features_lead: text(120), users_label: text(20) }),
    status: object({ section: text(40), headline: lines(), emphasis: text(40), columns: array(text(12), { min: 4, max: 4 }), status_labels: object({ provided: text(12), planned: text(12) }), pilot_timing: object({ provided: text(24), planned: text(24) }), note: text(160) }),
    adoption: object({ section: text(40), headline: lines(), emphasis: text(40), sections: array(object({ title: text(20), text: text(200) }), { min: 4, max: 4 }) }),
  }),
});

const booklet = object({
  card: string({ pattern: CARD_ID }),
  approval,
  cover: object({ headline: linesish(), emphasis: textish(40), emphasis_tone: tone, support: textish(160), visual }),
  pain: object({
    section: text(60),
    example_note: text(120),
    headline: linesish(),
    emphasis: textish(40),
    emphasis_tone: tone,
    timeline: array(object({ when: text(16), who: textish(20), what: textish(120), count: textish(8), unit: string({ max: 4 }), count_label: text(20), tone: optional(literal('warning')), dots: optional(boolean()) }), { min: 3, max: 3 }),
    consequences: array(object({ title: text(60), detail: text(80) }), { min: 3, max: 3 }),
    cause: text(160),
    cause_places: array(object({ label: text(12), place: text(16) }), { min: 3, max: 3 }),
  }),
  workflow: object({
    headline: linesish(),
    emphasis: textish(40),
    emphasis_tone: tone,
    before: array(text(24), { min: 4, max: 4 }),
    after: array(text(24), { min: 4, max: 4 }),
    screen: object({
      context: textish(40), title: textish(40), subtitle: textish(80), freshness: text(40),
      stats: array(object({ label: text(20), value: textish(20), tone: optional(tone), chip: optional(text(12)) }), { min: 3, max: 3 }),
      columns: array(text(12), { min: 3, max: 3 }),
      rows: array(object({ label: text(20), state: text(40), next: text(40) }), { min: 3, max: 3 }),
      note: text(100), evidence: textish(100), action: textish(30),
    }),
    roles: array(object({ role: text(12), change: text(80) }), { min: 3, max: 3 }),
  }),
  supporting: object({ mini: miniVisual, scene: text(100), change: text(120), result: text(60) }),
  loop_row: object({ name: text(12), cells: array(text(24), { min: 5, max: 5 }) }),
  results: object({
    prepare_note: text(40), run_note: text(40),
    metrics: array(object({ title: text(40), how: textish(120), record: text(40) }), { min: 3, max: 3 }),
    baseline: textish(160), baseline_name: text(20),
  }),
  pilot: object({
    scope_item: object({ label: text(12), value: text(20) }),
    prepare: array(textish(40), { min: 1, max: 3 }),
    run: array(textish(40), { min: 1, max: 2 }),
    faq: array(object({ topic: oneOf('install', 'coexist', 'alternative', 'data'), q: text(60), a: textish(200) }), { min: 4, max: 4 }),
    cta: linesish(),
  }),
});

export const bookletsSchema = object({
  schema: literal('cal.master.booklets/v1'),
  ...header,
  industry_id: string({ pattern: ID }),
  preamble: paragraphs(),
  booklets: array(booklet, { min: 1 }),
});

// Scene demos (system design v0.7, section 7.3): one click-through per card, built from
// example screens until a neutral recapture is registered in screen-assets.yaml.
const demoTone = optional(oneOf('action', 'warning'));
const demoStep = object({
  scene: text(40),
  role: text(20),
  explain: text(160),
  screen: object({
    context: text(60),
    title: text(40),
    subtitle: text(100),
    stats: array(object({ label: text(20), value: text(20), tone: demoTone }), { max: 3 }),
    columns: array(text(12), { min: 3, max: 3 }),
    rows: array(object({ label: text(20), state: text(40), next: text(40), tone: demoTone }), { min: 2, max: 4 }),
    note: text(120),
  }),
  action: text(24),
  asset: optional(string({ pattern: /^SA\d{2,3}$/ })),
});
export const demosSchema = object({
  schema: literal('cal.master.demos/v1'),
  ...header,
  industry_id: string({ pattern: ID }),
  preamble: paragraphs(),
  closing: object({ title: text(40), text: text(200), restart: text(20), previous: text(12), finish: text(20) }),
  demos: array(object({ card: string({ pattern: CARD_ID }), approval, intro: text(200), steps: array(demoStep, { min: 3, max: 5 }) }), { min: 1 }),
});
// Registry of product screens recaptured with neutral demo data. A screen without a
// capture commit and a passed neutral-brand check cannot be registered.
export const screenAssetsSchema = object({
  schema: literal('cal.master.screen_assets/v1'),
  ...header,
  preamble: paragraphs(),
  rules: paragraphs(),
  assets: array(object({
    id: string({ pattern: /^SA\d{2,3}$/ }),
    title: text(80),
    feature_ids: array(string({ pattern: FEATURE_ID }), { min: 1 }),
    file: string({ pattern: /^assets\/screens\/[a-z0-9-]+\.png$/ }),
    sha256: string({ pattern: /^[a-f0-9]{64}$/ }),
    capture: object({ repository: string({ pattern: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/ }), commit: string({ pattern: /^[a-f0-9]{40}$/ }), captured_on: string({ pattern: DATE }), data: literal('neutral_demo_data') }),
    neutral_brand_check: object({ result: literal('passed'), checked_by: text(80), checked_on: string({ pattern: DATE }), notes: optional(text(300)) }),
    approval,
  })),
});
export const types = Object.freeze({ string, text, integer, number, boolean, array, object, optional, literal, oneOf, anyOf, map });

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
    case 'anyOf': {
      const matched = schema.schemas.some(option => validate(option, value, path, []).length === 0);
      if (!matched) {
        // Report the closest option so the path points at the actual mistake.
        const attempts = schema.schemas.map(option => validate(option, value, path, []));
        const best = attempts.reduce((a, b) => (b.length < a.length ? b : a));
        errors.push(...best);
      }
      break;
    }
    case 'map':
      if (!value || typeof value !== 'object' || Array.isArray(value)) { fail('must be a mapping'); break; }
      for (const [key, item] of Object.entries(value)) validate(schema.values, item, `${path}.${key}`, errors);
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) { fail('must be a number'); break; }
      if (schema.min !== undefined && value < schema.min) fail(`must be >= ${schema.min}`);
      if (schema.max !== undefined && value > schema.max) fail(`must be <= ${schema.max}`);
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
