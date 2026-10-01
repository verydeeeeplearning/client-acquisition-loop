// Campaign-level reads and the improvement inbox for Hermes (system design v0.7, 8.1
// and 11). Neither function changes master content, limits or send eligibility.
import { id, iso, requireValue, hash } from '../core/util.mjs';
import { paused } from '../core/store.mjs';
import { calibrationCounts } from '../core/calibration.mjs';
import { campaignMetrics } from '../core/metrics.mjs';
import { validate, types } from '../master/schema.mjs';
import { CARD_ID } from '../booklet/domain/card-draft.mjs';
import { cardSubsegment } from '../booklet/domain/profile.mjs';

const { string, text, array, object, optional, oneOf, integer } = types;
export const PROPOSAL_SOURCES = Object.freeze(['prospect-research', 'opportunity-match', 'brand-kit', 'booklet-build', 'booklet-review', 'outreach-plan', 'reply-triage', 'campaign-learn']);
const MAX_OPEN_PROPOSALS = 50;
const proposalShape = object({
  source: oneOf(...PROPOSAL_SOURCES),
  card_id: optional(string({ pattern: CARD_ID })),
  card_ref: optional(object({ release_id: text(100), card_version: integer({ min: 1 }), pack_content_hash: string({ pattern: /^[a-f0-9]{64}$/ }) })),
  segment: optional(object({ industry_id: text(40), entity_role: optional(oneOf('independent_business', 'franchise_headquarters', 'franchisee')), size_band: optional(text(4)), subsegment_id: optional(text(40)) })),
  proposal: object({ summary: text(200), change: text(1000), reason: text(1000) }),
  evidence: array(object({ kind: oneOf('metric', 'review', 'reply', 'fact'), ref: text(200), note: optional(text(300)) }), { min: 1, max: 10 }),
});

// Records a proposal in the inbox only. The user decides whether master content changes.
export async function recordProposal(db, { campaignId, master, cards, now = new Date(), proposal }) {
  const problems = validate(proposalShape, proposal, 'proposal');
  if (problems.length) throw Object.assign(new Error(`The improvement proposal is invalid: ${problems.slice(0, 3).map(problem => `${problem.path} ${problem.message}`).join('; ')}`), { code: 'INVALID_PROPOSAL', details: problems });
  requireValue(!proposal.card_ref || proposal.card_id, 'A card reference requires card_id', 'INVALID_PROPOSAL');
  let cardRef;
  if (proposal.card_id) {
    const matches = (cards ?? master.cards).filter(card => card.id === proposal.card_id);
    requireValue(matches.length > 0, `Unknown card ${proposal.card_id}`, 'UNKNOWN_CARD');
    if (cards) {
      const referenced = proposal.card_ref ? matches.filter(card => hash(card.card_ref) === hash(proposal.card_ref)) : matches;
      requireValue(referenced.length > 0, 'The card reference was not used by this campaign', 'CARD_REFERENCE_INVALID');
      requireValue(referenced.length === 1, 'Specify card_ref for an ambiguous card version', 'CARD_REFERENCE_REQUIRED');
      const card = referenced[0], segment = proposal.segment;
      requireValue(!segment || segment.industry_id === card.industry_id && (!segment.entity_role || segment.entity_role === card.perspective) && (!segment.subsegment_id || [card.segment_id, ...(card.segment_variants ?? [])].map(cardSubsegment).includes(cardSubsegment(segment.subsegment_id))), 'The proposal segment differs from its card', 'CARD_REFERENCE_INVALID');
      requireValue(!segment?.size_band || master.segments.size_bands.items.some(band => band.id === segment.size_band && band.roles.includes(card.perspective)), 'The proposal size band differs from its card role', 'CARD_REFERENCE_INVALID');
      cardRef = card.card_ref;
    } else requireValue(!proposal.card_ref, 'Legacy cards do not have a pack reference', 'CARD_REFERENCE_INVALID');
  }
  const content = { ...proposal.proposal, ...(cardRef ? { card_ref: cardRef } : {}) };
  return db.transaction(async tx => {
    await tx.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE', [campaignId]);
    const open = Number((await tx.query("SELECT count(*)::integer n FROM improvement_proposals WHERE campaign_id=$1 AND status='open'", [campaignId])).rows[0].n);
    const existing = (await tx.query('SELECT id,status FROM improvement_proposals WHERE campaign_id=$1 AND source=$2 AND card_id IS NOT DISTINCT FROM $3 AND segment IS NOT DISTINCT FROM $4::jsonb AND proposal=$5::jsonb AND evidence=$6::jsonb ORDER BY created_at LIMIT 1', [campaignId, proposal.source, proposal.card_id ?? null, proposal.segment ?? null, content, JSON.stringify(proposal.evidence)])).rows[0];
    if (existing) return { proposal_id: existing.id, status: existing.status, open_proposals: open, reused: true, ...(cardRef ? { card_ref: cardRef } : {}) };
    requireValue(open < MAX_OPEN_PROPOSALS, `The inbox already holds ${open} open proposals; review them first`, 'PROPOSAL_LIMIT');
    const proposalId = id('proposal-');
    await tx.query('INSERT INTO improvement_proposals(id,campaign_id,source,card_id,segment,proposal,evidence,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [proposalId, campaignId, proposal.source, proposal.card_id ?? null, proposal.segment ?? null, content, JSON.stringify(proposal.evidence), iso(now)]);
    return { proposal_id: proposalId, status: 'open', open_proposals: open + 1, ...(cardRef ? { card_ref: cardRef } : {}) };
  });
}

// Batch progress for one campaign: members by status, contract 3 stages, companies
// waiting for review, recent replies, hero cards in use, results by card, segment and
// planned feature, and the initial user check with the user's rejection reasons.
export async function campaignStatus(db, { campaignId, mode, batchId = null, config = null }) {
  const batches = (await db.query('SELECT id,period_start,status,created_at FROM batches WHERE campaign_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY created_at DESC LIMIT 5', [campaignId, batchId])).rows;
  const ids = batches.map(batch => batch.id);
  const preparationReadiness = ids.length ? (await db.query('SELECT value FROM controls WHERE key=ANY($1) ORDER BY key', [ids.map(id => 'prep-readiness:' + id)])).rows.map(row => row.value) : [];
  const members = ids.length ? (await db.query('SELECT batch_id,status,count(*)::integer n FROM members WHERE batch_id=ANY($1) GROUP BY batch_id,status', [ids])).rows : [];
  const stages = ids.length ? (await db.query("SELECT stage,executor,status,count(*)::integer n FROM jobs WHERE batch_id=ANY($1) AND contract_version='3' GROUP BY stage,executor,status ORDER BY stage,status", [ids])).rows : [];
  const held = ids.length ? (await db.query("SELECT m.id member_id,a.name account_name,m.stage,m.reason FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.batch_id=ANY($1) AND m.status='held' ORDER BY m.id LIMIT 20", [ids])).rows : [];
  const heroes = ids.length ? (await db.query("SELECT booklet_plan->>'hero_card_id' card_id,status,count(*)::integer n FROM members WHERE batch_id=ANY($1) AND booklet_plan IS NOT NULL GROUP BY 1,2 ORDER BY 1,2", [ids])).rows : [];
  const replies = (await db.query("SELECT o.account_id,a.name account_name,o.status,o.note,o.occurred_at FROM outcomes o JOIN accounts a ON a.id=o.account_id JOIN batches b ON b.id=o.batch_id WHERE b.campaign_id=$1 AND o.actor='reply-classifier' ORDER BY o.occurred_at DESC LIMIT 20", [campaignId])).rows;
  const proposals = Number((await db.query("SELECT count(*)::integer n FROM improvement_proposals WHERE campaign_id=$1 AND status='open'", [campaignId])).rows[0].n);
  const rejections = (await db.query("SELECT a.name account_name,m.booklet_plan->>'hero_card_id' card_id,m.reason FROM members m JOIN accounts a ON a.id=m.account_id JOIN batches b ON b.id=m.batch_id WHERE b.campaign_id=$1 AND m.status='cancelled' AND m.reason LIKE 'USER_REJECTED:%' ORDER BY m.id DESC LIMIT 20", [campaignId])).rows;
  return {
    campaign_id: campaignId,
    mode,
    paused: await paused(db, campaignId),
    batches: batches.map(batch => ({ id: batch.id, period_start: iso(batch.period_start), status: batch.status, members: Object.fromEntries(members.filter(row => row.batch_id === batch.id).map(row => [row.status, row.n])) })),
    stages: stages.map(row => ({ stage: row.stage, executor: row.executor, status: row.status, count: row.n })),
    preparation_readiness: preparationReadiness,
    waiting_for_review: held.map(row => ({ member_id: row.member_id, account_name: row.account_name, stage: row.stage, reason: row.reason })),
    hero_cards: heroes.map(row => ({ card_id: row.card_id, status: row.status, count: row.n })),
    recent_replies: replies.map(row => ({ account_id: row.account_id, account_name: row.account_name, classification: row.status, excerpt: [...String(row.note ?? '')].slice(0, 500).join(''), occurred_at: iso(row.occurred_at) })),
    open_proposals: proposals,
    metrics: await campaignMetrics(db, { campaignId }),
    ...(config ? { user_check: await calibrationCounts(db, config) } : {}),
    user_rejections: rejections.map(row => ({ account_name: row.account_name, card_id: row.card_id, reason: row.reason.replace(/^USER_REJECTED: /, '') })),
  };
}
