import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { loadFixture, normalizeAccounts } from '../packages/discovery/index.mjs';
import { registerRelease, upsertAccounts, createBatch, claimJob } from '../packages/core/store.mjs';
import { runRecordedAgent } from '../packages/core/agent-journal.mjs';
import { recordedDecision } from '../packages/core/decision-journal.mjs';
import { createService } from '../packages/core/engine.mjs';
import { FixtureRoleRunner } from '../packages/agents/index.mjs';

const now = new Date('2026-09-22T03:00:00Z');
const row = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
async function seed(t) {
  const db = await openDatabase({ mode: 'fixture' }); t.after(() => db.close()); await migrate(db);
  const fixture = await loadFixture({ now }), config = structuredClone(fixture.config);
  config.agents = { ...config.agents, enabled: true }; config.runtime.max_content_repairs = 1;
  const accounts = normalizeAccounts(fixture.accounts).accounts;
  await registerRelease(db, fixture.release); await upsertAccounts(db, accounts, now);
  const { batch } = await createBatch(db, config, { now });
  const member = await row(db, 'SELECT * FROM members WHERE batch_id=$1 ORDER BY id LIMIT 1', [batch.id]);
  const input = { account: member.snapshot.account, release: fixture.release, industry: fixture.release.industry_packs[member.snapshot.account.industry_id], scenario: fixture.release.scenarios[0] };
  return { db, config, batch, member, input, release: fixture.release };
}

test('recorded agents reuse checkpoints without another call and reject changed inputs', async t => {
  const ctx = await seed(t), fixture = new FixtureRoleRunner(); let calls = 0;
  const args = { ...ctx, runner: { run: async request => { calls++; return fixture.run(request); } }, role: 'research', contextKey: 'cache', clock: () => now };
  const first = await runRecordedAgent(args), second = await runRecordedAgent(args);
  assert.equal(calls, 1); assert.equal(first.reused, false); assert.equal(second.reused, true); assert.equal(first.run_id, second.run_id);
  await assert.rejects(runRecordedAgent({ ...args, input: { ...ctx.input, decision: 'changed' } }), { code: 'AGENT_INPUT_CHANGED' });
  assert.equal(calls, 1);
});

test('recorded agents reject stale leases before calls and fence changes after calls', async t => {
  const ctx = await seed(t), job = await claimJob(ctx.db, 'test-owner', now); let calls = 0;
  const args = { ...ctx, job, runner: { run: async request => { calls++; return new FixtureRoleRunner().run(request); } }, role: 'research', clock: () => now };
  await assert.rejects(runRecordedAgent({ ...args, job: { ...job, fence: Number(job.fence) + 1 } }), { code: 'FENCE_LOST' }); assert.equal(calls, 0);
  args.runner.run = async request => { calls++; await ctx.db.query('UPDATE jobs SET fence=fence+1 WHERE id=$1', [job.id]); return new FixtureRoleRunner().run(request); };
  await assert.rejects(runRecordedAgent(args), { code: 'FENCE_LOST' }); assert.equal(calls, 1);
  assert.equal((await row(ctx.db, 'SELECT status FROM agent_runs')).status, 'call_unknown');
});

test('ambiguous agent failure retains budget reservation and cannot be replayed blindly', async t => {
  const ctx = await seed(t); ctx.config.mode = 'dry_run'; ctx.config.budgets.max_generation_call_reservation = 0.1;
  let calls = 0;
  const args = { ...ctx, runner: { run: async () => { calls++; throw new Error('transport interrupted'); } }, role: 'research', contextKey: 'unknown', clock: () => now };
  await assert.rejects(runRecordedAgent(args), /transport interrupted/);
  const trace = await row(ctx.db, 'SELECT * FROM agent_runs'); assert.equal(trace.status, 'call_unknown'); assert.ok(trace.budget_reservation_id);
  const budgets = (await ctx.db.query('SELECT reserved_usd,spent_usd FROM budgets')).rows;
  assert.ok(budgets.length >= 2); assert.ok(budgets.every(b => Number(b.reserved_usd) === 0.1 && Number(b.spent_usd) === 0));
  await assert.rejects(runRecordedAgent(args), { code: 'AGENT_CALL_UNRESOLVED' }); assert.equal(calls, 1);
});

test('invalid schema records a failed checkpoint and replays its error deterministically', async t => {
  const ctx = await seed(t); let calls = 0;
  const args = { ...ctx, runner: { run: async () => { calls++; return { output: { invented: true } }; } }, role: 'research', contextKey: 'invalid', clock: () => now };
  await assert.rejects(runRecordedAgent(args), { code: 'INVALID_AGENT_OUTPUT' });
  const trace = await row(ctx.db, 'SELECT * FROM agent_runs'); assert.equal(trace.status, 'failed'); assert.equal(trace.output, null);
  await assert.rejects(runRecordedAgent(args), { code: 'INVALID_AGENT_OUTPUT' }); assert.equal(calls, 1);
});

async function planService(t, alwaysRepair) {
  const ctx = await seed(t), fixture = new FixtureRoleRunner(), calls = [];
  const research = (await fixture.run({ role: 'research', input: ctx.input })).output;
  const strategy = (await fixture.run({ role: 'strategy', input: { ...ctx.input, research } })).output;
  await ctx.db.query('UPDATE members SET research=$2,strategy=$3 WHERE id=$1', [ctx.member.id, research, strategy]);
  await ctx.db.query('DELETE FROM jobs');
  await ctx.db.query("INSERT INTO jobs(id,unique_key,batch_id,member_id,stage,contract_version,run_after,expires_at) VALUES('plan-job','plan-job',$1,$2,'plan','2',$3,$4)", [ctx.batch.id, ctx.member.id, now, new Date(now.getTime() + 86400000)]);
  const dataDir = await mkdtemp(join(tmpdir(), 'cal-agent-workflow-')); t.after(() => rm(dataDir, { recursive: true, force: true }));
  let reviews = 0;
  const agents = { run: async request => {
    calls.push(request);
    const result = await fixture.run(request);
    if (request.role === 'review' && (++reviews === 1 || alwaysRepair)) result.output = { verdict: 'repair', issues: [{ field: 'context', reason: '업무 가설을 더 명확히 표현해 주세요.' }], repair_instructions: '업무 가설을 더 명확히 표현해 주세요.' };
    return result;
  } };
  const service = createService({ db: ctx.db, config: ctx.config, agents, dataDir, env: { CAL_PUBLIC_BASE_URL: 'http://127.0.0.1:4318' }, clock: () => now, renderPdf: false });
  return { ...ctx, service, calls };
}

test('plan writer/reviewer repairs once and checkpoints both iterations before downstream work', async t => {
  const ctx = await planService(t, false), result = await ctx.service.runOne();
  assert.equal(result.status, 'succeeded'); assert.deepEqual(ctx.calls.map(c => c.role), ['proposal', 'review', 'proposal', 'review']);
  assert.ok(ctx.calls[2].input.previous_plan); assert.equal(ctx.calls[2].input.review.verdict, 'repair'); assert.ok(ctx.calls[2].input.repair_instructions);
  const runs = (await ctx.db.query('SELECT role,iteration,status FROM agent_runs ORDER BY iteration,role')).rows;
  assert.equal(runs.length, 4); assert.ok(runs.every(r => r.status === 'completed')); assert.deepEqual(runs.map(r => r.iteration), [0, 0, 1, 1]);
  assert.equal((await row(ctx.db, "SELECT output FROM jobs WHERE id='plan-job'")).output.repairs, 1);
  assert.ok((await row(ctx.db, 'SELECT plan FROM members WHERE id=$1', [ctx.member.id])).plan);
  assert.equal((await row(ctx.db, "SELECT count(*)::integer n FROM jobs WHERE member_id=$1 AND stage='outreach'", [ctx.member.id])).n, 1);
});

test('exhausted reviewer repairs hold the member and create no downstream job', async t => {
  const ctx = await planService(t, true), result = await ctx.service.runOne();
  assert.equal(result.status, 'held'); assert.equal(ctx.calls.length, 4);
  const member = await row(ctx.db, 'SELECT status,plan FROM members WHERE id=$1', [ctx.member.id]); assert.equal(member.status, 'held'); assert.equal(member.plan, null);
  assert.equal((await row(ctx.db, "SELECT count(*)::integer n FROM jobs WHERE member_id=$1 AND stage<>'plan'", [ctx.member.id])).n, 0);
  assert.equal((await row(ctx.db, 'SELECT count(*)::integer n FROM agent_runs')).n, 4);
});

test('JEV checkpoint reuses the exact decision/confidence and rejects changed input', async t => {
  const ctx = await seed(t), job = await claimJob(ctx.db, 'decision-owner', now); let calls = 0;
  job.config.budgets.max_decision_call_reservation = 0.01;
  const decision = { answers: { scenario: { choice: ctx.input.scenario.id, confidence: 0.87 } }, usage: { input_tokens: 20, output_tokens: 4 } };
  const args = { db: ctx.db, job, state: { facts: ctx.input.account.facts }, questions: { scenario: { type: 'choice' } }, clock: () => now, client: { model: 'fixture-jev', decide: async () => { calls++; return decision; } } };
  assert.deepEqual(await recordedDecision(args), decision); assert.deepEqual(await recordedDecision(args), decision); assert.equal(calls, 1);
  assert.equal((await row(ctx.db, 'SELECT response FROM decisions')).response.answers.scenario.confidence, 0.87);
  await assert.rejects(recordedDecision({ ...args, state: { changed: true } }), { code: 'DECISION_INPUT_CHANGED' }); assert.equal(calls, 1);
});

test('ambiguous JEV call retains reservations and never issues a second request', async t => {
  const ctx = await seed(t), job = await claimJob(ctx.db, 'decision-owner', now); let calls = 0;
  job.config.budgets.max_decision_call_reservation = 0.01;
  const args = { db: ctx.db, job, state: {}, questions: {}, clock: () => now, client: { model: 'fixture-jev', decide: async () => { calls++; throw new Error('JEV transport interrupted'); } } };
  await assert.rejects(recordedDecision(args), /JEV transport interrupted/);
  assert.equal((await row(ctx.db, 'SELECT response FROM decisions')).response.state, 'call_unknown');
  const budgets = (await ctx.db.query('SELECT reserved_usd,spent_usd FROM budgets')).rows; assert.equal(budgets.length, 3);
  assert.ok(budgets.every(b => Number(b.reserved_usd) === 0.01 && Number(b.spent_usd) === 0));
  await assert.rejects(recordedDecision(args), { code: 'DECISION_CALL_UNRESOLVED' }); assert.equal(calls, 1);
});

test('JEV monthly reservation uses the Korean operating month at the UTC boundary', async t => {
  const ctx = await seed(t), boundary = new Date('2026-09-30T16:00:00Z');
  await ctx.db.query('UPDATE jobs SET expires_at=$1', [new Date('2026-10-02T00:00:00Z')]);
  const job = await claimJob(ctx.db, 'decision-owner', boundary); assert.ok(job); job.config.budgets.max_decision_call_reservation = 0.01;
  await recordedDecision({ db: ctx.db, job, state: {}, questions: {}, clock: () => boundary, client: { model: 'fixture-jev', decide: async () => ({ answers: { scenario: { choice: 'insufficient_evidence', confidence: 0.9 } }, usage: { input_tokens: 1, output_tokens: 1 } }) } });
  assert.deepEqual((await ctx.db.query("SELECT scope FROM budgets WHERE scope LIKE 'month:%'")).rows.map(b => b.scope), ['month:2026-10']);
});

async function outreachService(t, alwaysInvalid) {
  const ctx = await planService(t, false), fixture = new FixtureRoleRunner(), calls = [];
  const plan = (await fixture.run({ role: 'proposal', input: ctx.input })).output;
  await ctx.db.query('UPDATE members SET plan=$2 WHERE id=$1', [ctx.member.id, plan]);
  await ctx.db.query("UPDATE jobs SET stage='outreach' WHERE id='plan-job'");
  let drafts = 0;
  const agents = { run: async request => {
    calls.push(request); const result = await fixture.run(request);
    if (request.role === 'outreach' && (++drafts === 1 || alwaysInvalid)) result.output = { unsupported: true };
    return result;
  } };
  const dataDir = await mkdtemp(join(tmpdir(), 'cal-outreach-repair-')); t.after(() => rm(dataDir, { recursive: true, force: true }));
  const service = createService({ db: ctx.db, config: ctx.config, agents, dataDir, env: { CAL_PUBLIC_BASE_URL: 'http://127.0.0.1:4318' }, clock: () => now, renderPdf: false });
  return { ...ctx, service, calls };
}

test('invalid outreach output consumes a bounded repair then valid draft and review pass', async t => {
  const ctx = await outreachService(t, false), result = await ctx.service.runOne(); assert.equal(result.status, 'succeeded');
  assert.deepEqual(ctx.calls.map(c => c.role), ['outreach', 'outreach', 'review']); assert.ok(ctx.calls[1].input.repair_instructions);
  const runs = (await ctx.db.query('SELECT role,iteration,status FROM agent_runs ORDER BY iteration,role')).rows;
  assert.deepEqual(runs, [{ role: 'outreach', iteration: 0, status: 'failed' }, { role: 'outreach', iteration: 1, status: 'completed' }, { role: 'review', iteration: 1, status: 'completed' }]);
  assert.ok((await row(ctx.db, 'SELECT outreach FROM members WHERE id=$1', [ctx.member.id])).outreach);
});

test('repeated invalid outreach holds at repair limit without review or downstream jobs', async t => {
  const ctx = await outreachService(t, true), result = await ctx.service.runOne(); assert.equal(result.status, 'held');
  assert.deepEqual(ctx.calls.map(c => c.role), ['outreach', 'outreach']);
  const member = await row(ctx.db, 'SELECT status,outreach FROM members WHERE id=$1', [ctx.member.id]); assert.equal(member.status, 'held'); assert.equal(member.outreach, null);
  assert.equal((await row(ctx.db, "SELECT count(*)::integer n FROM jobs WHERE member_id=$1 AND stage<>'outreach'", [ctx.member.id])).n, 0);
  assert.equal((await row(ctx.db, "SELECT count(*)::integer n FROM agent_runs WHERE status='failed'")).n, 2);
});
