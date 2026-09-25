// Booklet IR `booklet-ir/v1` (system design v0.7, section 7.1): six pages with fixed
// archetypes. Hermes saves this structure; the app composes, checks and renders it.
import { types } from '../master/schema.mjs';

export const BOOKLET_IR_SCHEMA = 'booklet-ir/v1';
export const ARCHETYPES = Object.freeze(['cover', 'pain_scene', 'workflow_change', 'more_solutions', 'results', 'pilot_start']);
// Fields Hermes may change after composition. Everything else comes from master content.
export const ADJUSTABLE_TARGETS = Object.freeze(['cover.support', 'pain.timeline.0.who', 'pain.timeline.0.what', 'pain.timeline.1.who', 'pain.timeline.1.what', 'pain.timeline.2.who', 'pain.timeline.2.what']);
// Example areas show fictional data under an example label: the cover visual, the product
// screen on page 3 and the two supporting mini charts on page 4.
export const EXAMPLE_PATHS = Object.freeze([['pages', 0, 'visual'], ['pages', 2, 'screen'], ['pages', 3, 'cards', 0, 'mini'], ['pages', 3, 'cards', 1, 'mini']]);
export const insideExample = path => EXAMPLE_PATHS.some(prefix => prefix.every((part, index) => path[index] === part));

const { string, text, integer, number, boolean, array, object, optional, literal, oneOf, anyOf, map } = types;
const lines = array(text(60), { min: 1, max: 2 });
const tone = oneOf('action', 'warning');
const exampleLabel = text(40);
const visualIr = anyOf(
  object({ kind: literal('store_grid'), title: text(80), total: integer({ min: 1 }), displayed: integer({ min: 1, max: 48 }), pending: array(integer({ min: 1 })), pending_count: integer({ min: 0 }), unit: text(4), done_label: text(20), pending_label: text(20), note: text(80), example_label: exampleLabel }),
  object({ kind: literal('sparklines'), title: text(60), source: text(60), series: array(object({ name: text(12), values: array(number(), { min: 2, max: 12 }), last: text(8), tone: optional(tone) }), { min: 2, max: 6 }), example_label: exampleLabel }),
  object({ kind: literal('matrix'), title: text(60), source: text(60), rows: array(text(12), { min: 2, max: 5 }), cols: array(text(3), { min: 3, max: 10 }), hits: array(array(integer({ min: 0 }), { min: 2, max: 2 })), highlight_row: integer({ min: 0 }), flag: text(20), example_label: exampleLabel }),
  object({ kind: literal('bars'), title: text(60), source: text(60), unit: text(4), threshold: optional(number()), threshold_label: optional(text(20)), items: array(object({ name: text(12), value: number({ min: 0 }), tone: optional(tone) }), { min: 2, max: 6 }), example_label: exampleLabel }),
  object({ kind: literal('rows'), title: text(60), source: optional(text(60)), columns: array(text(20), { min: 2, max: 4 }), rows: array(array(text(40), { min: 2, max: 4 }), { min: 2, max: 4 }), highlight: optional(array(integer({ min: 0 }))), note: optional(text(80)), example_label: exampleLabel }),
);
const head = { section: text(80), headline: lines, emphasis: text(40), emphasis_tone: tone, footer: text(120) };
const pageSchemas = [
  object({ number: literal(1), archetype: literal('cover'), ...head, badge: text(60), support: text(200), visual: visualIr, toc: array(object({ n: text(2), t: text(20) }), { min: 5, max: 5 }) }),
  object({ number: literal(2), archetype: literal('pain_scene'), ...head, example_note: text(120), timeline: array(object({ when: text(16), who: text(30), what: text(160), count: text(8), unit: string({ max: 4 }), count_label: text(20), tone: optional(literal('warning')), dots: optional(integer({ min: 0, max: 64 })) }), { min: 3, max: 3 }), consequence_title: text(40), consequences: array(object({ title: text(60), detail: text(80) }), { min: 3, max: 3 }), cause_title: text(20), cause: text(160), cause_places: array(object({ label: text(12), place: text(16) }), { min: 3, max: 3 }) }),
  object({ number: literal(3), archetype: literal('workflow_change'), ...head, before_label: text(20), before: array(text(24), { min: 4, max: 4 }), after_label: text(40), after: array(text(24), { min: 4, max: 4 }), example_label: exampleLabel, screen: object({ context: text(60), title: text(40), subtitle: text(100), freshness: text(40), stats: array(object({ label: text(20), value: text(20), tone: optional(tone), chip: optional(text(12)) }), { min: 3, max: 3 }), columns: array(text(12), { min: 3, max: 3 }), rows: array(object({ label: text(20), state: text(40), next: text(40) }), { min: 3, max: 3 }), note: text(100), evidence: text(120), action: text(40) }), roles: array(object({ role: text(12), change: text(80) }), { min: 3, max: 3 }) }),
  object({ number: literal(4), archetype: literal('more_solutions'), ...head, row_labels: object({ scene: text(20), change: text(20), result: text(20) }), cards: array(object({ card_id: text(3), area: text(20), title: text(80), mini: visualIr, scene: text(100), change: text(120), result: text(60) }), { min: 2, max: 2 }), loop_label: text(120), loop: array(text(12), { min: 5, max: 5 }), loop_rows: array(object({ name: text(12), hero: boolean(), cells: array(text(24), { min: 5, max: 5 }) }), { min: 3, max: 3 }) }),
  object({ number: literal(5), archetype: literal('results'), ...head, timeline: array(object({ name: text(20), duration: text(10), weeks: integer({ min: 1 }), note: text(40) }), { min: 2, max: 2 }), week_label: text(4), metric_labels: object({ how: text(20), record: text(20) }), metrics: array(object({ title: text(40), how: text(140), record: text(40) }), { min: 3, max: 3 }), baseline: text(200), report: object({ title: text(60), tag: text(20), columns: array(text(40), { min: 3, max: 3 }), placeholder: text(40) }) }),
  object({ number: literal(6), archetype: literal('pilot_start'), ...head, scope: array(object({ label: text(40), value: text(20) }), { min: 4, max: 4 }), phases: array(object({ name: text(20), duration: text(10), weight: number({ min: 0.5 }), items: array(text(60), { min: 1, max: 4 }) }), { min: 3, max: 3 }), faq_title: text(40), faq: array(object({ topic: oneOf('install', 'coexist', 'alternative', 'data'), q: text(60), a: text(240) }), { min: 4, max: 4 }), cta: lines, cta_support: text(120), demo_label: text(20), demo_link: text(300), qr_label: text(20) }),
];
export const bookletIrSchema = object({
  schema: literal(BOOKLET_IR_SCHEMA),
  master: object({ content_hash: string({ pattern: /^[a-f0-9]{64}$/ }), versions: object({ concept_charter: text(10), feature_ledger: text(10), segments: text(10), pilot_offer: text(10), booklet_template: text(10), solution_cards: map(text(10)), booklets: map(text(10)), demos: map(text(10)), screen_assets: text(10) }), mode: oneOf('fixture', 'dry_run', 'live') }),
  company: object({ name: text(80), is_fictional: boolean(), fictional_label: optional(text(40)), industry_id: text(40), subsegment_id: optional(text(40)), entity_role: oneOf('independent_business', 'franchise_headquarters', 'franchisee'), size_band: text(4), store_count: optional(integer({ min: 1 })), brand_color: optional(string({ pattern: /^#[0-9A-Fa-f]{6}$/ })) }),
  sender: object({ company: text(80), product: text(40), contact: text(120) }),
  cards: object({ hero: text(3), supporting: array(text(3), { min: 2, max: 2 }) }),
  features_used: array(text(4), { min: 1 }),
  planned_feature_ids: array(text(4)),
  slots: array(object({ key: text(20), value: text(80), evidence_ids: array(text(40)), source: oneOf('company_name', 'fact', 'fallback') })),
  facts: array(object({ id: text(40), text: text(300), source_url: optional(text(500)), quote: optional(text(400)), collected_at: optional(text(40)), as_of_date: optional(text(40)), kind: optional(text(40)), value: optional(anyOf(text(120), number(), boolean())), synthetic: optional(boolean()) })),
  scene_adjustments: array(object({ target: text(40), text: text(200), evidence_ids: array(text(40), { min: 1 }) })),
  pages: array(anyOf(...pageSchemas), { min: 6, max: 6 }),
});
