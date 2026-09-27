// Segment classification (system design v0.7, section 5.2). Hermes proposes a
// subsegment; the role and size band follow the rules in master/segments.yaml.
import { requireValue } from '../core/util.mjs';

const reject = (code, message) => { throw Object.assign(new Error(message), { code }); };
const basisDate = fact => fact.as_of_date ?? String(fact.collected_at ?? '').slice(0, 10);

// Role rules: a registered disclosure document makes a headquarters, a franchise fact
// without one makes a franchisee, and a confirmed absence without a franchise fact
// makes an independent business. Conflicts and missing facts wait for review.
function role(facts) {
  const disclosed = facts.filter(fact => fact.kind === 'franchise_disclosure');
  const absent = facts.filter(fact => fact.kind === 'franchise_disclosure_absent');
  const franchise = facts.filter(fact => fact.kind === 'franchisee_of');
  if (disclosed.length && absent.length) return { hold: { code: 'ROLE_CONFLICT', message: 'Disclosure registration and confirmed absence are both recorded' } };
  if (disclosed.length) return { id: 'franchise_headquarters', evidence: disclosed };
  if (franchise.length) return { id: 'franchisee', evidence: franchise };
  if (absent.length) return { id: 'independent_business', evidence: absent };
  return { hold: { code: 'ROLE_UNDETERMINED', message: 'No disclosure or franchise fact decides the role' } };
}

// Store count: the fact with the latest basis date; different values on that date leave
// the count unknown.
function storeCount(facts) {
  const counts = facts.filter(fact => fact.kind === 'store_count' && Number.isInteger(fact.value));
  if (!counts.length) return { count: null, evidence: [] };
  const latest = counts.map(basisDate).sort().at(-1);
  const current = counts.filter(fact => basisDate(fact) === latest);
  const values = new Set(current.map(fact => fact.value));
  return values.size === 1 ? { count: current[0].value, evidence: current } : { count: null, evidence: [], conflict: true };
}

function sizeBand(segments, roleId, count) {
  if (count === null) return { id: 'U' };
  const band = segments.size_bands.items.find(item => item.roles.includes(roleId) && Number.isInteger(item.min) && count >= item.min && count <= item.max);
  return band ? { id: band.id } : { hold: { code: 'SIZE_OUT_OF_RANGE', message: `${count} stores is outside the size bands for ${roleId}` } };
}

function subsegment(industry, facts, proposed) {
  const byId = new Map(industry.subsegments.flatMap(item => [[item.id, item.id], ...(item.aliases ?? []).map(alias => [alias, item.id])]));
  let chosen = null;
  if (proposed !== null && proposed !== undefined && proposed !== 'unknown') {
    chosen = byId.get(proposed);
    if (!chosen) reject('INVALID_SUBSEGMENT', `Unknown subsegment ${proposed} for ${industry.id}`);
  }
  const fromCategories = [...new Set(facts.filter(fact => fact.kind === 'ftc_category').flatMap(fact => industry.subsegments.filter(item => item.ftc_categories.includes(String(fact.value ?? fact.text))).map(item => item.id)))];
  if (chosen && fromCategories.length && !fromCategories.includes(chosen)) reject('SUBSEGMENT_CONFLICT', `Proposed ${chosen} conflicts with the disclosure category ${fromCategories.join(', ')}`);
  return chosen ?? (fromCategories.length === 1 ? fromCategories[0] : null);
}

// Returns {segment, evidence_ids, hold}. `hold` means the company waits for user review.
export function classifySegment({ master, industryId, facts = [], subsegmentId = null }) {
  const segments = master.segments;
  const industry = segments.industries.items.find(item => item.id === industryId);
  requireValue(industry, `Unknown industry ${industryId}`, 'UNKNOWN_INDUSTRY');
  const subsegmentIdResolved = subsegment(industry, facts, subsegmentId);
  const decided = role(facts);
  const count = storeCount(facts);
  const band = decided.id ? sizeBand(segments, decided.id, count.count) : {};
  const evidence = [...(decided.evidence ?? []), ...count.evidence].map(fact => fact.id);
  return {
    segment: { industry_id: industryId, subsegment_id: subsegmentIdResolved, entity_role: decided.id ?? null, size_band: band.id ?? null, store_count: count.count },
    evidence_ids: [...new Set(evidence)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    hold: decided.hold ?? band.hold ?? null,
  };
}
