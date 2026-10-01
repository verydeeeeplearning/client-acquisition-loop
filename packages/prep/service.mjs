// Preparation service for work contract 3 (system design v0.7, sections 6 and 8.1).
// The MCP tools (executor 'hermes') and the fixture executor in the worker (executor
// 'worker') call the same stage functions, so fixture runs face the checks Hermes faces.
// Every write verifies the claim (job owner, fence and lease) in the transaction that
// writes it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { id, iso, hash, hours, requireValue } from '../core/util.mjs';
import { lockWorkClaim, paused, completeJob, holdJob, HERMES_STAGES } from '../core/store.mjs';
import { reserveBudgetIn, reserveBudget } from '../core/budget.mjs';
import { readiness } from '../core/config.mjs';
import { kstParts } from '../core/time.mjs';
import { loadMaster } from '../master/index.mjs';
import { validate, types } from '../master/schema.mjs';
import { composeBookletIr } from '../booklet/compose.mjs';
import { ADJUSTABLE_TARGETS } from '../booklet/ir.mjs';
import { checkBookletIr, textIssues, reviewCriteria } from '../booklet/checks.mjs';
import { renderBooklet } from '../booklet/render.mjs';
import { renderCatalogue } from '../booklet/catalogue.mjs';
import { demoModel, checkDemo, demoHtml } from '../booklet/demo.mjs';
import { analyzeCustomer } from '../orchard/index.mjs';
import { classifySegment } from './classify.mjs';
import { createBookletService } from '../booklet/infrastructure/booklet-service.mjs';
import { profileDifference } from '../booklet/domain/review-criteria.mjs';
import { createBookletFormatHandlers } from './booklet-formats.mjs';
import { loadFixedProductBrochure } from '../booklet/product-brochure/render.mjs';

const { string, text, integer, number, boolean, array, object, optional, anyOf, oneOf } = types;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const CLAIM_ID = /^claim-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEFAULT_LEASE_SECONDS = 1800;
const LENSES = ['industry', 'concept', 'customer', 'image'];
// The customer pack: booklet PDF and pages, the scene demo, the role catalogue and any
// registered screen recapture the demo shows.
const PUBLISHED_KINDS = ['booklet_pdf', 'booklet_page', 'demo_html', 'screen_asset', 'catalogue_pdf', 'catalogue_html'];
const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
// Analysis outcomes that cannot be retried by calling again: the company waits for review.
const ORCHARD_HOLDS = ['ORCHARD_PLAN_INVALID', 'ORCHARD_CALL_UNRESOLVED', 'ORCHARD_INPUT_CHANGED', 'ORCHARD_REPOSITORY_CHANGED', 'ORCHARD_ARTIFACT_CHANGED', 'ORCHARD_EVIDENCE_CHANGED', 'NO_ALLOWED_CARDS'];

const invalid = (code, message, details) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });
const summary = problems => problems.slice(0, 3).map(problem => `${problem.code} ${problem.path ?? ''} ${problem.message ?? ''}`.trim()).join('; ');
const lens = object({ verdict: oneOf('pass', 'repair', 'hold'), notes: array(text(300), { max: 10 }) });
const reviewShape = object({ booklet_version: integer({ min: 1 }), verdict: oneOf('pass', 'repair', 'hold'), lenses: object(Object.fromEntries(LENSES.map(name => [name, lens]))), instructions: array(text(300), { max: 10 }) });
const conceptRecheckShape = object({ booklet_version: integer({ min: 1 }), verdict: oneOf('pass', 'repair', 'hold'), lenses: object({ concept: lens }), instructions: array(text(300), { max: 10 }) });
const draftShape = object({ subject: text(60), summary: array(text(90), { min: 3, max: 3 }), pilot_line: text(120), call_to_action: text(30), followup_subject: text(60), followup_opening: text(160) });
const factShape = kinds => object({
  id: string({ pattern: /^F\d{1,3}$/ }),
  kind: oneOf(...kinds),
  text: text(300),
  value: optional(anyOf(text(120), number(), boolean())),
  source_url: string({ min: 1, max: 500, pattern: /^https?:\/\/[^\s]+$/ }),
  quote: text(400),
  collected_at: string({ pattern: ISO_TIME }),
  as_of_date: optional(string({ pattern: /^\d{4}-\d{2}-\d{2}$/ })),
  synthetic: optional(boolean()),
});

// Kind rules from master/segments.yaml: counts are integers, colours are #RRGGBB and
// observations carry no value. Collection times cannot lie in the future.
function factValueIssues(fact, kinds, at, now) {
  const kind = kinds.find(item => item.id === fact.kind);
  const issues = [];
  const add = (field, message) => issues.push({ code: 'SCHEMA', path: `${at}.${field}`, message });
  if (kind.value === 'integer' && !(Number.isInteger(fact.value) && fact.value >= 0)) add('value', `${fact.kind} needs a non-negative integer value`);
  if (kind.value === 'color' && !/^#[0-9A-Fa-f]{6}$/.test(String(fact.value ?? ''))) add('value', `${fact.kind} needs a #RRGGBB value`);
  if (kind.value === 'text' && fact.value !== undefined && typeof fact.value !== 'string') add('value', `${fact.kind} takes a text value`);
  if (kind.value === 'none' && fact.value !== undefined) add('value', `${fact.kind} carries no value`);
  if (new Date(fact.collected_at) > now) add('collected_at', 'must not be in the future');
  if (fact.as_of_date && fact.as_of_date > iso(now).slice(0, 10)) add('as_of_date', 'must not be in the future');
  return issues;
}

// campaignId and mode limit nextWork to one campaign, like the worker's claimJob.
export function createPrepService({ db, dataDir, env = {}, clock = () => new Date(), executor = 'hermes', master = null, masterDirectory, renderer = renderBooklet, catalogueRenderer = renderCatalogue, productDetailRenderer = null, sixPage = createBookletService({ dataDir, env, clock }), orchard = {}, limit = action => action(), campaignId = null, mode = null, proposalFormat = null }) {
  requireValue(['hermes', 'worker'].includes(executor), 'Unknown preparation executor', 'INVALID_INPUT');
  const now = () => new Date(clock());
  const loadedMaster = () => master ? Promise.resolve(master) : loadMaster(masterDirectory ? { directory: masterDirectory } : {});
  async function campaignCards(config, { historical = false } = {}) {
    const product = (await db.query("SELECT data FROM releases WHERE id=$1 AND kind='product'", [config.releases.product_release_id])).rows[0]?.data;
    requireValue(product, 'The campaign product release is unavailable', 'RELEASE_MISSING');
    if (historical && !product.master?.pack_inputs?.length) return [];
    if (!historical) await sixPage.verifyFrozen(product);
    const configured = config.booklet?.approved_cards;
    const cards = await sixPage.approvedCards({ product, industryIds: config.audience.industry_ids, ...(configured ? { approvedCardIds: config.audience.industry_ids.flatMap(industry => configured[industry] ?? []) } : {}) });
    return cards.map(card => ({ ...card, card_ref: { release_id: product.id, card_version: card.version, pack_content_hash: product.master?.pack_content_hash ?? null } }));
  }
  async function proposalCards(config) {
    const batches = (await db.query("SELECT DISTINCT b.config FROM batches b WHERE b.campaign_id=$1 AND b.config->>'mode'=$2 AND b.config->'releases'->>'proposal_format'='booklet-6p'", [config.campaign_id, config.mode])).rows;
    const contexts = [...batches.map(row => row.config), config];
    const cards = new Map();
    for (const context of contexts) for (const card of await campaignCards(context, { historical: true })) cards.set(hash([card.id, card.card_ref]), card);
    return [...cards.values()];
  }
  const lostCode = executor === 'worker' ? 'FENCE_LOST' : 'CLAIM_INVALID';
  const leaseSeconds = config => config.runtime?.hermes_claim_lease_seconds ?? DEFAULT_LEASE_SECONDS;
  const budgetScopes = job => [
    { id: 'account:' + job.batch_id + ':' + job.member_id, limit: job.config.budgets.max_account_ai_spend },
    { id: 'batch:' + job.batch_id, limit: job.config.budgets.max_batch_ai_spend },
    { id: 'month:' + kstParts(now()).date.slice(0, 7), limit: job.config.budgets.max_monthly_variable_spend },
  ];

  // Claims ---------------------------------------------------------------------------
  // A claim is the job owner value. Issuing one reserves the Hermes stage budget, because
  // Hermes reports no usage the app could settle (plan 5.4).
  async function claimIn(tx, job) {
    const amount = job.config.budgets?.hermes_stage_reservation ?? 0;
    const claimId = id('claim-');
    if (amount > 0) {
      const reserved = await reserveBudgetIn(tx, 'claim:' + claimId, budgetScopes(job), amount);
      if (reserved.exhausted) return { exhausted: reserved.exhausted };
    }
    const claimed = (await tx.query("UPDATE jobs SET status='running',owner=$2,fence=fence+1,attempts=attempts+1,lease_until=$3 WHERE id=$1 AND status IN ('queued','retry_wait') RETURNING *", [job.id, claimId, hours(now(), leaseSeconds(job.config) / 3600)])).rows[0];
    requireValue(claimed, 'The job changed while it was claimed', 'CLAIM_INVALID');
    const account = (await tx.query('SELECT snapshot FROM members WHERE id=$1', [job.member_id])).rows[0].snapshot.account;
    return { claim: { claim_id: claimId, stage: claimed.stage, job_id: claimed.id, member_id: claimed.member_id, batch_id: claimed.batch_id, lease_until: iso(claimed.lease_until), account: { id: account.id, name: account.name, website: account.website, industry_id: account.industry_id } } };
  }

  async function nextWork({ stage = null, limit: count = 1 } = {}) {
    requireValue(executor === 'hermes', 'Only Hermes claims work through nextWork', 'INVALID_INPUT');
    requireValue(stage === null || HERMES_STAGES.includes(stage), `Unknown preparation stage ${stage}`, 'INVALID_INPUT');
    requireValue(Number.isInteger(count) && count >= 1 && count <= 10, 'limit must be between 1 and 10', 'INVALID_INPUT');
    // File/asset checks stay outside the global claim lock. Only verified job identities enter the transaction.
    const candidates = (await db.query(`SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id
      WHERE j.executor='hermes' AND j.contract_version='3' AND j.status IN ('queued','retry_wait') AND j.run_after<=$1 AND j.expires_at>$1
      AND ($2::text IS NULL OR j.stage=$2) AND ($4::text IS NULL OR b.campaign_id=$4) AND ($5::text IS NULL OR b.config->>'mode'=$5)
      AND ($6::text IS NULL OR b.config->'releases'->>'proposal_format'=$6)
      ORDER BY j.run_after,j.id LIMIT $3`, [iso(now()), stage, count * 5, campaignId, mode, proposalFormat])).rows;
    const eligible = new Map(), notReady = new Set(), observations = new Map();
    for (const job of candidates) {
      if (await paused(db, job.config.campaign_id)) continue;
      const observation = observations.get(job.batch_id) ?? { batch_id: job.batch_id, campaign_id: job.config.campaign_id, mode: job.config.mode, config_hash: hash(job.config), release_id: job.config.releases.product_release_id, checked_at: iso(now()), not_ready: [] };
      observations.set(job.batch_id, observation);
      try {
        const ctx = await context(job);
        const ready = readiness(job.config, env, { release: ctx.product, now: now() });
        if (!ready.ready) { ready.issues.forEach(issue => { notReady.add(issue); if (!observation.not_ready.includes(issue)) observation.not_ready.push(issue); }); continue; }
        eligible.set(job.id, hash([job.config, job.stage, job.member_id, job.fence]));
      } catch (error) {
        if (!['MASTER_CHANGED', 'RELEASE_MISSING', 'PACK_RELEASE_INVALID', 'PACK_RELEASE_CHANGED', 'MATERIAL_RELEASE_MISMATCH', 'SCHEMA_UPGRADE_REQUIRED', 'PRODUCT_BROCHURE_REQUIRED', 'PRODUCT_BROCHURE_INVALID', 'PRODUCT_BROCHURE_STALE', 'PRODUCT_BROCHURE_VERSION_CHANGED', 'PRODUCT_BROCHURE_MISSING', 'ARTIFACT_CHANGED'].includes(error.code)) throw error;
        const issue = `${error.code}: ${error.message}`;
        notReady.add(issue);
        if (!observation.not_ready.includes(issue)) observation.not_ready.push(issue);
      }
    }
    for (const observation of observations.values()) await db.query(`INSERT INTO controls(key,value,updated_at) VALUES($1,$2,$3)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,generation=controls.generation+1
      WHERE controls.value IS DISTINCT FROM excluded.value`, ['prep-readiness:' + observation.batch_id, observation, observation.checked_at]);
    return db.transaction(async tx => {
      await lockWorkClaim(tx);
      const due = (await tx.query(`SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id
        WHERE j.executor='hermes' AND j.contract_version='3' AND j.status IN ('queued','retry_wait') AND j.run_after<=$1 AND j.expires_at>$1
        AND ($2::text IS NULL OR j.stage=$2) AND ($4::text IS NULL OR b.campaign_id=$4) AND ($5::text IS NULL OR b.config->>'mode'=$5)
        AND ($6::text IS NULL OR b.config->'releases'->>'proposal_format'=$6)
        ORDER BY j.run_after,j.id FOR UPDATE OF j SKIP LOCKED LIMIT $3`, [iso(now()), stage, count * 5, campaignId, mode, proposalFormat])).rows;
      const claims = [];
      let exhausted = false;
      for (const job of due) {
        if (claims.length >= count) break;
        if (eligible.get(job.id) !== hash([job.config, job.stage, job.member_id, job.fence])) continue;
        if (await paused(tx, job.config.campaign_id)) continue;
        // The frozen batch configuration must still be ready, as the worker checks per job.
        const result = await claimIn(tx, job);
        if (result.exhausted) { exhausted = true; continue; }
        claims.push(result.claim);
      }
      return { claims, budget_exhausted: exhausted, ...(notReady.size ? { not_ready: [...notReady] } : {}) };
    });
  }

  // Finds the running job behind a claim and renews its lease. The worker passes its own
  // leased job instead of a claim ID.
  async function resolveJob(input, stage) {
    return db.transaction(async tx => {
      let job;
      if (executor === 'worker') {
        const given = input?.job;
        requireValue(given?.id && given.owner, 'The worker stage needs its job', 'INVALID_INPUT');
        job = (await tx.query('SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id WHERE j.id=$1 AND j.owner=$2 AND j.fence=$3 FOR UPDATE OF j', [given.id, given.owner, given.fence])).rows[0];
      } else {
        requireValue(typeof input?.claim_id === 'string' && CLAIM_ID.test(input.claim_id), 'A claim_id from cal_next_work is required', 'CLAIM_INVALID');
        job = (await tx.query('SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id WHERE j.owner=$1 FOR UPDATE OF j', [input.claim_id])).rows[0];
      }
      requireValue(job && job.status === 'running' && new Date(job.lease_until) > now() && job.executor === executor && job.contract_version === '3', 'The claim is unknown, finished or expired', lostCode);
      requireValue((!campaignId || job.config.campaign_id === campaignId) && (!mode || job.config.mode === mode) && (!proposalFormat || job.config.releases.proposal_format === proposalFormat), 'The claim belongs to another campaign, mode or format', 'CLAIM_SCOPE_MISMATCH');
      if (stage) requireValue(job.stage === stage, `The claim is for ${job.stage}, not ${stage}`, 'CLAIM_STAGE_MISMATCH');
      requireValue(!await paused(tx, job.config.campaign_id), 'The campaign is paused', 'PAUSED');
      if (executor === 'hermes') {
        job.lease_until = hours(now(), leaseSeconds(job.config) / 3600);
        await tx.query('UPDATE jobs SET lease_until=$2 WHERE id=$1', [job.id, job.lease_until]);
      }
      return job;
    });
  }

  // The batch froze a master release; the content loaded now must be that release.
  async function context(job) {
    const member = (await db.query('SELECT * FROM members WHERE id=$1', [job.member_id])).rows[0];
    const product = (await db.query("SELECT data FROM releases WHERE id=$1 AND kind='product'", [member.snapshot.product_id])).rows[0]?.data;
    requireValue(product, 'The frozen product release is unavailable', 'RELEASE_MISSING');
    const content = await loadedMaster();
    requireValue(product.master?.content_hash === content.content_hash, 'Master content changed after the batch froze its release', 'MASTER_CHANGED');
    let packSnapshot;
    if (job.config.releases.proposal_format === 'booklet-6p') {
      requireValue(product.id === job.config.releases.product_release_id && member.snapshot.material_id === product.material.id, 'Six-page product and material must belong to the same frozen release', 'MATERIAL_RELEASE_MISMATCH');
      const schema = (await db.query('SELECT max(version)::integer version FROM schema_migrations')).rows[0]?.version;
      requireValue(schema >= 6, 'Six-page preparation requires database migration 006', 'SCHEMA_UPGRADE_REQUIRED');
      packSnapshot = await sixPage.verifyFrozen(product);
      if (product.master.pack_inputs?.length) requireValue(job.config.booklet?.product_brochure_version && /^[a-f0-9]{64}$/.test(job.config.booklet.product_brochure_sha256 ?? ''), 'New six-page preparation requires the pinned ten-page product brochure', 'PRODUCT_BROCHURE_REQUIRED');
      if (job.config.booklet?.product_brochure_version) await (productDetailRenderer ?? loadFixedProductBrochure)({ version: job.config.booklet.product_brochure_version, pdfSha256: job.config.booklet.product_brochure_sha256, mode: job.config.mode, cacheDir: path.join(dataDir, 'product-guides') });
    }
    return { job, config: job.config, member, product, packSnapshot, master: content, account: member.snapshot.account };
  }

  async function checkpoint(job, write, { keep = true } = {}) {
    await context(job);
    return db.transaction(async tx => {
      await lockWorkClaim(tx);
      requireValue(!await paused(tx, job.config.campaign_id), 'The campaign is paused', 'PAUSED');
      const locked = (await tx.query("SELECT id FROM jobs WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$4 FOR UPDATE", [job.id, job.owner, job.fence, iso(now())])).rows[0];
      requireValue(locked, 'The stage checkpoint lost its claim', lostCode);
      const output = await write(tx);
      if (keep) await tx.query('UPDATE jobs SET output=$2 WHERE id=$1', [job.id, output]);
      return output;
    });
  }

  async function withLease(job, action) {
    if (executor !== 'hermes') return action();
    const active = await db.query("UPDATE jobs SET lease_until=$4 WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id", [job.id, job.owner, job.fence, hours(now(), leaseSeconds(job.config) / 3600), iso(now())]);
    requireValue(active.rows.length === 1, 'The tool lost its claim before the external operation', lostCode);
    requireValue(!await paused(db, job.config.campaign_id), 'The campaign is paused', 'PAUSED');
    const interval = Math.max(20, Math.min(job.config.runtime.heartbeat_seconds, leaseSeconds(job.config) / 3) * 1000);
    let stopped = false, failure, pending = Promise.resolve();
    const timer = setInterval(() => {
      if (stopped || failure) return;
      pending = pending.then(async () => {
        if (stopped || failure) return;
        requireValue(!await paused(db, job.config.campaign_id), 'The campaign paused during the tool call', 'PAUSED');
        const result = await db.query("UPDATE jobs SET lease_until=$4 WHERE id=$1 AND owner=$2 AND fence=$3 AND status='running' AND lease_until>$5 RETURNING id", [job.id, job.owner, job.fence, hours(now(), leaseSeconds(job.config) / 3600), iso(now())]);
        requireValue(result.rows.length === 1, 'The long-running tool lost its claim', lostCode);
      }).catch(error => { failure = error; });
    }, interval);
    timer.unref();
    try {
      const result = await action();
      await pending;
      if (failure) throw failure;
      return result;
    } finally { stopped = true; clearInterval(timer); await pending; }
  }

  // Completes the stage. Hermes gets a claim for the next stage when that stage is also
  // Hermes work; the worker completes its own job after the fixture executor returns.
  // claim_next=false leaves the next stage to another scheduled Skill run.
  async function finish(job, output, input = {}) {
    if (executor === 'worker') return { output, completed: false };
    const { next, job_id: nextJobId } = await completeJob(db, job, output, now());
    let nextClaim = null, exhausted = false;
    if (input.claim_next !== false && nextJobId && HERMES_STAGES.includes(next) && job.config.agents?.executor === 'hermes_mcp') {
      try { await context(job); }
      catch (error) { return { output, completed: true, next_stage: next, next_claim: null, not_ready: [`${error.code ?? 'READINESS_FAILED'}: ${error.message}`] }; }
      const result = await db.transaction(async tx => {
        await lockWorkClaim(tx);
        const row = (await tx.query("SELECT j.*,b.config FROM jobs j JOIN batches b ON b.id=j.batch_id WHERE j.id=$1 AND j.executor='hermes' FOR UPDATE OF j", [nextJobId])).rows[0];
        if (!row || !['queued', 'retry_wait'].includes(row.status) || await paused(tx, row.config.campaign_id)) return {};
        return claimIn(tx, row);
      });
      nextClaim = result.claim ?? null;
      exhausted = Boolean(result.exhausted);
    }
    return { output, completed: true, next_stage: next, next_claim: nextClaim, ...(exhausted ? { budget_exhausted: true } : {}) };
  }
  // Both paths leave the same member reason ("CODE: message"); the worker records it
  // through failJob, which never retries an error without `retryable`.
  async function hold(job, code, message) {
    if (executor === 'worker') throw invalid(code, `${code}: ${message}`);
    await holdJob(db, job, { code, message }, now());
    return { held: true, code, message };
  }

  const latestVersion = async (memberId, tx = db) => (await tx.query('SELECT * FROM booklet_versions WHERE member_id=$1 ORDER BY version DESC LIMIT 1', [memberId])).rows[0] ?? null;
  const reviewsOf = async memberId => (await db.query('SELECT * FROM booklet_reviews WHERE member_id=$1 ORDER BY iteration', [memberId])).rows;
  async function storeVersion(job, member, { ir, checks, profile = null, cardId = null }, input) {
    const irHash = hash(ir);
    const output = await checkpoint(job, async tx => {
      const version = ((await latestVersion(member.id, tx))?.version ?? 0) + 1;
      await tx.query('INSERT INTO booklet_versions(member_id,version,ir,ir_hash,checks,format,profile,card_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [member.id, version, ir, irHash, checks, job.config.releases.proposal_format, profile, cardId, iso(now())]);
      return { booklet_version: version, ir_hash: irHash, ...(cardId ? { card_id: cardId } : {}) };
    });
    return { ...output, ...(await finish(job, output, input)) };
  }

  async function renderReply(job, latest, render, output, input) {
    return {
      booklet_version: latest.version,
      layout: { passed: render.passed, problems: render.problems, instructions: render.instructions },
      pages: render.files.filter(file => file.kind === 'booklet_page').map(file => file.path),
      pdf: render.files.find(file => file.kind === 'booklet_pdf')?.path ?? null,
      ...(await finish(job, output, input)),
    };
  }
  function packIdentity(member, config) {
    const packId = 'pack-' + hash([member.id, config.releases.proposal_format]).slice(0, 24);
    requireValue(config.mode === 'fixture' || env.CAL_LINK_SECRET?.length >= 32, 'Production link secret missing', 'CONFIG_REQUIRED');
    return { packId, token: hash([packId, 'public', env.CAL_LINK_SECRET ?? 'fixture-link-secret']).slice(0, 40) };
  }
  const formats = createBookletFormatHandlers({ sixPage, env, packIdentity });
  const formatOf = config => formats[config.releases.proposal_format];
  // Composer input for this company: the fixture label, sender and demo link follow the mode.
  function composition({ master: content, config, member, account }) {
    const plan = member.booklet_plan, segment = member.segment, facts = member.research?.facts ?? [];
    requireValue(plan && segment, 'The Orchard plan must exist before the booklet is written', 'STAGE_ORDER');
    const brand = facts.filter(fact => fact.kind === 'brand_color').sort((a, b) => String(b.as_of_date ?? b.collected_at).localeCompare(String(a.as_of_date ?? a.collected_at)))[0];
    const production = config.mode !== 'fixture';
    const base = String(env.CAL_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
    return {
      master: content, mode: config.mode,
      company: { name: account.name, is_fictional: !production, industry_id: segment.industry_id, subsegment_id: segment.subsegment_id ?? null, entity_role: segment.entity_role, size_band: segment.size_band, brand_color: brand?.value ?? null },
      plan: { hero_card_id: plan.hero_card_id, supporting_card_ids: plan.supporting_card_ids, slots: plan.slots, scene_adjustments: plan.scene_adjustments },
      facts,
      sender: production ? config.booklet?.sender ?? null : null,
      demoLink: production && base ? `${base}/p/${packIdentity(member, config).token}/demo` : null,
    };
  }

  // Stages ---------------------------------------------------------------------------
  async function view(input = {}) {
    const job = await resolveJob(input, null);
    const { member, account, master: content, config } = await context(job);
    const latest = await latestVersion(member.id);
    const render = latest?.render;
    const reviews = await reviewsOf(member.id);
    const recheck = config.releases.proposal_format === 'booklet-6p' && job.stage === 'review' && reviews.filter(review => review.verdict === 'repair').length >= 2;
    const priorProfile = recheck && latest?.version > 1 ? (await db.query('SELECT profile FROM booklet_versions WHERE member_id=$1 AND version=$2', [member.id, latest.version - 1])).rows[0]?.profile : null;
    return {
      stage: job.stage,
      lease_until: iso(job.lease_until),
      account: { id: account.id, name: account.name, website: account.website, industry_id: account.industry_id, store_count: account.store_count ?? null },
      facts: member.research?.facts ?? [],
      research_final: Boolean(member.research?.final),
      segment: member.segment ?? null,
      booklet_plan: member.booklet_plan ?? null,
      booklet: latest ? { version: latest.version, format: latest.format, ir_hash: latest.ir_hash, ir: latest.ir, profile: latest.profile ?? null, render: render ? { passed: render.passed, instructions: render.instructions, pages: render.files.filter(file => file.kind === 'booklet_page').map(file => file.path), pdf: render.files.find(file => file.kind === 'booklet_pdf')?.path ?? null } : null, review_criteria: formatOf(config).criteria(latest.ir, { content, config }) } : null,
      reviews: reviews.map(review => ({ iteration: review.iteration, booklet_version: review.booklet_version, verdict: review.verdict, instructions: review.instructions })),
      ...(recheck ? { review_mode: 'concept_diff', profile_diff: profileDifference(priorProfile, latest.profile) } : {}),
      email_draft: member.email_draft ?? null,
    };
  }

  async function recordFacts(input = {}) {
    const job = await resolveJob(input, 'research');
    const { member, master: content } = await context(job);
    const kinds = content.segments.fact_kinds.items;
    const facts = input.facts ?? [];
    requireValue(Array.isArray(facts) && facts.length <= 40, 'facts must be a list of at most 40 items', 'INVALID_FACTS');
    const shape = factShape(kinds.map(kind => kind.id));
    const problems = [];
    const seen = new Set();
    facts.forEach((fact, index) => {
      const at = `facts[${index}]`;
      const shapeProblems = validate(shape, fact, at);
      problems.push(...shapeProblems);
      if (!shapeProblems.length) problems.push(...factValueIssues(fact, kinds, at, now()));
      if (seen.has(fact?.id)) problems.push({ code: 'SCHEMA', path: `${at}.id`, message: 'duplicate fact ID' });
      seen.add(fact?.id);
    });
    if (problems.length) throw invalid('INVALID_FACTS', `${problems.length} fact problems: ${summary(problems)}`, problems);
    const merged = new Map((member.research?.facts ?? []).map(fact => [fact.id, fact]));
    for (const fact of facts) merged.set(fact.id, fact);
    const all = [...merged.values()].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    requireValue(all.length <= 40, 'A company keeps at most 40 facts', 'INVALID_FACTS');
    if (!input.final) {
      await checkpoint(job, async tx => { await tx.query('UPDATE members SET research=$2 WHERE id=$1', [member.id, { facts: all, final: false }]); }, { keep: false });
      return { recorded: facts.length, total: all.length, completed: false };
    }
    requireValue(all.length > 0, 'Record at least one fact before finishing research', 'INVALID_FACTS');
    const output = await checkpoint(job, async tx => {
      await tx.query('UPDATE members SET research=$2 WHERE id=$1', [member.id, { facts: all, final: true, finished_at: iso(now()) }]);
      return { fact_ids: all.map(fact => fact.id), facts_hash: hash(all) };
    });
    return { recorded: facts.length, total: all.length, ...(await finish(job, output, input)) };
  }

  async function classify(input = {}) {
    const job = await resolveJob(input, 'classify');
    const { member, master: content, config, account, product } = await context(job);
    requireValue(member.research?.final, 'Research must finish before classification', 'STAGE_ORDER');
    const result = classifySegment({ master: content, industryId: account.industry_id, facts: member.research.facts, subsegmentId: input.subsegment_id ?? null });
    const stored = { ...result.segment, evidence_ids: result.evidence_ids };
    const write = async tx => { await tx.query('UPDATE members SET segment=$2 WHERE id=$1', [member.id, stored]); return { segment: result.segment, evidence_ids: result.evidence_ids }; };
    let reason = result.hold;
    const candidates = await formatOf(config).cards({ content, segment: result.segment, config, account, product });
    if (!reason && !candidates.length) reason = { code: 'NO_ALLOWED_CARDS', message: `No usable cards for ${result.segment.entity_role} ${result.segment.size_band}` };
    if (reason) {
      await checkpoint(job, write, { keep: false });
      return { segment: result.segment, ...(await hold(job, reason.code, reason.message)) };
    }
    const output = await checkpoint(job, write);
    return { segment: result.segment, evidence_ids: result.evidence_ids, ...(await finish(job, output, input)) };
  }

  async function runOrchard(input = {}) {
    const job = await resolveJob(input, 'orchard_analysis');
    const { member, master: content, config, account, product } = await context(job);
    requireValue(member.research?.final && member.segment?.entity_role, 'Research and classification must finish first', 'STAGE_ORDER');
    const { analyze = analyzeCustomer, ...options } = orchard;
    const format = config.releases.proposal_format;
    const packCards = format === 'booklet-6p' ? await formatOf(config).cards({ content, segment: member.segment, config, account, product }) : [];
    const approvedCardIds = config.booklet?.approved_cards?.[account.industry_id] ?? packCards.map(card => card.id);
    let analysis;
    try {
      analysis = await withLease(job, () => analyze({
        master: content, mode: config.mode, format, release: product, account, facts: member.research.facts, segment: member.segment, cards: packCards, approvedCardIds,
        outputDir: path.join(dataDir, 'orchard-private', member.id), cacheDir: path.join(dataDir, 'orchard-cache'),
        repositoryAnalysis: config.orchard?.repository_analysis ?? 'per_commit', maxAiCalls: config.budgets?.max_harness_ai_calls ?? 180, env, clock: now,
        reserve: async () => { await reserveBudget(db, 'orchard:' + member.id, budgetScopes(job), config.budgets.max_harness_customer_reservation); },
        ...options,
      }));
    } catch (error) {
      if (ORCHARD_HOLDS.includes(error.code)) return hold(job, error.code, error.message);
      throw error;
    }
    const write = async tx => {
      await tx.query('UPDATE members SET booklet_plan=$2 WHERE id=$1', [member.id, analysis.plan]);
      return { plan_hash: hash(analysis.plan), hero_card_id: analysis.plan.hero_card_id, supporting_card_ids: analysis.plan.supporting_card_ids, commit: analysis.commit, model_calls: analysis.model_calls, repository_reused: analysis.repository_reused, dropped: analysis.dropped.length };
    };
    if (analysis.hold) {
      // The plan stays on the member so the reviewer can see what Orchard judged.
      await checkpoint(job, write, { keep: false });
      return { booklet_plan: analysis.plan, ...(await hold(job, analysis.hold.code, analysis.hold.message)) };
    }
    const output = await checkpoint(job, write);
    return { booklet_plan: analysis.plan, dropped: analysis.dropped, ...(await finish(job, output, input)) };
  }

  // The composed booklet for the saved plan. Hermes may change only headline line breaks
  // and grounded scene adjustments before saving it back. review_criteria tells whether
  // the draft already meets the app review criteria (page 2 fact, FAQ topics).
  async function draftIr(input = {}) {
    const job = await resolveJob(input, 'booklet_write');
    const ctx = await context(job);
    requireValue(ctx.config.releases.proposal_format === 'booklet-v1', 'This campaign saves customer profiles', 'FORMAT_MISMATCH');
    const ir = composeBookletIr(composition(ctx));
    const latest = await latestVersion(ctx.member.id);
    const lastReview = (await reviewsOf(ctx.member.id)).at(-1);
    return {
      ir,
      previous_version: latest?.version ?? null,
      previous_ir: latest?.ir ?? null,
      repair: {
        layout_instructions: latest?.render && !latest.render.passed ? latest.render.instructions : [],
        review_instructions: lastReview?.verdict === 'repair' && lastReview.booklet_version === latest?.version ? lastReview.instructions : [],
      },
      allowed_changes: { headline_line_breaks: ['pages[0]', 'pages[1]', 'pages[2]'], scene_adjustment_targets: [...ADJUSTABLE_TARGETS] },
      review_criteria: reviewCriteria(ir, { master: ctx.master, mode: ctx.config.mode }),
    };
  }

  // Takes either a full IR or only the allowed changes ({headlines, scene_adjustments});
  // with changes the app composes the IR, so derived fields such as the cited facts stay
  // consistent. scene_adjustments replaces the plan's list when given.
  async function saveBookletIr(input = {}) {
    const job = await resolveJob(input, 'booklet_write');
    const ctx = await context(job);
    requireValue(ctx.config.releases.proposal_format === 'booklet-v1', 'This campaign saves customer profiles', 'FORMAT_MISMATCH');
    requireValue((input.ir === undefined) !== (input.changes === undefined), 'Send either ir or changes', 'INVALID_INPUT');
    let ir = input.ir;
    if (input.changes !== undefined) {
      requireValue(input.changes && typeof input.changes === 'object' && !Array.isArray(input.changes), 'changes must be an object', 'INVALID_INPUT');
      const { headlines, scene_adjustments: adjustments } = input.changes;
      try { ir = composeBookletIr({ ...composition(ctx), overrides: { ...(headlines ? { headlines } : {}), ...(adjustments ? { scene_adjustments: adjustments } : {}) } }); }
      catch (error) { throw invalid('BOOKLET_IR_INVALID', `The changes cannot be applied: ${error.message}`, [{ code: error.code ?? 'COMPOSE_FAILED', path: 'changes', message: error.message }]); }
    }
    requireValue(ir && typeof ir === 'object' && !Array.isArray(ir), 'ir must be a booklet IR object', 'INVALID_INPUT');
    const checks = checkBookletIr(ir, composition(ctx));
    if (!checks.passed) throw invalid('BOOKLET_IR_INVALID', `The booklet IR failed ${checks.errors.length} checks: ${summary(checks.errors)}`, checks.errors);
    return storeVersion(job, ctx.member, { ir, checks: { passed: true, errors: [] } }, input);
  }

  async function draftCustomerProfile(input = {}) {
    const job = await resolveJob(input, 'booklet_write');
    const { member, account, config, packSnapshot } = await context(job);
    requireValue(config.releases.proposal_format === 'booklet-6p', 'This campaign saves booklet IR', 'FORMAT_MISMATCH');
    requireValue(member.booklet_plan && member.segment, 'The Orchard plan and segment must exist before writing', 'STAGE_ORDER');
    const draft = await sixPage.draftProfile({ account: { ...account, is_fictional: config.mode === 'fixture' }, segment: member.segment, facts: member.research?.facts ?? [], plan: member.booklet_plan, approved_card_ids: config.booklet?.approved_cards?.[account.industry_id] }, packSnapshot);
    const latest = await latestVersion(member.id);
    const lastReview = (await reviewsOf(member.id)).at(-1);
    return { ...draft, previous_version: latest?.version ?? null, previous_profile: latest?.profile ?? null, repair: { layout_instructions: latest?.render && !latest.render.passed ? latest.render.instructions : [], review_instructions: lastReview?.verdict === 'repair' ? lastReview.instructions : [] } };
  }

  async function saveBookletProfile(input = {}) {
    const job = await resolveJob(input, 'booklet_write');
    const { member, account, config, packSnapshot } = await context(job);
    requireValue(config.releases.proposal_format === 'booklet-6p', 'This campaign saves booklet IR', 'FORMAT_MISMATCH');
    requireValue(member.booklet_plan && member.segment, 'The Orchard plan and segment must exist before writing', 'STAGE_ORDER');
    requireValue(input.profile && typeof input.profile === 'object' && !Array.isArray(input.profile), 'Send a customer profile', 'INVALID_INPUT');
    const sender = config.booklet?.sender ?? {};
    const base = String(env.CAL_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
    const senderReady = ['company', 'contact'].every(key => typeof sender[key] === 'string' && sender[key].trim() && !sender[key].includes('['));
    const publicUrl = senderReady && base ? `${base}/p/${packIdentity(member, config).token}` : null;
    const { ir, profile, card } = await sixPage.composeRecordedProfile({
      account, segment: member.segment, facts: member.research?.facts ?? [], plan: member.booklet_plan,
      profile: input.profile, sender, publicUrl, is_fictional: config.mode === 'fixture', approved_card_ids: config.booklet?.approved_cards?.[account.industry_id],
    }, packSnapshot);
    return storeVersion(job, member, { ir, checks: { pending: true, errors: [] }, profile, cardId: card.id }, input);
  }

  // The scene demo of the hero card and the role catalogue travel with every booklet.
  async function companions({ member, master: content, config }, ir, outputDir) {
    const model = demoModel({ master: content, mode: config.mode, cardId: ir.cards.hero, company: ir.company });
    const check = checkDemo(model, { master: content, mode: config.mode, facts: member.research?.facts ?? [] });
    if (!check.passed) return { hold: { code: 'DEMO_INVALID', message: `The scene demo failed ${check.errors.length} checks: ${summary(check.errors)}` } };
    const body = demoHtml(model, { tokens: content.template.design_tokens });
    await fs.writeFile(path.join(outputDir, 'demo.html'), body);
    const files = [{ name: 'demo.html', kind: 'demo_html', mime: 'text/html; charset=utf-8', path: path.join(outputDir, 'demo.html'), sha256: hash(body) }];
    for (const step of model.steps.filter(item => item.asset)) files.push({ name: path.basename(step.asset.file), kind: 'screen_asset', mime: 'image/png', path: path.join(REPOSITORY_ROOT, step.asset.file), sha256: step.asset.sha256 });
    const catalogue = await limit(() => catalogueRenderer({ master: content, role: ir.company.entity_role, mode: config.mode, cacheDir: path.join(dataDir, 'catalogues'), industryId: ir.company.industry_id, browserExecutable: env.CAL_BROWSER_EXECUTABLE }));
    if (!catalogue.layout.passed) return { hold: { code: 'CATALOGUE_LAYOUT', message: `The ${ir.company.entity_role} catalogue has layout problems` } };
    files.push(...catalogue.files.filter(file => ['catalogue_pdf', 'catalogue_html'].includes(file.kind)).map(({ name, kind, mime, path: file, sha256 }) => ({ name, kind, mime, path: file, sha256 })));
    return { files, demo: { card_id: model.card_id, steps: model.steps.length, screen_assets: model.steps.filter(item => item.asset).map(item => item.asset.id) }, catalogue: { role: ir.company.entity_role, reused: Boolean(catalogue.reused) } };
  }

  async function renderStage(input = {}) {
    const job = await resolveJob(input, 'render');
    const ctx = await context(job);
    const { member, master: content, config } = ctx;
    const latest = await latestVersion(member.id);
    requireValue(latest, 'Save a booklet IR before rendering', 'STAGE_ORDER');
    if (config.releases.proposal_format === 'booklet-6p') return renderSixPageStage({ input, job, ctx, latest });
    let render = latest.render;
    if (!render) {
      const outputDir = path.join(dataDir, 'booklets', member.id, `v${latest.version}`);
      await fs.rm(outputDir, { recursive: true, force: true });
      await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
      const { result, extra } = await withLease(job, async () => ({ result: await limit(() => renderer({ ir: latest.ir, outputDir, tokens: content.template.design_tokens, browserExecutable: env.CAL_BROWSER_EXECUTABLE, name: 'booklet', overview: false })), extra: await companions(ctx, latest.ir, outputDir) }));
      if (extra.hold) return { booklet_version: latest.version, ...(await hold(job, extra.hold.code, extra.hold.message)) };
      render = { passed: result.layout.passed, problems: result.layout.problems, instructions: result.layout.instructions, pdf_pages: result.layout.pdf_pages, font: result.layout.font, files: [...result.files.map(({ name, kind, mime, path: file, sha256 }) => ({ name, kind, mime, path: file, sha256 })), ...extra.files], demo: extra.demo, catalogue: extra.catalogue, rendered_at: iso(now()) };
    }
    const write = async tx => {
      await tx.query('UPDATE booklet_versions SET render=$3 WHERE member_id=$1 AND version=$2', [member.id, latest.version, render]);
      return { booklet_version: latest.version, layout_passed: render.passed, ...(render.passed ? {} : { next_stage: 'booklet_write', instructions: render.instructions }) };
    };
    const maxVersions = config.runtime?.max_booklet_versions ?? 4;
    if (!render.passed && latest.version >= maxVersions) {
      await checkpoint(job, write, { keep: false });
      return { booklet_version: latest.version, ...(await hold(job, 'LAYOUT_LIMIT', `The booklet still has layout problems after ${latest.version} versions`)) };
    }
    const output = await checkpoint(job, write);
    return renderReply(job, latest, render, output, input);
  }

  async function renderSixPageStage({ input, job, ctx, latest }) {
    const { member, config } = ctx;
    let render = latest.render;
    let check = latest.checks;
    if (!render) {
      const outputDir = path.join(dataDir, 'booklets', member.id, `v${latest.version}`);
      await fs.rm(outputDir, { recursive: true, force: true });
      await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
      let rendered;
      try {
        ({ rendered, check } = await withLease(job, () => limit(() => sixPage.renderAndCheck({ ir: latest.ir, outDir: outputDir, snapshot: ctx.packSnapshot }))));
      } catch (error) {
        if (!String(error.code ?? '').startsWith('RENDER_')) throw error;
        check = { ok: false, errors: [{ rule: error.code, where: 'render', msg: error.message }], warnings: [], notes: [] };
      }
      const filePaths = rendered?.files ? [
        ...(rendered.files.pages ?? []).map(file => ({ path: file, kind: 'booklet_page', mime: 'image/png' })),
        ...(rendered.files.pdf ? [{ path: rendered.files.pdf, kind: 'booklet_pdf', mime: 'application/pdf' }] : []),
      ] : [];
      const files = await Promise.all(filePaths.map(async file => ({ ...file, name: path.basename(file.path), sha256: hash(await fs.readFile(file.path)) })));
      const errors = [...(check?.errors ?? [])];
      if ((rendered?.files?.pages?.length ?? 0) !== 6 || !rendered?.files?.pdf) errors.push({ rule: 'RENDER_FILES', where: 'render', msg: 'Expected six page images and one PDF' });
      let catalogue = null;
      const brochureVersion = config.booklet?.product_brochure_version;
      const guideRenderer = productDetailRenderer ?? (brochureVersion ? loadFixedProductBrochure : null);
      if (guideRenderer && errors.length === 0) {
        try {
          const guide = await limit(() => guideRenderer({ mode: config.mode, cacheDir: path.join(dataDir, 'product-guides'), browserExecutable: env.CAL_BROWSER_EXECUTABLE, ...(brochureVersion ? { version: brochureVersion, pdfSha256: config.booklet.product_brochure_sha256 } : {}) }));
          const companionFiles = guide.files?.filter(file => ['catalogue_pdf', 'catalogue_html'].includes(file.kind)) ?? [];
          requireValue(guide.role === 'common' && guide.layout?.passed === true && guide.layout.pdf_pages === 10 && companionFiles.length === 2 && new Set(companionFiles.map(file => file.kind)).size === 2, 'Expected a verified ten-page common product guide', 'PRODUCT_DETAIL_INVALID');
          if (brochureVersion) requireValue(guide.format === 'product-brochure-10p' && guide.version === brochureVersion, 'The product brochure must match the campaign version', 'PRODUCT_BROCHURE_INVALID');
          if (brochureVersion) requireValue(companionFiles.find(file => file.kind === 'catalogue_pdf').sha256 === config.booklet.product_brochure_sha256, 'The product brochure must match the campaign digest', 'PRODUCT_BROCHURE_VERSION_CHANGED');
          files.push(...companionFiles.map(({name,kind,mime,path:file,sha256}) => ({name,kind,mime,path:file,sha256})));
          catalogue = { role: 'common', format: guide.format ?? 'product-detail-10p', version: guide.version, fingerprint: guide.fingerprint, reused: Boolean(guide.reused) };
        } catch (error) {
          const code = error.code ?? 'PRODUCT_DETAIL_INVALID';
          await checkpoint(job, async tx => { await tx.query('UPDATE booklet_versions SET checks=$3 WHERE member_id=$1 AND version=$2', [member.id, latest.version, { ok: false, errors: [{ rule: code, where: 'product-detail', msg: error.message }] }]); }, { keep: false });
          return { booklet_version: latest.version, ...(await hold(job, code, error.message)) };
        }
      }
      const passed = check?.ok === true && errors.length === 0;
      render = { passed, problems: errors, instructions: errors.map(error => `${error.where}: ${error.rule} ${error.msg}`), pdf_pages: rendered?.files?.pages?.length ?? 0, font: null, files, ...(catalogue ? { catalogue } : {}), rendered_at: iso(now()) };
      check = { ...check, ok: passed, errors };
    }
    const output = await checkpoint(job, async tx => {
      await tx.query('UPDATE booklet_versions SET render=$3,checks=$4 WHERE member_id=$1 AND version=$2', [member.id, latest.version, render, check]);
      return { booklet_version: latest.version, layout_passed: render.passed, ...(render.passed ? {} : { next_stage: 'booklet_write', instructions: render.instructions }) };
    });
    if (!render.passed && latest.version >= (config.runtime?.max_booklet_versions ?? 4)) return { booklet_version: latest.version, ...(await hold(job, 'LAYOUT_LIMIT', `The booklet still has render or check problems after ${latest.version} versions`)) };
    return renderReply(job, latest, render, output, input);
  }

  async function recordReview(input = {}) {
    const job = await resolveJob(input, 'review');
    const { member, config, master: content } = await context(job);
    const review = { booklet_version: input.booklet_version, verdict: input.verdict, lenses: input.lenses, instructions: input.instructions ?? [] };
    const previous = await reviewsOf(member.id);
    const sixPageReview = config.releases.proposal_format === 'booklet-6p';
    const conceptRecheck = sixPageReview && previous.filter(item => item.verdict === 'repair').length >= 2;
    const problems = validate(conceptRecheck ? conceptRecheckShape : reviewShape, review, 'review');
    if (problems.length) throw invalid('INVALID_REVIEW', `The review record is invalid: ${summary(problems)}`, problems);
    requireValue(review.verdict !== 'pass' || (conceptRecheck ? review.lenses.concept.verdict === 'pass' && review.lenses.concept.notes.length > 0 : LENSES.every(name => review.lenses[name].verdict === 'pass')), 'A passing review needs every required lens to pass', 'INVALID_REVIEW');
    requireValue(conceptRecheck || review.verdict !== 'repair' || review.instructions.length > 0, 'A repair verdict needs repair instructions', 'INVALID_REVIEW');
    const latest = await latestVersion(member.id);
    requireValue(latest?.render?.passed && latest.version === review.booklet_version, `Review the latest rendered version ${latest?.version ?? '-'}`, 'VERSION_CONFLICT');
    if (conceptRecheck) {
      const before = (await db.query('SELECT profile FROM booklet_versions WHERE member_id=$1 AND version=$2', [member.id, latest.version - 1])).rows[0]?.profile;
      const diff = profileDifference(before, latest.profile);
      requireValue(diff.length > 0, 'The final concept recheck needs changed customer profile values', 'REVIEW_NO_DIFF');
    }
    if (review.verdict === 'pass') {
      const criteria = formatOf(config).criteria(latest.ir, { content, config });
      if (!criteria.passed) throw invalid('REVIEW_CRITERIA', `A passing review must meet the app criteria: ${summary(criteria.problems)}`, criteria.problems);
    }
    const iteration = previous.length + 1;
    const maxReviews = config.runtime?.max_booklet_reviews ?? 2;
    const outcome = conceptRecheck && review.verdict !== 'pass' ? 'limit' : !sixPageReview && review.verdict === 'repair' && iteration >= maxReviews ? 'limit' : review.verdict;
    const output = await checkpoint(job, async tx => {
      await tx.query('INSERT INTO booklet_reviews(member_id,iteration,booklet_version,lenses,verdict,instructions,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)', [member.id, iteration, review.booklet_version, review.lenses, review.verdict, JSON.stringify(review.instructions), iso(now())]);
      if (outcome === 'pass') return { iteration, verdict: 'pass', booklet_version: review.booklet_version };
      if (outcome === 'repair') return { iteration, verdict: 'repair', booklet_version: review.booklet_version, next_stage: 'booklet_write', instructions: review.instructions };
      return null;
    }, { keep: outcome === 'pass' || outcome === 'repair' });
    // The user sees the reviewer's reasons in the hold reason.
    const notes = (conceptRecheck ? ['concept'] : LENSES).filter(name => review.lenses[name].verdict !== 'pass').flatMap(name => review.lenses[name].notes.map(note => `${name}: ${note}`));
    if (outcome === 'hold') return { iteration, ...(await hold(job, 'REVIEW_HELD', ['The reviewer held the booklet for the user', ...notes.slice(0, 3)].join('; '))) };
    if (outcome === 'limit') return { iteration, ...(await hold(job, 'REVIEW_LIMIT', [`The booklet did not pass after ${iteration} reviews`, ...review.instructions.slice(0, 3)].join('; '))) };
    return { iteration, verdict: outcome, ...(await finish(job, output, input)) };
  }

  // The first sentence is the plan's email hook; Hermes writes the rest. Links and the
  // unsubscribe line are added by the app when the message is queued.
  async function saveEmailDraft(input = {}) {
    const job = await resolveJob(input, 'outreach');
    const { member, master: content, config } = await context(job);
    const passed = (await reviewsOf(member.id)).at(-1);
    requireValue(passed?.verdict === 'pass', 'The booklet has no passing review', 'STAGE_ORDER');
    const version = (await db.query('SELECT * FROM booklet_versions WHERE member_id=$1 AND version=$2', [member.id, passed.booklet_version])).rows[0];
    const draft = input.draft;
    const opening = member.booklet_plan.email_hook.text;
    const problems = validate(draftShape, draft, 'draft');
    if (!problems.length) {
      const entries = [['draft.subject', draft.subject], ['draft.opening', opening], ...draft.summary.map((line, index) => [`draft.summary[${index}]`, line]), ['draft.pilot_line', draft.pilot_line], ['draft.call_to_action', draft.call_to_action], ['draft.followup_subject', draft.followup_subject], ['draft.followup_opening', draft.followup_opening]];
      const numbers = formatOf(config).emailNumbers({ version, member, content, config });
      problems.push(...textIssues(entries.map(([at, value]) => ({ path: at, text: value })), { master: content, mode: config.mode, numbers }));
      for (const [at, value] of entries) if (/https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[^\s@]+/i.test(value)) problems.push({ code: 'LINK_IN_TEXT', path: at, message: 'links and addresses are added by the app' });
    }
    if (problems.length) throw invalid('EMAIL_DRAFT_INVALID', `The email draft failed ${problems.length} checks: ${summary(problems)}`, problems);
    const stored = { ...draft, opening, booklet_version: passed.booklet_version, saved_at: iso(now()) };
    await checkpoint(job, async tx => { await tx.query('UPDATE members SET email_draft=$2 WHERE id=$1', [member.id, stored]); }, { keep: false });
    return { email_draft: stored, preview: { subject: stored.subject, text: [opening, ...draft.summary, draft.pilot_line, draft.call_to_action].join('\n') } };
  }

  // Checks that the passing review, the rendered files and the email draft point at one
  // version, then creates the private pack and hands the company to the worker.
  async function markReady(input = {}) {
    const job = await resolveJob(input, 'outreach');
    const { member, config, product } = await context(job);
    const draft = member.email_draft;
    requireValue(draft, 'Save the email draft before marking the company ready', 'STAGE_ORDER');
    const review = (await reviewsOf(member.id)).at(-1);
    const latest = await latestVersion(member.id);
    requireValue(review?.verdict === 'pass' && latest?.render?.passed && review.booklet_version === latest.version && draft.booklet_version === latest.version, 'The passing review, the rendered booklet and the email draft must use the same version', 'VERSION_CONFLICT');
    const files = latest.render.files.filter(file => PUBLISHED_KINDS.includes(file.kind));
    requireValue(files.some(file => file.kind === 'booklet_pdf'), 'The rendered booklet has no PDF', 'VERSION_CONFLICT');
    formatOf(config).validateReady({ latest, files, member, config });
    for (const file of files) requireValue(hash(await fs.readFile(file.path)) === file.sha256, `Rendered file ${file.name} changed after the review`, 'ARTIFACT_CHANGED');
    const { packId, token } = packIdentity(member, config);
    const plan = member.booklet_plan;
    const frozenCard = product.master?.pack_inputs?.find(input => input.card_id === plan.hero_card_id);
    const cardRef = frozenCard ? { release_id: product.id, card_version: frozenCard.card_version, pack_content_hash: product.master.pack_content_hash } : null;
    const manifest = { format: config.releases.proposal_format, account_id: member.account_id, booklet_version: latest.version, ir_hash: latest.ir_hash, hero_card_id: plan.hero_card_id, ...(cardRef ? { card_ref: cardRef } : {}), ...formatOf(config).manifestFields({ plan, ir: latest.ir, product }), fictional: latest.ir.company.is_fictional, demo: latest.render.demo ?? null, catalogue: latest.render.catalogue ?? null, files: files.map(({ name, kind, mime, sha256 }) => ({ name, kind, mime, sha256 })), qa: { layout_passed: true, pdf_pages: latest.render.pdf_pages, font: latest.render.font } };
    const outreach = { subject: draft.subject, opening: draft.opening, lines: [...draft.summary, draft.pilot_line], call_to_action: draft.call_to_action, followup_subject: draft.followup_subject, followup_opening: draft.followup_opening };
    const output = await checkpoint(job, async tx => {
      await tx.query(`INSERT INTO packs(id,member_id,token,scenario_id,product_release_id,material_id,manifest,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'private',$8)
        ON CONFLICT(member_id) DO NOTHING`, [packId, member.id, token, plan.hero_card_id, member.snapshot.product_id, member.snapshot.material_id, manifest, iso(now())]);
      const pack = (await tx.query('SELECT id FROM packs WHERE member_id=$1', [member.id])).rows[0];
      requireValue(pack.id === packId, 'The company already has a different pack', 'PACK_CONFLICT');
      await tx.query('UPDATE members SET pack_id=$2,outreach=$3 WHERE id=$1', [member.id, packId, outreach]);
      return { pack_id: packId, booklet_version: latest.version, files };
    });
    return { pack_id: packId, booklet_version: latest.version, ...(await finish(job, output, input)) };
  }

  return { executor, master: loadedMaster, campaignCards, proposalCards, nextWork, view, recordFacts, classify, runOrchard, draftIr, draftProfile: draftCustomerProfile, saveBookletIr, saveBookletProfile, renderBooklet: renderStage, recordReview, saveEmailDraft, markReady };
}
