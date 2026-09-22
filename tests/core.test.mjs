import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { loadFixture, normalizeAccounts } from '../packages/discovery/index.mjs';
import { registerRelease, upsertAccounts, createBatch, claimJob, completeJob, failJob, renewJob, reconcileJobs } from '../packages/core/store.mjs';
import { reserveBudget, settleBudget } from '../packages/core/budget.mjs';
import { enqueueMessage, dispatchOne, ingestEvent, optOut, reconcileMessages } from '../packages/core/delivery.mjs';

const now = new Date('2026-09-22T03:00:00.000Z');
const later = minutes => new Date(now.getTime() + minutes * 60000);
async function seed(t, { dailyLimit = 10 } = {}) {
  // Embedded PostgreSQL executes the real migration and SQL transactions. It does not
  // simulate multiple PostgreSQL network sessions or prove production row-lock behavior.
  const db = await openDatabase({ mode: 'fixture' }); t.after(() => db.close()); await migrate(db);
  const fixture = await loadFixture({ now });
  const accounts = normalizeAccounts(fixture.accounts).accounts;
  const config = structuredClone(fixture.config); config.delivery.max_messages_per_day = dailyLimit;
  await registerRelease(db, fixture.release); await upsertAccounts(db, accounts, now);
  const { batch } = await createBatch(db, config, { now });
  const members = (await db.query('SELECT * FROM members WHERE batch_id=$1 ORDER BY account_id', [batch.id])).rows;
  return { db, config, release: fixture.release, accounts, batch, members };
}
async function messageFor(ctx, index = 0, touch = 1) {
  const { db, members, config, release } = ctx; const member = members[index];
  let pack = (await db.query('SELECT * FROM packs WHERE member_id=$1', [member.id])).rows[0];
  if (!pack) {
    pack = { id: `pack-${member.id}`, token: `token-${member.id}` };
    await db.query(`INSERT INTO packs(id,member_id,token,scenario_id,product_release_id,material_id,manifest,status,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,'published',$8)`, [pack.id, member.id, pack.token, release.scenarios[0].id, release.id, release.material.id, { files: [], fixture_only: true }, now]);
  }
  return enqueueMessage(db, { member, pack, config, baseUrl: 'https://fixture.example.test', now, touch });
}
const row = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
const messageRow = (db, id) => row(db, 'SELECT * FROM outbound_messages WHERE id=$1', [id]);
const rejection = (certainty = 'unknown', retryable = false) => Object.assign(new Error('Injected provider failure'), { certainty, retryable });

test('batch period is idempotent and headquarters with multiple brands is selected once globally', async t => {
  const ctx = await seed(t); const { db, config, batch, members } = ctx;
  const again = await createBatch(db, config, { now }); assert.equal(again.reused, true); assert.equal(again.batch.id, batch.id);
  assert.equal(members.length, 2); assert.equal(new Set(members.map(m => m.account_id)).size, 2);
  assert.equal(members.find(m => m.account_id === 'hq-alpine').snapshot.account.brands.length, 2);
  assert.equal(Number((await row(db, 'SELECT count(*) n FROM batches')).n), 1);
  const otherCampaign = { ...config, campaign_id: 'other-campaign' };
  const next = await createBatch(db, otherCampaign, { now });
  assert.equal(Number((await row(db, 'SELECT count(*) n FROM members WHERE batch_id=$1', [next.batch.id])).n), 0);
});

test('release and headquarters identities cannot be overwritten; suppression survives reimport', async t => {
  const { db, release, accounts } = await seed(t);
  await assert.rejects(registerRelease(db, { ...release, title: 'Changed immutable content' }), /immutable|conflict/i);
  assert.equal((await row(db, 'SELECT data FROM releases WHERE id=$1', [release.id])).data.title, release.title);
  const account = accounts.find(a => a.id === 'hq-alpine');
  await assert.rejects(upsertAccounts(db, [{ ...account, name: 'Conflicting legal entity' }], now), /identity/i);
  await db.query('UPDATE accounts SET suppressed=true WHERE id=$1', [account.id]);
  await upsertAccounts(db, [{ ...account, suppressed: false }], now);
  const saved = await row(db, 'SELECT * FROM accounts WHERE id=$1', [account.id]); assert.equal(saved.name, account.name); assert.equal(saved.suppressed, true);
});

test('expired and superseded leases cannot complete, renew, or hold another worker job', async t => {
  const { db } = await seed(t);
  const stale = await claimJob(db, 'worker-old', now); assert.ok(stale);
  await assert.rejects(completeJob(db, stale, { stale: true }, later(6)), /fence/i);
  await assert.rejects(renewJob(db, stale, later(6)), /lease/i);
  await failJob(db, stale, new Error('Late failure'), later(6));
  assert.equal((await row(db, 'SELECT status FROM jobs WHERE id=$1', [stale.id])).status, 'running');
  await reconcileJobs(db, later(6));
  // Isolate the recovered lease from the other fixture member's queued work.
  await db.query("UPDATE jobs SET run_after=$2 WHERE id<>$1", [stale.id, later(60)]);
  const fresh = await claimJob(db, 'worker-new', later(6)); assert.equal(fresh.id, stale.id); assert.ok(Number(fresh.fence) > Number(stale.fence));
  await assert.rejects(completeJob(db, stale, { stale: true }, later(6)), /fence/i);
  await failJob(db, stale, new Error('Old worker failure'), later(6));
  assert.equal((await row(db, 'SELECT owner FROM jobs WHERE id=$1', [fresh.id])).owner, 'worker-new');
  await completeJob(db, fresh, { valid: true }, later(6));
  assert.equal((await row(db, 'SELECT output FROM jobs WHERE id=$1', [fresh.id])).output.valid, true);
  assert.equal(Number((await row(db, "SELECT count(*) n FROM jobs WHERE member_id=$1 AND stage='plan'", [fresh.member_id])).n), 1);
});

test('budget reservation is atomic across scopes and immutable per request; unknown usage stays reserved', async t => {
  const { db } = await seed(t);
  const scopes = [{ id: 'account/a', limit: 1 }, { id: 'batch/b', limit: 2 }];
  assert.deepEqual(await reserveBudget(db, 'call-1', scopes, 0.6), { reused: false });
  assert.deepEqual(await reserveBudget(db, 'call-1', scopes, 0.6), { reused: true });
  await assert.rejects(reserveBudget(db, 'call-1', [{ id: 'account/other', limit: 1 }, scopes[1]], 0.6), /request ID/);
  await assert.rejects(reserveBudget(db, 'call-1', scopes, 0.7), /request ID/);
  // Account fails after the alphabetically earlier scope succeeds: transaction must roll both back.
  await assert.rejects(reserveBudget(db, 'call-2', [{ id: 'a-first', limit: 10 }, scopes[0]], 0.5), /exhausted/);
  assert.equal((await db.query("SELECT * FROM budgets WHERE scope='a-first'")).rows.length, 0);
  assert.equal(Number((await row(db, "SELECT reserved_usd FROM budgets WHERE scope='account/a'")).reserved_usd), 0.6);
  assert.equal((await settleBudget(db, 'call-1', null)).status, 'usage_unknown_reservation_retained');
  await settleBudget(db, 'call-1', 0.2); await settleBudget(db, 'call-1', 0.2);
  const budget = await row(db, "SELECT * FROM budgets WHERE scope='account/a'"); assert.equal(Number(budget.spent_usd), 0.2); assert.equal(Number(budget.reserved_usd), 0);
  await assert.rejects(reserveBudget(db, 'call-1', scopes, 0.6), /request ID/);
});

test('outbox deduplicates same logical touch and concurrent send reservations enforce daily capacity', async t => {
  const ctx = await seed(t, { dailyLimit: 1 }); const first = await messageFor(ctx);
  assert.equal((await messageFor(ctx)).id, first.id); await messageFor(ctx, 1);
  let calls = 0; const provider = { send: async () => ({ status: 'accepted', provider_id: `provider-${++calls}`, accepted_at: now.toISOString() }) };
  const results = await Promise.all([dispatchOne(ctx.db, provider, { now }), dispatchOne(ctx.db, provider, { now })]);
  assert.equal(calls, 1); assert.equal(results.filter(r => r.accepted).length, 1); assert.equal(results.filter(r => r.reason === 'daily_capacity').length, 1);
  assert.equal(Number((await row(ctx.db, "SELECT count(*) n FROM delivery_reservations WHERE status='accepted'")).n), 1);
});

test('unknown send preserves capacity, blocks later same-account contact, and never blindly POSTs', async t => {
  const ctx = await seed(t); const first = await messageFor(ctx); let sends = 0, lookups = 0;
  const provider = { send: async () => { sends++; throw rejection(); }, lookup: async () => { lookups++; return null; } };
  const result = await dispatchOne(ctx.db, provider, { now }); assert.equal(result.unknown, true);
  assert.equal((await messageRow(ctx.db, first.id)).status, 'send_unknown');
  assert.equal((await row(ctx.db, 'SELECT status FROM delivery_reservations WHERE message_id=$1', [first.id])).status, 'reserved');
  const second = await messageFor(ctx, 0, 2);
  assert.equal((await dispatchOne(ctx.db, provider, { now: later(1) })).reason, 'unresolved_account_contact');
  assert.equal((await messageRow(ctx.db, second.id)).status, 'deferred');
  await reconcileMessages(ctx.db, provider, { now: later(10) }); assert.equal(sends, 1); assert.equal(lookups, 0);
  assert.equal((await messageRow(ctx.db, first.id)).status, 'send_unknown');
});

test('suppression committed between reservation and final gate prevents provider call', async t => {
  const ctx = await seed(t); const message = await messageFor(ctx); let sends = 0;
  const result = await dispatchOne(ctx.db, { send: async () => { sends++; throw new Error('Must not execute'); } }, { now, beforeFinalGate: () => optOut(ctx.db, message.optout_token, now) });
  assert.equal(result.cancelled, true); assert.equal(sends, 0);
  assert.equal((await messageRow(ctx.db, message.id)).status, 'cancelled');
  assert.equal((await row(ctx.db, 'SELECT status FROM delivery_reservations WHERE message_id=$1', [message.id])).status, 'released');
});

test('verified correlated event deduplication pauses follow-up before classification runs', async t => {
  const ctx = await seed(t); const message = await messageFor(ctx);
  const event = { provider_event_id: 'signed-event-1', type: 'email.received', created_at: now.toISOString(), data: { email_id: 'inbound-new-id', to: [`reply+${message.reply_token}@reply.example.test`] } };
  const result = await ingestEvent(ctx.db, event, { provider: 'resend', now }); assert.equal(result.account_id, message.account_id);
  const account = await row(ctx.db, 'SELECT * FROM accounts WHERE id=$1', [message.account_id]); assert.equal(account.reply_paused, true);
  assert.equal((await messageRow(ctx.db, message.id)).status, 'cancelled');
  const classification = await row(ctx.db, "SELECT * FROM jobs WHERE stage='classify_reply'"); assert.equal(classification.status, 'queued');
  const second = await ingestEvent(ctx.db, event, { provider: 'resend', now }); assert.equal(second.deduplicated, true);
  assert.equal(Number((await row(ctx.db, 'SELECT contact_generation FROM accounts WHERE id=$1', [message.account_id])).contact_generation), Number(account.contact_generation));
  assert.equal(Number((await row(ctx.db, "SELECT count(*) n FROM jobs WHERE stage='classify_reply'")).n), 1);
});

test('known provider ID reconciles unknown send through read lookup contract only', async t => {
  const ctx = await seed(t); const message = await messageFor(ctx); let sends = 0, lookups = 0;
  await dispatchOne(ctx.db, { send: async () => { sends++; throw rejection(); } }, { now });
  await ctx.db.query('UPDATE outbound_messages SET provider_id=$2 WHERE id=$1', [message.id, 'provider-known']);
  const result = await reconcileMessages(ctx.db, { send: async () => { sends++; throw new Error('No replay'); }, lookup: async id => { lookups++; assert.equal(id, 'provider-known'); return { provider_id: id, status: 'delivered', created_at: now.toISOString() }; } }, { now: later(10) });
  assert.equal(result.confirmed, 1); assert.equal(sends, 1); assert.equal(lookups, 1); assert.equal((await messageRow(ctx.db, message.id)).status, 'accepted');
});

test('definite transient rejection can retry same day with one active capacity reservation', async t => {
  const ctx = await seed(t, { dailyLimit: 1 }); const message = await messageFor(ctx); let calls = 0;
  const provider = { send: async () => { calls++; if (calls === 1) throw rejection('not_accepted', true); return { status: 'accepted', provider_id: 'retry-accepted', accepted_at: later(6).toISOString() }; } };
  assert.equal((await dispatchOne(ctx.db, provider, { now })).rejected, true);
  assert.equal((await row(ctx.db, 'SELECT status FROM delivery_reservations WHERE message_id=$1', [message.id])).status, 'released');
  const result = await dispatchOne(ctx.db, provider, { now: later(6) });
  assert.equal(result.accepted, true); assert.equal(calls, 2); assert.equal((await messageRow(ctx.db, message.id)).status, 'accepted');
  assert.equal(Number((await row(ctx.db, "SELECT count(*) n FROM delivery_reservations WHERE status IN ('reserved','accepted')")).n), 1);
});

test('crash before persisted call intent recovers without sending and may safely dispatch once', async t => {
  const ctx = await seed(t, { dailyLimit: 1 }); const message = await messageFor(ctx); let sends = 0;
  const provider = { send: async () => { sends++; return { status: 'accepted', provider_id: 'after-recovery', accepted_at: later(10).toISOString() }; }, lookup: async () => { throw new Error('No provider ID exists'); } };
  await assert.rejects(dispatchOne(ctx.db, provider, { now, beforeFinalGate: async () => { throw new Error('Simulated process interruption'); } }), /interruption/);
  const interrupted = await messageRow(ctx.db, message.id); assert.equal(interrupted.status, 'dispatching'); assert.equal(interrupted.call_intent_at, null); assert.equal(sends, 0);
  const recovered = await reconcileMessages(ctx.db, provider, { now: later(10) }); assert.equal(recovered.no_call_recovered, 1); assert.equal(sends, 0);
  assert.equal((await messageRow(ctx.db, message.id)).status, 'pending');
  assert.equal((await dispatchOne(ctx.db, provider, { now: later(10) })).accepted, true); assert.equal(sends, 1);
});
