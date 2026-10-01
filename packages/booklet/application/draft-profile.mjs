import { BookletError } from '../domain/errors.mjs';
import { PROFILE_SCHEMA, cardSubsegment } from '../domain/profile.mjs';

const COLOR = /^#[0-9a-fA-F]{6}$/;
const EVIDENCE_ID = /^F\d{1,3}$/;
const SLOT_FACT_KIND = { opening_hours: 'business_hours' };

export async function loadApprovedCard({ account, segment, plan, approved_card_ids }, { packs }) {
  const cardId = plan?.hero_card_id;
  const loaded = await packs.loadCard(cardId);
  const { pack, card } = loaded;
  if (card.id !== cardId) throw new BookletError('PLAN_CARD_MISMATCH', 'The plan hero card does not match the loaded card', { card_id: cardId });
  if (card.status !== 'approved') throw new BookletError('CARD_NOT_APPROVED', `Card ${card.id} is not approved`, { card_id: card.id });
  if (approved_card_ids && !approved_card_ids.includes(card.id)) throw new BookletError('CARD_NOT_CONFIGURED', `Card ${card.id} is not listed in the campaign's approved cards`, { card_id: card.id });
  if (account?.industry_id !== card.industry_id || pack.industry_id !== card.industry_id || segment?.industry_id !== card.industry_id || segment?.entity_role !== card.perspective || ![card.segment_id, ...(card.segment_variants ?? [])].map(cardSubsegment).includes(cardSubsegment(segment?.subsegment_id))) {
    throw new BookletError('CARD_SEGMENT_MISMATCH', `Card ${card.id} does not match the company's detailed industry and perspective`, { card_id: card.id, segment });
  }
  return loaded;
}

function chooseFact(facts, kind, valid = value => typeof value === 'string') {
  const counts = facts.filter(fact => fact.kind === kind && valid(fact.value));
  if (!counts.length) return null;
  const latest = counts.map(fact => fact.as_of_date ?? fact.collected_at?.slice(0, 10) ?? '').sort().at(-1);
  const current = counts.filter(fact => (fact.as_of_date ?? fact.collected_at?.slice(0, 10) ?? '') === latest);
  return new Set(current.map(fact => fact.value)).size === 1 ? current[0] : null;
}

// Ports: packs.loadCard(cardId). A draft only suggests values already linked to recorded facts.
export async function draftProfile({ account, segment, facts = [], plan, approved_card_ids }, { packs }) {
  const { card } = await loadApprovedCard({ account, segment, plan, approved_card_ids }, { packs });

  const recorded = facts.filter(fact => EVIDENCE_ID.test(fact?.id ?? '') && typeof fact.text === 'string' && fact.text.trim());
  const byId = new Map(recorded.map(fact => [fact.id, fact]));
  const values = {};
  const name = account.name;
  const nameEvidence = recorded.filter(fact => fact.value === name || fact.text.includes(name) || fact.quote?.includes(name));
  if (nameEvidence.length && card.slots?.brand) values.brand = { value: name, fact_ids: nameEvidence.map(fact => fact.id) };
  const count = chooseFact(recorded, 'store_count', Number.isInteger);
  if (count && card.slots?.site_total) values.site_total = { value: count.value, fact_ids: [count.id] };
  const menu = recorded.find(fact => fact.kind === 'recent_menu' && typeof fact.value === 'string');
  if (menu && card.slots?.recent_menu) values.recent_menu = { value: menu.value, fact_ids: [menu.id] };

  for (const slot of plan.slots ?? []) {
    if (!Object.hasOwn(card.slots ?? {}, slot.slot) || Object.hasOwn(values, slot.slot)) continue;
    if (!Array.isArray(slot.evidence_ids) || !slot.evidence_ids.length || !slot.evidence_ids.every(id => byId.has(id))) continue;
    const quoted = card.slots[slot.slot].needs_text ? slot.evidence_ids.map(id => byId.get(id)).find(fact => fact.value === slot.value || fact.text.includes(String(slot.value)) || fact.quote?.includes(String(slot.value)))?.text : undefined;
    const sentence = slot.text ?? quoted;
    values[slot.slot] = { value: slot.value, fact_ids: [...slot.evidence_ids], ...(sentence === undefined ? {} : { text: sentence }) };
  }
  for (const [key, spec] of Object.entries(card.slots ?? {})) {
    if (Object.hasOwn(values, key)) continue;
    const fact = chooseFact(recorded, SLOT_FACT_KIND[key] ?? key, spec.type === 'integer' ? Number.isInteger : undefined);
    if (fact && (!spec.needs_text || fact.text.length <= 200)) values[key] = { value: fact.value, fact_ids: [fact.id], ...(spec.needs_text ? { text: fact.text } : {}) };
  }

  const brandColorCandidates = recorded.filter(fact => fact.kind === 'brand_color' && COLOR.test(fact.value ?? '')).map(fact => ({ fact_id: fact.id, hex: fact.value.toLowerCase(), where: fact.text }));
  const profile = {
    schema: PROFILE_SCHEMA,
    is_fictional: Boolean(account.is_fictional),
    values,
    facts: structuredClone(recorded),
    ...(brandColorCandidates.length === 1 ? { brand_design: { colors: [{ hex: brandColorCandidates[0].hex, role: 'primary', fact_ids: [brandColorCandidates[0].fact_id], where: brandColorCandidates[0].where }] } } : {}),
  };
  const missing = Object.entries(card.slots ?? {}).filter(([key]) => !Object.hasOwn(values, key)).map(([slot, spec]) => ({
    slot, label: spec.label ?? slot, required: Boolean(spec.required),
    candidate_fact_ids: recorded.filter(fact => (slot === 'site_total' && fact.kind === 'store_count') || fact.kind === (SLOT_FACT_KIND[slot] ?? slot) || (slot === 'brand' && nameEvidence.includes(fact))).map(fact => fact.id),
  }));
  return {
    card_id: card.id,
    card_version: card.version,
    profile,
    missing,
    available_evidence: recorded.map(({ id, kind, text, value, source_url }) => ({ id, kind, text, ...(value === undefined ? {} : { value }), ...(source_url === undefined ? {} : { source_url }) })),
    brand_color_candidates: brandColorCandidates,
    brand_roles_required: brandColorCandidates.length >= 2,
  };
}
