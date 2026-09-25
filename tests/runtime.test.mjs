import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServiceFromEnv } from '../packages/runtime/bootstrap.mjs';
import { createService } from '../packages/core/engine.mjs';
import { claimJob, configCampaign } from '../packages/core/store.mjs';
import { dispatchOne, enqueueMessage } from '../packages/core/delivery.mjs';
import { readiness } from '../packages/core/config.mjs';
const now = new Date('2026-09-22T03:00:00Z');
const one = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
async function runtime(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'cal-runtime-test-'));
  const service = await createServiceFromEnv({ env: { CAL_MODE: 'fixture', CAL_PUBLIC_BASE_URL: 'http://127.0.0.1:4318' }, dataDir, inMemory: true, clock: () => now });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const { batch } = await service.batch();
  return { service, db: service.db, batch, dataDir };
}
async function addOther(ctx, mode = 'fixture') {
  const config = { ...structuredClone(ctx.service.config), campaign_id: 'other-campaign', mode };
  await configCampaign(ctx.db, config);
  await ctx.db.query('INSERT INTO batches(id,campaign_id,period_start,config,release_snapshot,created_at) VALUES($1,$2,$3,$4,$5,$3)', ['other-batch', config.campaign_id, now, config, {}]);
  const member = await one(ctx.db, 'SELECT * FROM members ORDER BY id LIMIT 1');
  await ctx.db.query('INSERT INTO members(id,batch_id,account_id,snapshot) VALUES($1,$2,$3,$4)', ['other-member', 'other-batch', member.account_id, member.snapshot]);
  await ctx.db.query('INSERT INTO jobs(id,unique_key,batch_id,member_id,stage,run_after,expires_at) VALUES($1,$1,$2,$3,$4,$5,$6)', ['other-job', 'other-batch', 'other-member', 'enrich', now, new Date(now.getTime() + 86400000)]);
  return { config, member: await one(ctx.db, "SELECT * FROM members WHERE id='other-member'") };
}
test('runtime job claiming is restricted to requested campaign and batch mode', async t => {
  const ctx = await runtime(t); await addOther(ctx, 'dry_run');
  assert.equal(await claimJob(ctx.db, 'wrong-mode', now, { campaignId: 'other-campaign', mode: 'fixture' }), null);
  const other = await claimJob(ctx.db, 'right-mode', now, { campaignId: 'other-campaign', mode: 'dry_run' }); assert.equal(other.id, 'other-job');
  const own = await claimJob(ctx.db, 'own-worker', now, { campaignId: ctx.service.config.campaign_id, mode: 'fixture' });
  assert.equal(own.batch_id, ctx.batch.id); assert.notEqual(own.id, other.id);
});
test('runtime dispatch cannot consume another campaign or mismatched mode', async t => {
  const ctx = await runtime(t); const other = await addOther(ctx);
  const pack = { id: 'other-pack', token: 'other-pack-token' };
  await ctx.db.query("INSERT INTO packs(id,member_id,token,scenario_id,product_release_id,material_id,manifest,status,created_at) VALUES($1,$2,$3,'scenario','release','material','{}','published',$4)", [pack.id, other.member.id, pack.token, now]);
  const message = await enqueueMessage(ctx.db, { member: other.member, pack, config: other.config, now, baseUrl: 'http://127.0.0.1:4318' });
  let sends = 0; const provider = { send: async () => { sends++; return { status: 'accepted', provider_id: 'scoped-provider', accepted_at: now }; } };
  assert.equal(await dispatchOne(ctx.db, provider, { now, campaignId: ctx.service.config.campaign_id, mode: 'fixture' }), null);
  assert.equal(await dispatchOne(ctx.db, provider, { now, campaignId: other.config.campaign_id, mode: 'live' }), null);
  assert.equal(sends, 0); assert.equal((await one(ctx.db, 'SELECT status FROM outbound_messages WHERE id=$1', [message.id])).status, 'pending');
  assert.equal((await dispatchOne(ctx.db, provider, { now, campaignId: other.config.campaign_id, mode: 'fixture' })).accepted, true); assert.equal(sends, 1);
});
test('enrichment of frozen snapshot preserves newly changed contact and revoked eligibility', async t => {
  const ctx = await runtime(t);
  const member = await one(ctx.db, 'SELECT * FROM members ORDER BY id LIMIT 1');
  const changed = { ...member.snapshot.account, email: 'new-contact@example.com', eligibility: { allowed: false, evidence_ref: 'revoked', valid_until: now.toISOString() } };
  await ctx.db.query('UPDATE accounts SET data=$2 WHERE id=$1', [member.account_id, changed]);
  await ctx.db.query('UPDATE jobs SET run_after=$2 WHERE member_id<>$1', [member.id, new Date(now.getTime() + 60000)]);
  const result = await ctx.service.runOne(); assert.equal(result.status, 'succeeded'); assert.equal(result.stage, 'enrich');
  const saved = (await one(ctx.db, 'SELECT data FROM accounts WHERE id=$1', [member.account_id])).data;
  assert.equal(saved.email, changed.email); assert.deepEqual(saved.eligibility, changed.eligibility);
  assert.equal((await one(ctx.db, 'SELECT snapshot FROM members WHERE id=$1', [member.id])).snapshot.account.email, member.snapshot.account.email);
});
test('durable commands honor pause, campaign scope and immutable request identity', async t => {
  const ctx = await runtime(t); const other = await addOther(ctx);
  const otherService = createService({ db: ctx.db, config: other.config, dataDir: ctx.dataDir, clock: () => now });
  await otherService.command('discover', { request_id: 'other-discovery' });
  await ctx.service.command('feedback', { request_id: 'own-feedback' });
  await ctx.service.command('feedback', { request_id: 'own-feedback' });
  await assert.rejects(ctx.service.command('discover', { request_id: 'own-feedback' }), /reused/);
  await assert.rejects(ctx.service.command('feedback', { request_id: 'own-feedback', extra: true }), /reused/);
  await ctx.service.command('pause', { scope: 'global' }); assert.equal(await ctx.service.processCommand(), null);
  assert.equal((await one(ctx.db, "SELECT status FROM commands WHERE request_id='own-feedback'")).status, 'pending');
  await ctx.service.command('resume', { scope: 'global' });
  const processed = await ctx.service.processCommand(); assert.equal(processed.kind, 'feedback'); assert.equal(processed.error, undefined);
  assert.equal((await one(ctx.db, "SELECT status FROM commands WHERE request_id='own-feedback'")).status, 'completed');
  assert.equal((await one(ctx.db, "SELECT status FROM commands WHERE request_id='other-discovery'")).status, 'pending');
  assert.equal(await ctx.service.processCommand(), null);
});
test('nonfixture readiness requires storage, link, model and documented per-call reservation', async t => {
  const { service } = await runtime(t); const config = structuredClone(service.config);
  config.mode = 'dry_run'; config.models.jev_rollout = 'disabled'; config.models.primary_generation_model = 'configured-hermes-model';
  config.publication.target='cloud';
  config.budgets.max_generation_call_reservation = 0.1; config.budgets.cost_bound_evidence_ref = 'policy:test-cap';
  const env = { DATABASE_URL: 'postgres://unused', HERMES_PROFILE: 'configured', CAL_S3_BUCKET: 'bucket', CAL_S3_REGION: 'region', AWS_ACCESS_KEY_ID: 'unused', AWS_SECRET_ACCESS_KEY: 'unused', CAL_LINK_SECRET: 'x'.repeat(32), CAL_PUBLIC_BASE_URL: 'https://portal.example.test' };
  const release = { fixture_only: false, approved_at: now.toISOString() };
  assert.equal(readiness(config, env, { release, now }).ready, true);
  for (const key of ['CAL_S3_REGION', 'CAL_LINK_SECRET']) { const missing = { ...env }; delete missing[key]; const result = readiness(config, missing, { release, now }); assert.equal(result.ready, false); assert.ok(result.issues.some(issue => issue.includes(key))); }
  for (const change of [c => c.models.primary_generation_model = '', c => delete c.budgets.max_generation_call_reservation, c => delete c.budgets.cost_bound_evidence_ref]) { const changed = structuredClone(config); change(changed); assert.equal(readiness(changed, env, { release, now }).ready, false); }
  config.releases.proposal_harness_enabled=true;
  config.agents.enabled=true;
  config.budgets.max_account_ai_spend=2;
  config.budgets.max_harness_ai_calls=20;
  config.budgets.max_harness_customer_reservation=0.1;
  release.source_repository={url:'https://github.com/example/product',commit:'a'.repeat(40)};
  env.OPENAI_API_KEY='test-key';env.OPENAI_MODEL='approved-model';
  assert.equal(readiness(config,env,{release,now}).ready,true);
  for(const key of ['OPENAI_API_KEY','OPENAI_MODEL']){const missing={...env};delete missing[key];assert.equal(readiness(config,missing,{release,now}).ready,false);}
  assert.equal(readiness(config,env,{release:{...release,source_repository:undefined},now}).ready,false);
  const noBudget=structuredClone(config);delete noBudget.budgets.max_harness_customer_reservation;
  assert.equal(readiness(noBudget,env,{release,now}).ready,false);
  const category=structuredClone(config);
  category.releases.proposal_harness_enabled=false;
  category.releases.proposal_format='category-v1';category.releases.summary_total_pages=6;
  const categoryRelease={...release,features:[{id:'care',status:'released'}],scenarios:[{id:'fitness-care',pain_area:'customer_care',feature_ids:['care']}],industry_packs:{fitness:{scenario_ids:['fitness-care'],feature_ids:['care']}}};
  assert.equal(readiness(category,env,{release:categoryRelease,now}).ready,true);
  const unmapped=structuredClone(categoryRelease);delete unmapped.scenarios[0].pain_area;
  assert.equal(readiness(category,env,{release:unmapped,now}).ready,false);
});
