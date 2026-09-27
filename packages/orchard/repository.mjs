// StoreManager repository evidence (system design v0.7, section 6.2). The original
// Harness clones the newest commit; here the approved commit is fetched by SHA and
// checked, and the evidence is cached per commit so every customer reuses one analysis.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { githubURL } from '../../references/orchard-proposal-harness/src/core.mjs';
import { scanRepository, readSelectedSources } from '../../references/orchard-proposal-harness/src/collect.mjs';
import { evidenceSchema, verifyEvidence, validate, batches } from '../../references/orchard-proposal-harness/src/plan.mjs';
import { hash, requireValue, safeError } from '../core/util.mjs';
import { SAFETY, EVIDENCE_INSTRUCTION, SUMMARY_INSTRUCTION, SELECTION_INSTRUCTION, SOURCE_EVIDENCE_INSTRUCTION } from './prompts.mjs';

const SHA = /^[a-f0-9]{40}$/;
// A running analysis younger than this is another customer's work in progress.
const BUSY_MS = 2 * 3600000;
const FILES_SCHEMA = { type: 'object', properties: { files: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 400 }, minItems: 0, maxItems: 24 } }, required: ['files'], additionalProperties: false };
const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
const CUSTOMER_CONTEXT_PATH = /^(?:docs\/biz|docs\/audits)(?:\/|$)/i;

export function excludeCustomerContext(repo) {
  for (const item of repo.inventory) if (CUSTOMER_CONTEXT_PATH.test(item.file)) item.status = 'excluded-customer-context';
  repo.sources = repo.sources.filter(source => !CUSTOMER_CONTEXT_PATH.test(source.file));
  repo.coverage.included = repo.inventory.filter(item => item.status === 'included').length;
  repo.coverage.excluded = repo.inventory.length - repo.coverage.included;
  return repo;
}

function git(args, { allowFile = false } = {}) {
  const result = spawnSync('git', ['-c', `protocol.file.allow=${allowFile ? 'always' : 'never'}`, ...args], { encoding: 'utf8', timeout: 180000, maxBuffer: 32e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (result.error || result.status !== 0) throw fail('ORCHARD_REPOSITORY_FETCH_FAILED', `git ${args.find(arg => !arg.startsWith('-') && !arg.includes('/'))} failed: ${String(result.stderr || result.error?.message || '').trim().slice(0, 300)}`, { retryable: true });
  return result.stdout.trim();
}

// Fetches exactly `commit` into a new bare repository. Only GitHub HTTPS URLs are
// accepted; tests may allow local file:// repositories.
export function fetchRepositoryAt({ url, commit, directory, allowFileProtocol = false }) {
  requireValue(SHA.test(commit ?? ''), 'The approved repository commit must be a full 40-character SHA', 'ORCHARD_REPOSITORY_REQUIRED');
  const local = allowFileProtocol && /^file:\/\//.test(url ?? '');
  let remote = url;
  if (!local) {
    try { remote = githubURL(url); }
    catch (error) { throw fail('ORCHARD_REPOSITORY_REQUIRED', error.message); }
  }
  git(['init', '--quiet', '--bare', directory]);
  git(['-C', directory, 'fetch', '--quiet', '--no-tags', '--depth=1', '--', remote, commit], { allowFile: local });
  const fetched = git(['-C', directory, 'rev-parse', '--verify', 'FETCH_HEAD^{commit}']);
  requireValue(fetched === commit, `Fetched commit ${fetched} is not the approved commit ${commit}`, 'ORCHARD_REPOSITORY_CHANGED');
  git(['-C', directory, 'update-ref', '--no-deref', 'HEAD', commit]);
  return { directory, commit, url: remote };
}

// Keeps the Harness compaction: merged findings must keep their source, quote and status.
export async function compactEvidence(findings, ai, context) {
  if (findings.length <= 120) return findings;
  const result = [];
  for (let index = 0; index < findings.length; index += 120) {
    const group = findings.slice(index, index + 120);
    const merged = validate(evidenceSchema, await ai.ask('evidence_summary', evidenceSchema, SAFETY + SUMMARY_INSTRUCTION, { ...context, findings: group }));
    for (const finding of merged.findings) requireValue(group.some(item => item.source_id === finding.source_id && item.quote === finding.quote && item.status === finding.status), 'Summary altered evidence provenance or status', 'ORCHARD_EVIDENCE_INVALID');
    result.push(...merged.findings);
  }
  return result.length > 120 ? compactEvidence(result, ai, context) : result;
}

// The Harness evidence steps: batch analysis, compaction, source selection and the
// selected sources. `context` anchors the selection: the feature ledger for the
// per-commit cache, the customer pages for per-customer analysis.
export async function analyzeRepositoryEvidence({ repo, ai, out, context }) {
  const groups = batches(repo.sources);
  requireValue(ai.calls + groups.length + 1 <= ai.limit, `Need ${groups.length + 1} AI calls, exceeds the limit of ${ai.limit}`, 'ORCHARD_BUDGET_REQUIRED');
  const findings = [];
  for (const group of groups) {
    const result = await ai.ask('solution_evidence', evidenceSchema, SAFETY + EVIDENCE_INSTRUCTION, group);
    verifyEvidence(result, group);
    findings.push(...result.findings);
  }
  requireValue(findings.length, 'No grounded solution evidence found', 'ORCHARD_EVIDENCE_EMPTY');
  const overview = await compactEvidence(findings, ai, context);
  const candidates = repo.inventory.filter(item => item.status === 'source-candidate');
  let selected = [];
  if (candidates.length) {
    const selection = await ai.ask('source_selection', FILES_SCHEMA, SAFETY + SELECTION_INSTRUCTION, { ...context, findings: overview, candidates: candidates.map(item => item.file) });
    selected = selection.files;
    const added = await readSelectedSources(repo, selected, out);
    for (const group of batches(added)) {
      const result = await ai.ask('source_evidence', evidenceSchema, SAFETY + SOURCE_EVIDENCE_INSTRUCTION, group);
      verifyEvidence(result, group);
      findings.push(...result.findings);
    }
  }
  return { commit: repo.commit, coverage: repo.coverage, selected_files: selected, findings, sources: repo.sources.map(({ text, ...source }) => source) };
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function analyze({ repository, work, ai, context, allowFileProtocol, fetch }) {
  await fs.rm(work, { recursive: true, force: true });
  await fs.mkdir(work, { recursive: true, mode: 0o700 });
  const fetched = fetch({ url: repository.url, commit: repository.commit, directory: path.join(work, 'repository.git'), allowFileProtocol });
  const repo = excludeCustomerContext(await scanRepository(fetched.directory, fetched.url, work));
  const evidence = await analyzeRepositoryEvidence({ repo, ai, out: work, context });
  // The clone is only needed while sources are read; repository.json keeps the texts.
  await fs.rm(fetched.directory, { recursive: true, force: true });
  return evidence;
}

// Per-customer analysis (orchard.repository_analysis = per_customer): no shared cache.
export async function customerRepositoryEvidence({ repository, workDir, ai, context, allowFileProtocol = false, fetch = fetchRepositoryAt }) {
  return { ...(await analyze({ repository, work: workDir, ai, context, allowFileProtocol, fetch })), reused: false };
}

// Per-commit cache under cacheDir/<commit>/. A completed analysis is reused after its
// hash is verified. An interrupted one is never replayed automatically, because its
// model calls may already have been billed (the ORCHARD_CALL_UNRESOLVED rule).
export async function commitEvidence({ repository, cacheDir, ai, context, allowFileProtocol = false, fetch = fetchRepositoryAt, clock = () => new Date() }) {
  const commit = repository?.commit;
  requireValue(SHA.test(commit ?? ''), 'The approved repository commit must be a full 40-character SHA', 'ORCHARD_REPOSITORY_REQUIRED');
  const directory = path.join(cacheDir, commit);
  const statusFile = path.join(directory, 'status.json'), evidenceFile = path.join(directory, 'evidence.json');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const status = await readJson(statusFile);
  if (status?.status === 'completed') {
    const body = await fs.readFile(evidenceFile, 'utf8');
    requireValue(hash(body) === status.evidence_hash, 'Cached repository evidence changed after it was written', 'ORCHARD_EVIDENCE_CHANGED');
    return { ...JSON.parse(body), reused: true };
  }
  if (status?.status === 'running' && clock() - new Date(status.started_at) < BUSY_MS) throw fail('ORCHARD_REPOSITORY_BUSY', 'Another customer is analyzing this repository commit', { retryable: true });
  if (status) throw fail('ORCHARD_CALL_UNRESOLVED', 'The repository analysis for this commit was interrupted; reconcile before replay');
  let handle;
  try { handle = await fs.open(statusFile, 'wx', 0o600); }
  catch (error) { if (error.code === 'EEXIST') throw fail('ORCHARD_REPOSITORY_BUSY', 'Another customer started this repository analysis', { retryable: true }); throw error; }
  const started = { status: 'running', started_at: clock().toISOString(), owner: randomUUID() };
  try { await handle.writeFile(JSON.stringify(started)); } finally { await handle.close(); }
  const callsBefore = ai.calls;
  try {
    const evidence = await analyze({ repository, work: path.join(directory, 'work'), ai, context, allowFileProtocol, fetch });
    const body = JSON.stringify(evidence, null, 2);
    await fs.writeFile(evidenceFile, body, { mode: 0o600 });
    await fs.writeFile(statusFile, JSON.stringify({ status: 'completed', evidence_hash: hash(body), started_at: started.started_at, completed_at: clock().toISOString(), model_calls: ai.calls - callsBefore }));
    return { ...evidence, reused: false };
  } catch (error) {
    // Nothing was sent to a model: the next customer may start again.
    if (ai.calls === callsBefore) await fs.rm(statusFile, { force: true });
    else await fs.writeFile(statusFile, JSON.stringify({ status: 'call_unknown', started_at: started.started_at, error: safeError(error) }));
    throw error;
  }
}
