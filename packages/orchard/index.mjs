// Per-customer Orchard analysis (system design v0.7, section 6.2): the customer site is
// collected every time, the StoreManager evidence comes from the per-commit cache, and
// the last call returns a booklet_plan instead of the Harness deck plan.
import fs from 'node:fs/promises';
import path from 'node:path';
import { collectWebsite } from '../../references/orchard-proposal-harness/src/collect.mjs';
import { AI } from '../../references/orchard-proposal-harness/src/plan.mjs';
import { hash, requireValue, safeError } from '../core/util.mjs';
import { usableMaster, slotKeysIn } from '../master/index.mjs';
import { allowedCards } from '../booklet/compose.mjs';
import { ADJUSTABLE_TARGETS } from '../booklet/ir.mjs';
import { SAFETY, bookletPlanPrompt } from './prompts.mjs';
import { fetchRepositoryAt, commitEvidence, customerRepositoryEvidence, compactEvidence } from './repository.mjs';
import { bookletPlanJsonSchema, checkBookletPlan, sanitizeBookletPlan, fixtureBookletPlan, normalizeSegment } from './plan.mjs';
import { approvedSixPageCards, sixPagePlanJsonSchema, checkSixPagePlan, fixtureSixPagePlan } from './six-page-plan.mjs';

export { fixtureBookletPlan, checkBookletPlan } from './plan.mjs';

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// What the final call sees: the allowed cards with the sentences a scene adjustment may
// replace and the fact slots of their page 2 scene, the facts, and the product features
// the repository evidence refers to.
function planInput({ master, mode, account, facts, segment, pages, evidence, planning, format, packCards = [], approvedCardIds = [] }) {
  const usable = usableMaster(master, { mode });
  if (format === 'booklet-6p') {
    const allowed = approvedSixPageCards({ segment, cards: packCards, approvedCardIds });
    return {
      customer: { name: account.name, website: account.website }, segment,
      facts: facts.map(({ id, kind, text, value, source_url, quote, as_of_date }) => ({ id, kind, text, value, source_url, quote, as_of_date })),
      website: pages,
      allowed_cards: allowed.map(card => ({ id: card.id, industry_id: card.industry_id, segment_id: card.segment_id, perspective: card.perspective, slots: Object.keys(card.slots ?? {}), features_used: card.features_used })),
      forbidden_phrases: [...usable.charter.checks.forbidden_phrases, ...usable.charter.boundary_cases.items.flatMap(item => item.withheld_phrases)],
      solution: { commit: evidence.commit, coverage: evidence.coverage, findings: planning },
    };
  }
  const cards = allowedCards(master, segment, { mode }).map(card => {
    const booklet = usable.booklets.find(item => item.card === card.id);
    const targets = Object.fromEntries(ADJUSTABLE_TARGETS.map(target => {
      const [, field, index, key] = target.split('.');
      const value = target === 'cover.support' ? booklet.cover.support : booklet.pain.timeline[Number(index)]?.[key];
      return [target, typeof value === 'object' && value !== null ? value.text : value ?? null];
    }));
    return { id: card.id, area: card.area, title: card.title, target: card.target, scene: card.scene, cause: card.cause, features: card.features, slots: [...slotKeysIn([card, booklet])], scene_slots: [...slotKeysIn(booklet.pain)], adjustable_text: targets };
  });
  const withheld = usable.charter.boundary_cases.items.filter(item => item.sales_use === 'withheld').flatMap(item => item.withheld_phrases);
  return {
    customer: { name: account.name, website: account.website },
    segment,
    facts: facts.map(({ id, kind, text, value, source_url, quote, as_of_date }) => ({ id, kind, text, value, source_url, quote, as_of_date })),
    website: pages,
    allowed_cards: cards,
    slot_keys: master.segments.slots.items.filter(slot => slot.fact_kind).map(slot => ({ key: slot.key, fact_kind: slot.fact_kind })),
    adjustable_targets: [...ADJUSTABLE_TARGETS],
    forbidden_phrases: [...usable.charter.checks.forbidden_phrases, ...withheld, ...usable.charter.checks.catalogue_only_phrases],
    solution: { commit: evidence.commit, coverage: evidence.coverage, findings: planning },
  };
}
const featureContext = (master, mode) => ({ product_features: usableMaster(master, { mode }).features.map(feature => ({ id: feature.id, name: feature.name, status: feature.status, scene: feature.scene })) });

// Returns {plan, hold, dropped, commit, model_calls, repository_reused, reused}.
// outputDir holds this customer's checkpoint; a finished analysis is returned again
// without calls, and an interrupted one is never replayed automatically.
export async function analyzeCustomer({
  master, mode = 'fixture', format = 'booklet-v1', release, account, facts = [], segment, cards = [], approvedCardIds = [], outputDir, cacheDir,
  repositoryAnalysis = 'per_commit', maxAiCalls = 180, env = {}, ai = null, websiteCollector = collectWebsite,
  fetchRepository = fetchRepositoryAt, allowFileProtocol = false, reserve = async () => {}, clock = () => new Date(),
}) {
  const target = normalizeSegment(segment);
  if (mode === 'fixture') {
    const plan = format === 'booklet-6p' ? fixtureSixPagePlan({ segment: target, cards, facts, approvedCardIds }) : fixtureBookletPlan({ master, mode, segment: target, facts });
    const check = format === 'booklet-6p' ? checkSixPagePlan(plan, { segment: target, cards, facts, approvedCardIds }) : checkBookletPlan(plan, { master, mode, segment: target, facts });
    requireValue(!check.errors.length, `Fixture booklet plan failed its checks: ${check.errors.map(error => error.code).join(', ')}`, 'ORCHARD_PLAN_INVALID');
    return { plan, hold: check.hold, dropped: [], commit: 'FIXTURE', model_calls: 0, repository_reused: false, reused: false };
  }
  requireValue(['per_commit', 'per_customer'].includes(repositoryAnalysis), 'orchard.repository_analysis must be per_commit or per_customer', 'INVALID_INPUT');
  const repository = release?.source_repository;
  requireValue(repository?.commit && repository.commit === master.ledger.source.commit, `The release repository commit ${repository?.commit} differs from the feature ledger commit ${master.ledger.source.commit}`, 'ORCHARD_REPOSITORY_CHANGED');
  requireValue(format === 'booklet-6p' ? approvedSixPageCards({ segment: target, cards, approvedCardIds }).length : allowedCards(master, target, { mode }).length, `No usable cards for ${target.entity_role} ${target.size_band}`, 'NO_ALLOWED_CARDS');

  const inputHash = hash({ account: { id: account.id, website: account.website }, facts, segment: target, format, cards: format === 'booklet-6p' ? cards : null, approvedCardIds, master: master.content_hash, commit: repository.commit, repositoryAnalysis });
  await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
  const statusFile = path.join(outputDir, 'status.json'), resultFile = path.join(outputDir, 'booklet-plan.json');
  const prior = await readJson(statusFile);
  if (prior) {
    requireValue(prior.input_hash === inputHash, 'The Orchard checkpoint belongs to different inputs', 'ORCHARD_INPUT_CHANGED');
    if (prior.status === 'completed') {
      const body = await fs.readFile(resultFile, 'utf8');
      requireValue(hash(body) === prior.result_hash, 'The saved booklet plan changed after the analysis', 'ORCHARD_ARTIFACT_CHANGED');
      return { ...JSON.parse(body), reused: true };
    }
    if (prior.status === 'plan_invalid') throw fail('ORCHARD_PLAN_INVALID', `The booklet plan failed its checks: ${prior.errors.map(error => error.code).join(', ')}`, { details: prior.errors });
    throw fail('ORCHARD_CALL_UNRESOLVED', 'The Orchard call was interrupted; reconcile before replay');
  }
  let handle;
  try { handle = await fs.open(statusFile, 'wx', 0o600); }
  catch (error) { if (error.code === 'EEXIST') throw fail('ORCHARD_CALL_UNRESOLVED', 'Another Orchard run holds this customer checkpoint'); throw error; }
  try { await handle.writeFile(JSON.stringify({ status: 'call_unknown', input_hash: inputHash })); } finally { await handle.close(); }

  let client = ai;
  if (!client) {
    requireValue(env.OPENAI_API_KEY && env.OPENAI_MODEL, 'Orchard OpenAI API key and model are required', 'ORCHARD_PROVIDER_REQUIRED');
    requireValue(Number.isInteger(maxAiCalls) && maxAiCalls > 0 && maxAiCalls <= 180, 'Invalid Orchard AI call limit', 'ORCHARD_BUDGET_REQUIRED');
    client = new AI({ key: env.OPENAI_API_KEY, model: env.OPENAI_MODEL, limit: maxAiCalls });
  }
  const callsBefore = client.calls;
  try {
    await reserve();
    const brand = await websiteCollector(account.website, outputDir);
    const pages = brand.pages.map(({ id, url, title, description, headings, text }) => ({ id, url, title, description, headings, text }));
    const evidence = repositoryAnalysis === 'per_commit'
      ? await commitEvidence({ repository, cacheDir, ai: client, context: featureContext(master, mode), allowFileProtocol, fetch: fetchRepository, clock })
      : await customerRepositoryEvidence({ repository, workDir: path.join(outputDir, 'repository'), ai: client, context: { customer: pages }, allowFileProtocol, fetch: fetchRepository });
    const planning = await compactEvidence(evidence.findings, client, { customer: pages });
    const schema = format === 'booklet-6p' ? sixPagePlanJsonSchema({ segment: target, cards, approvedCardIds }) : bookletPlanJsonSchema({ master, mode, segment: target });
    const prompt = await bookletPlanPrompt(format);
    const raw = await client.ask('booklet_plan', schema, `${SAFETY}\n${prompt}`, planInput({ master, mode, account, facts, segment: target, pages, evidence, planning, format, packCards: cards, approvedCardIds }));
    const options = { master, mode, segment: target, facts, evidenceIds: new Set([...facts.map(fact => fact.id), ...pages.map(page => page.id), ...evidence.findings.map(finding => finding.source_id)]) };
    const { plan, dropped } = format === 'booklet-6p' ? { plan: raw, dropped: [] } : sanitizeBookletPlan(raw, options);
    const check = format === 'booklet-6p' ? checkSixPagePlan(plan, { segment: target, cards, facts, approvedCardIds }) : checkBookletPlan(plan, options);
    if (check.errors.length) {
      await fs.writeFile(statusFile, JSON.stringify({ status: 'plan_invalid', input_hash: inputHash, errors: check.errors }));
      throw fail('ORCHARD_PLAN_INVALID', `The booklet plan failed its checks: ${check.errors.map(error => error.code).join(', ')}`, { details: check.errors });
    }
    const result = { plan, hold: check.hold, dropped, commit: evidence.commit, model_calls: client.calls - callsBefore, repository_reused: evidence.reused };
    const body = JSON.stringify(result, null, 2);
    await fs.writeFile(resultFile, body, { mode: 0o600 });
    await fs.writeFile(statusFile, JSON.stringify({ status: 'completed', input_hash: inputHash, result_hash: hash(body) }));
    return { ...result, reused: false };
  } catch (error) {
    if (error.code !== 'ORCHARD_PLAN_INVALID') {
      // Without a model call nothing is spent, so the customer may be analyzed again.
      if (client.calls === callsBefore) await fs.rm(statusFile, { force: true });
      else await fs.writeFile(statusFile, JSON.stringify({ status: 'call_unknown', input_hash: inputHash, error: safeError(error) }));
    }
    throw error;
  }
}
