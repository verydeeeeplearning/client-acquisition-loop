// Builds the six-page booklet IR from approved master content. The same inputs always
// produce the same IR; checks.mjs recomposes it to detect edits to locked fields.
import { requireValue } from '../core/util.mjs';
import { usableMaster, EXAMPLE_VARIABLES } from '../master/index.mjs';
import { resolve } from './text.mjs';
import { BOOKLET_IR_SCHEMA, ADJUSTABLE_TARGETS } from './ir.mjs';

export { BOOKLET_IR_SCHEMA, ADJUSTABLE_TARGETS };

const GRID_DISPLAY_LIMIT = 48;
const DEFAULT_EXAMPLE_STORES = 32;
const two = n => String(n).padStart(2, '0');

const bookletOf = (usable, cardId) => usable.booklets.find(item => item.card === cardId);

// Cards a segment may use: booklet-ready cards for the industry, role and size band.
export function allowedCards(master, segment, { mode = 'fixture' } = {}) {
  const usable = usableMaster(master, { mode });
  // A card needs its booklet copy and its scene demo before a customer booklet may use it.
  const ready = new Set(usable.booklets.map(item => item.card).filter(id => usable.demos.some(item => item.card === id)));
  return usable.cards.filter(card => ready.has(card.id) && card.industry_id === segment.industry_id && card.role === segment.entity_role && card.size_bands.includes(segment.size_band));
}

function exampleValues(storeCount, visual) {
  const total = Number.isInteger(storeCount) && storeCount > 0 ? storeCount : DEFAULT_EXAMPLE_STORES;
  const fractions = visual?.kind === 'store_grid' ? visual.pending_fractions : [];
  const pending = [...new Set(fractions.map(f => Math.min(total, Math.max(1, Math.round(total * f)))))].sort((a, b) => a - b);
  return { total, pending, values: { '예시 매장 수': total, '예시 적용': total - pending.length, '예시 확인 필요': pending.length } };
}

// Validates that a slot value is supported by the facts it cites.
export function slotSupported(slot, factsById, slotDef) {
  if (!slot.evidence_ids?.length) return false;
  const value = String(slot.value).trim();
  if (!value) return false;
  return slot.evidence_ids.every(id => {
    const fact = factsById.get(id);
    if (!fact) return false;
    if (slotDef?.fact_kind && fact.kind && fact.kind !== slotDef.fact_kind) return false;
    if (fact.value !== undefined && fact.value !== null && String(fact.value) === value) return true;
    return [fact.text, fact.quote].some(text => typeof text === 'string' && text.includes(value));
  });
}

export function composeBookletIr({ master, mode = 'fixture', company, plan, facts = [], sender = null, demoLink = null, overrides = {} }) {
  const usable = usableMaster(master, { mode });
  requireValue(!usable.issues.length, `Master content is not usable in ${mode}: ${usable.issues.join('; ')}`, 'MASTER_NOT_APPROVED');
  const { template, charter, pilot, segments } = usable;
  const role = company.entity_role;
  const segment = { industry_id: company.industry_id, entity_role: role, size_band: company.size_band };
  const allowed = allowedCards(master, segment, { mode });
  const cardIds = [plan.hero_card_id, ...(plan.supporting_card_ids ?? [])];
  requireValue(cardIds.length === 3 && new Set(cardIds).size === 3, 'A booklet needs one hero and two different supporting cards', 'CARD_NOT_ALLOWED');
  for (const id of cardIds) requireValue(allowed.some(card => card.id === id), `Card ${id} is not allowed for ${role} ${company.size_band}`, 'CARD_NOT_ALLOWED');
  const [hero, ...supporting] = cardIds.map(id => allowed.find(card => card.id === id));
  requireValue(new Set([hero.area, ...supporting.map(card => card.area)]).size === 3, 'Supporting cards must come from the two other areas', 'SUPPORTING_AREA');
  const heroBooklet = bookletOf(usable, hero.id);
  const supportingBooklets = supporting.map(card => bookletOf(usable, card.id));

  // Customer slots: company name always; fact slots only with evidence the facts support.
  const factsById = new Map(facts.map(fact => [fact.id, fact]));
  const slotDefs = new Map(segments.slots.items.map(slot => [slot.key, slot]));
  const planSlots = new Map();
  for (const slot of plan.slots ?? []) {
    const def = slotDefs.get(slot.slot);
    requireValue(def && def.fact_kind, `Unknown or non-fact slot ${slot.slot}`, 'SLOT_EVIDENCE');
    requireValue(slotSupported(slot, factsById, def), `Slot ${slot.slot} is not supported by its evidence`, 'SLOT_EVIDENCE');
    planSlots.set(slot.slot, slot);
  }
  const usedSlots = new Map();
  const productName = charter.product.name_by_role[role];
  const scopeStores = pilot.scope.items.find(item => item.role === role).stores;
  const system = {
    제품명: productName,
    '발신 회사': sender?.company ?? template.placeholders.sender_company,
    '발신 연락처': sender?.contact ?? template.placeholders.sender_contact,
    '독자 구분': template.reader_labels[role],
    '대표 업무': heroBooklet.loop_row.name,
    '보조 업무 1': supportingBooklets[0].loop_row.name,
    '보조 업무 2': supportingBooklets[1].loop_row.name,
    '전체 기간': pilot.duration.prepare_weeks + pilot.duration.run_weeks,
    '준비 기간': pilot.duration.prepare_weeks,
    '운영 기간': pilot.duration.run_weeks,
    '파일럿 매장 수': scopeStores,
  };
  const storeCount = planSlots.has('매장 수') ? Number(planSlots.get('매장 수').value) : null;
  const example = exampleValues(storeCount, heroBooklet.cover.visual);
  const lookupFor = exampleArea => key => {
    if (key in system) return system[key];
    if (EXAMPLE_VARIABLES.includes(key)) return exampleArea ? example.values[key] : undefined;
    const def = slotDefs.get(key);
    if (!def) return undefined;
    if (def.source === 'company_name') { usedSlots.set(key, { key, value: company.name, evidence_ids: [], source: 'company_name' }); return company.name; }
    const slot = planSlots.get(key);
    if (slot) {
      const shown = def.format ? def.format.replace('{value}', slot.value) : slot.value;
      usedSlots.set(key, { key, value: String(slot.value), evidence_ids: [...slot.evidence_ids], source: 'fact' });
      return shown;
    }
    if (def.fallback) { usedSlots.set(key, { key, value: def.fallback, evidence_ids: [], source: 'fallback' }); return def.fallback; }
    return undefined;
  };
  const text = (value, where) => resolve(value, lookupFor(false), where).value;
  const exampleText = (value, where) => resolve(value, lookupFor(true), where).value;

  // Scene adjustments replace card text only at adjustable targets, with evidence.
  const adjustments = overrides.scene_adjustments ?? plan.scene_adjustments ?? [];
  const adjusted = new Map();
  for (const item of adjustments) {
    requireValue(ADJUSTABLE_TARGETS.includes(item.target), `Scene adjustment target ${item.target} is locked`, 'ADJUSTMENT_TARGET');
    requireValue(item.evidence_ids?.length && item.evidence_ids.every(id => factsById.has(id)), `Scene adjustment ${item.target} needs known evidence`, 'ADJUSTMENT_EVIDENCE');
    requireValue(typeof item.text === 'string' && item.text.trim() && !/[{}]/.test(item.text), `Scene adjustment ${item.target} needs plain text`, 'ADJUSTMENT_TEXT');
    adjusted.set(item.target, item);
  }
  const adjustable = (target, value) => adjusted.has(target) ? adjusted.get(target).text : text(value, target);

  // Headlines may be re-broken for layout, never reworded.
  const headline = (page, value) => {
    const canonical = text(value, `${page}.headline`);
    const override = overrides.headlines?.[page];
    if (!override) return canonical;
    const flat = lines => lines.join(' ').replace(/\s+/g, ' ').trim();
    requireValue(Array.isArray(override) && override.length >= 1 && override.length <= 2 && flat(override) === flat(canonical), `Headline ${page} may only change line breaks`, 'HEADLINE_TEXT_CHANGED');
    return override;
  };
  const labels = charter.checks.labels;
  const footer = text(template.footer, 'footer');
  const areaLabel = id => master.card_files[company.industry_id].areas.find(area => area.id === id).label;

  const coverVisual = visual => {
    const base = { ...visual, example_label: labels.example_screen };
    if (visual.kind !== 'store_grid') return base;
    const { pending_fractions, ...rest } = base;
    return { ...rest, title: exampleText(visual.title, 'cover.visual.title'), note: exampleText(visual.note, 'cover.visual.note'), total: example.total, displayed: Math.min(example.total, GRID_DISPLAY_LIMIT), pending: example.pending.filter(n => n <= GRID_DISPLAY_LIMIT), pending_count: example.pending.length };
  };
  const screen = value => ({
    context: exampleText(value.context, 'workflow.screen.context'),
    title: exampleText(value.title, 'workflow.screen.title'),
    subtitle: exampleText(value.subtitle, 'workflow.screen.subtitle'),
    freshness: value.freshness,
    stats: value.stats.map(stat => ({ label: stat.label, value: exampleText(stat.value, 'workflow.screen.stats'), ...(stat.tone ? { tone: stat.tone } : {}), ...(stat.chip ? { chip: stat.chip } : {}) })),
    columns: value.columns,
    rows: value.rows,
    note: value.note,
    evidence: exampleText(value.evidence, 'workflow.screen.evidence'),
    action: exampleText(value.action, 'workflow.screen.action'),
  });
  const timeline = heroBooklet.pain.timeline.map((step, index) => {
    const count = text(step.count, `pain.timeline.${index}.count`);
    return {
      when: step.when,
      who: adjustable(`pain.timeline.${index}.who`, step.who),
      what: adjustable(`pain.timeline.${index}.what`, step.what),
      count,
      unit: step.unit,
      count_label: step.count_label,
      ...(step.tone ? { tone: step.tone } : {}),
      ...(step.dots ? { dots: Math.min(Number(count) || 0, 64) } : {}),
    };
  });
  const weeks = pilot.duration.prepare_weeks + pilot.duration.run_weeks;
  const costLabel = pilot.cost.franchisee_burden_roles.includes(role) ? `${template.labels.scope_cost} · ${pilot.cost.franchisee_burden}` : template.labels.scope_cost;
  const features = [...new Set([hero, ...supporting].flatMap(card => card.features))];
  const plannedFeatures = features.filter(id => usable.features.find(feature => feature.id === id)?.status === 'planned');

  const pages = [
    {
      number: 1, archetype: 'cover',
      section: text(template.sections.cover, 'cover.section'),
      badge: text(template.badges[role], 'cover.badge'),
      headline: headline('cover', heroBooklet.cover.headline),
      emphasis: text(heroBooklet.cover.emphasis, 'cover.emphasis'),
      emphasis_tone: heroBooklet.cover.emphasis_tone,
      support: adjustable('cover.support', heroBooklet.cover.support),
      visual: coverVisual(heroBooklet.cover.visual),
      toc: template.toc.map((title, index) => ({ n: two(index + 1), t: title })),
      footer,
    },
    {
      number: 2, archetype: 'pain_scene',
      section: template.pain_section_prefix + heroBooklet.pain.section,
      headline: headline('pain', heroBooklet.pain.headline),
      emphasis: text(heroBooklet.pain.emphasis, 'pain.emphasis'),
      emphasis_tone: heroBooklet.pain.emphasis_tone,
      example_note: heroBooklet.pain.example_note,
      timeline,
      consequence_title: template.labels.consequence_title,
      consequences: heroBooklet.pain.consequences,
      cause_title: template.labels.cause_title,
      cause: heroBooklet.pain.cause,
      cause_places: heroBooklet.pain.cause_places,
      footer,
    },
    {
      number: 3, archetype: 'workflow_change',
      section: template.sections.workflow,
      headline: headline('workflow', heroBooklet.workflow.headline),
      emphasis: text(heroBooklet.workflow.emphasis, 'workflow.emphasis'),
      emphasis_tone: heroBooklet.workflow.emphasis_tone,
      before_label: template.labels.before_label,
      before: heroBooklet.workflow.before,
      after_label: text(template.labels.after_label, 'workflow.after_label'),
      after: heroBooklet.workflow.after,
      example_label: labels.example_screen,
      screen: screen(heroBooklet.workflow.screen),
      roles: heroBooklet.workflow.roles,
      footer,
    },
    {
      number: 4, archetype: 'more_solutions',
      section: template.sections.more_solutions,
      headline: text(template.headlines.more_solutions, 'more.headline'),
      emphasis: template.headlines.more_solutions_emphasis,
      emphasis_tone: 'action',
      row_labels: template.labels.row_labels,
      cards: supporting.map((card, index) => ({
        card_id: card.id,
        area: areaLabel(card.area),
        title: card.title,
        mini: { ...supportingBooklets[index].supporting.mini, example_label: labels.example_short },
        scene: supportingBooklets[index].supporting.scene,
        change: supportingBooklets[index].supporting.change,
        result: supportingBooklets[index].supporting.result,
      })),
      loop_label: text(template.labels.loop_label, 'more.loop_label'),
      loop: template.labels.loop_steps,
      loop_rows: [{ ...heroBooklet.loop_row, hero: true }, ...supportingBooklets.map(item => ({ ...item.loop_row, hero: false }))],
      footer,
    },
    {
      number: 5, archetype: 'results',
      section: template.sections.results,
      headline: text(template.headlines.results, 'results.headline'),
      emphasis: template.headlines.results_emphasis,
      emphasis_tone: 'action',
      timeline: [
        { name: template.labels.phase_prepare, duration: `${pilot.duration.prepare_weeks}${template.labels.week_label}`, weeks: pilot.duration.prepare_weeks, note: heroBooklet.results.prepare_note },
        { name: template.labels.phase_run, duration: `${pilot.duration.run_weeks}${template.labels.week_label}`, weeks: pilot.duration.run_weeks, note: heroBooklet.results.run_note },
      ],
      week_label: template.labels.week_label,
      metric_labels: template.labels.metric_labels,
      metrics: heroBooklet.results.metrics.map((metric, index) => ({ title: metric.title, how: text(metric.how, `results.metrics.${index}.how`), record: metric.record })),
      baseline: text(heroBooklet.results.baseline, 'results.baseline'),
      report: {
        title: text(template.labels.report_title, 'results.report.title'),
        tag: template.labels.report_tag,
        columns: [template.labels.report_item_column, heroBooklet.results.baseline_name, text(template.labels.report_result_column, 'results.report.result_column')],
        placeholder: template.labels.report_placeholder,
      },
      footer,
    },
    {
      number: 6, archetype: 'pilot_start',
      section: template.sections.pilot,
      headline: text(template.headlines.pilot, 'pilot.headline'),
      emphasis: template.headlines.pilot_emphasis,
      emphasis_tone: 'action',
      scope: [
        { label: template.labels.scope_stores, value: `${scopeStores}곳` },
        { label: template.labels.scope_duration, value: `${weeks}${template.labels.week_label}` },
        { label: heroBooklet.pilot.scope_item.label, value: heroBooklet.pilot.scope_item.value },
        { label: costLabel, value: pilot.cost.value },
      ],
      phases: [
        { name: template.labels.phase_prepare, duration: `${pilot.duration.prepare_weeks}${template.labels.week_label}`, weight: pilot.duration.prepare_weeks, items: heroBooklet.pilot.prepare.map((item, index) => text(item, `pilot.prepare.${index}`)) },
        { name: template.labels.phase_run, duration: `${pilot.duration.run_weeks}${template.labels.week_label}`, weight: pilot.duration.run_weeks, items: [...heroBooklet.pilot.run.map((item, index) => text(item, `pilot.run.${index}`)), ...template.phases.run_common] },
        { name: template.labels.phase_report, duration: template.labels.phase_report_duration, weight: 1.5, items: template.phases.report },
      ],
      faq_title: template.labels.faq_title,
      faq: heroBooklet.pilot.faq.map((item, index) => ({ topic: item.topic, q: item.q, a: text(item.a, `pilot.faq.${index}.a`) })),
      cta: text(heroBooklet.pilot.cta, 'pilot.cta'),
      cta_support: template.labels.cta_support,
      demo_label: template.labels.demo_label,
      demo_link: demoLink ?? template.placeholders.demo_link,
      qr_label: template.labels.qr_label,
      footer: text(template.last_footer, 'pilot.footer'),
    },
  ];

  // Facts cited by slots or adjustments travel with the IR so reviewers can see them.
  const cited = new Set([...usedSlots.values()].flatMap(slot => slot.evidence_ids).concat([...adjusted.values()].flatMap(item => item.evidence_ids)));
  return {
    schema: BOOKLET_IR_SCHEMA,
    master: { content_hash: master.content_hash, versions: master.versions, mode },
    company: {
      name: company.name,
      is_fictional: Boolean(company.is_fictional),
      ...(company.is_fictional ? { fictional_label: labels.fictional_company } : {}),
      industry_id: company.industry_id,
      subsegment_id: company.subsegment_id ?? null,
      entity_role: role,
      size_band: company.size_band,
      store_count: Number.isInteger(storeCount) ? storeCount : null,
      brand_color: company.brand_color ?? null,
    },
    sender: { company: system['발신 회사'], product: productName, contact: system['발신 연락처'] },
    cards: { hero: hero.id, supporting: supporting.map(card => card.id) },
    features_used: features,
    planned_feature_ids: plannedFeatures,
    slots: [...usedSlots.values()].sort((a, b) => a.key.localeCompare(b.key, 'en')),
    facts: facts.filter(fact => cited.has(fact.id)),
    scene_adjustments: [...adjusted.values()],
    pages,
  };
}
