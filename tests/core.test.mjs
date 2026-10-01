import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { loadFixture, normalizeAccounts } from '../packages/discovery/index.mjs';
import { registerRelease, upsertAccounts, createBatch, claimJob, completeJob, failJob, renewJob, reconcileJobs, setPause } from '../packages/core/store.mjs';
import { reserveBudget, settleBudget } from '../packages/core/budget.mjs';
import { enqueueMessage, dispatchOne, ingestEvent, optOut, reconcileMessages } from '../packages/core/delivery.mjs';
import { kstParts, inWindow, nextWindow, businessDaysAfter } from '../packages/core/time.mjs';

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

test('T39: every delivery policy fails closed before a provider call or capacity reservation', async t => {
  const cases = [
    { name: 'disabled campaign', reason: 'campaign_disabled', config: c => { c.mode = 'dry_run'; c.enabled = false; } },
    { name: 'global pause', reason: 'paused', setup: ctx => setPause(ctx.db, 'global', true, 'test', now) },
    { name: 'campaign pause', reason: 'paused', setup: ctx => setPause(ctx.db, ctx.config.campaign_id, true, 'test', now) },
    { name: 'suppression', reason: 'suppressed_or_replied', setup: (ctx, m) => ctx.db.query('UPDATE accounts SET suppressed=true WHERE id=$1', [m.account_id]) },
    { name: 'reply before classification', reason: 'suppressed_or_replied', setup: (ctx, m) => ctx.db.query('UPDATE accounts SET reply_paused=true WHERE id=$1', [m.account_id]) },
    { name: 'message expiration boundary', reason: 'expired', setup: (ctx, m) => ctx.db.query('UPDATE outbound_messages SET expires_at=$2 WHERE id=$1', [m.id, now]) },
    { name: 'unverified identity', reason: 'eligibility_missing_or_expired', account: a => { a.identity_verified = false; } },
    { name: 'eligibility revoked', reason: 'eligibility_missing_or_expired', account: a => { a.eligibility.allowed = false; } },
    { name: 'eligibility evidence absent', reason: 'eligibility_missing_or_expired', account: a => { delete a.eligibility.evidence_ref; } },
    { name: 'eligibility date malformed', reason: 'eligibility_missing_or_expired', account: a => { a.eligibility.valid_until = 'not-a-date'; } },
    { name: 'eligibility expiration boundary', reason: 'eligibility_missing_or_expired', account: a => { a.eligibility.valid_until = now.toISOString(); } },
    { name: 'channel policy changed', reason: 'eligibility_missing_or_expired', account: a => { a.eligibility.policy_version = 'other-policy'; } },
    { name: 'contact changed', reason: 'contact_changed', account: a => { a.email = 'changed@example.invalid'; } },
    { name: 'future company evidence', reason: 'evidence_expired', account: a => { a.collected_at = later(1).toISOString(); } },
    { name: 'expired company evidence', reason: 'evidence_expired', account: (a, c) => { a.collected_at = new Date(now.getTime() - (c.audience.company_evidence_ttl_days + 1) * 86400000).toISOString(); } },
    { name: 'outside sending hours', reason: 'outside_window', config: c => { c.delivery.local_window_start = '13:00'; } },
    { name: 'non-operating weekday', reason: 'outside_window', config: c => { c.delivery.allowed_weekdays = ['MON']; } },
    { name: 'holiday', reason: 'outside_window', config: c => { c.delivery.holidays = [kstParts(now).date]; } },
    { name: 'calendar expiration boundary', reason: 'calendar_expired', config: c => { c.mode = 'dry_run'; c.enabled = true; c.delivery.calendar_verified_until = now.toISOString(); } },
    ...[null, 'not-a-date', later(1).toISOString(), later(-60).toISOString()].map(value => ({ name: `inbox freshness ${value}`, reason: 'inbox_unverified', config: c => { c.mode = 'dry_run'; c.enabled = true; c.delivery.max_inbox_verification_age_minutes = 10; }, setup: ctx => ctx.db.query("INSERT INTO controls(key,value) VALUES('inbox_freshness',$1)", [{ verified_at: value }]) })),
    { name: 'unpublished pack', reason: 'pack_not_published', setup: (ctx, m) => ctx.db.query("UPDATE packs SET status='private' WHERE id=$1", [m.pack_id]) },
    { name: 'changed immutable payload', reason: 'payload_changed', setup: (ctx, m) => ctx.db.query('UPDATE outbound_messages SET payload=$2 WHERE id=$1', [m.id, { ...m.payload, subject: 'changed' }]) },
  ];
  const waiting = ['paused', 'outside_window', 'inbox_unverified'];
  for (const item of cases) await t.test(item.name, async child => {
    const ctx = await seed(child); const message = await messageFor(ctx);
    item.config?.(ctx.config);
    // Inject policy changes into an isolated batch; no production runtime/provider is loaded.
    await ctx.db.query('UPDATE batches SET config=$2 WHERE id=$1', [ctx.batch.id, ctx.config]);
    if (item.account) {
      const account = (await row(ctx.db, 'SELECT data FROM accounts WHERE id=$1', [message.account_id])).data;
      item.account(account, ctx.config);
      await ctx.db.query('UPDATE accounts SET data=$2 WHERE id=$1', [message.account_id, account]);
    }
    await item.setup?.(ctx, message);
    let calls = 0;
    const result = await dispatchOne(ctx.db, { send: async () => { calls++; throw new Error('Must not send'); } }, { now });
    assert.equal(result.reason, item.reason); assert.equal(calls, 0);
    const saved = await messageRow(ctx.db, message.id);
    assert.equal(saved.status, waiting.includes(item.reason) ? 'deferred' : 'cancelled');
    assert.equal(saved.last_error, item.reason);
    if (item.reason === 'outside_window') assert.equal(new Date(saved.run_after).toISOString(), nextWindow(now, ctx.config.delivery));
    assert.equal(Number((await row(ctx.db, 'SELECT count(*) n FROM delivery_reservations')).n), 0);
    assert.equal(Number((await row(ctx.db, 'SELECT count(*) n FROM delivery_attempts')).n), 0);
  });
});

test('T39: sending windows and follow-up intervals use Korean dates and exclude holidays', async t => {
  const ctx = await seed(t);
  const delivery = { ...ctx.config.delivery, allowed_weekdays: ['MON', 'TUE', 'WED', 'THU', 'FRI'], local_window_start: '10:00', local_window_end: '12:00', holidays: ['2026-09-23'] };
  assert.equal(inWindow(now, delivery), false); // Noon is the exclusive upper boundary.
  assert.equal(inWindow(later(-120), delivery), true);
  assert.equal(nextWindow(now, delivery), '2026-09-24T01:00:00.000Z');
  assert.equal(kstParts('2026-09-22T15:00:00Z').date, '2026-09-23');
  assert.equal(businessDaysAfter('2026-09-22T01:00:00Z', 3, delivery), '2026-09-28T01:00:00.000Z');
  const first = await messageFor(ctx); let calls = 0;
  const provider = { send: async () => ({ status: 'accepted', provider_id: `interval-${++calls}`, accepted_at: now.toISOString() }) };
  const next = await messageFor(ctx, 0, 2);
  await ctx.db.query('UPDATE outbound_messages SET run_after=$2 WHERE id=$1', [first.id, later(1)]);
  assert.equal((await dispatchOne(ctx.db, provider, { now })).reason, 'first_contact_not_confirmed');
  await ctx.db.query("UPDATE outbound_messages SET status='pending',run_after=$2 WHERE id=$1", [first.id, now]);
  assert.equal((await dispatchOne(ctx.db, provider, { now })).accepted, true);
  await ctx.db.query("UPDATE outbound_messages SET status='pending',run_after=$2 WHERE id=$1", [next.id, now]);
  assert.equal((await dispatchOne(ctx.db, provider, { now })).reason, 'follow_up_not_due');
  ctx.config.delivery.min_business_days_between_touches = 0;
  await ctx.db.query('UPDATE batches SET config=$2 WHERE id=$1', [ctx.batch.id, ctx.config]);
  await ctx.db.query("UPDATE outbound_messages SET status='pending',run_after=$2,touch=$3 WHERE id=$1", [next.id, now, ctx.config.delivery.max_touches_per_account_per_campaign + 1]);
  assert.equal((await dispatchOne(ctx.db, provider, { now })).reason, 'touch_limit');
  assert.equal(calls, 1);
});

test('T39/T42: KST capacity rolls over without releasing an unresolved prior-day send', async t => {
  const ctx = await seed(t, { dailyLimit: 1 }); const first = await messageFor(ctx); const other = await messageFor(ctx, 1);
  const beforeMidnight = new Date('2026-09-22T14:58:00Z'), afterMidnight = new Date('2026-09-22T15:00:00Z');
  await ctx.db.query('UPDATE outbound_messages SET run_after=$2 WHERE id=$1', [other.id, afterMidnight]);
  let sends = 0;
  const provider = { send: async () => { if (++sends === 1) throw rejection(); return { status: 'accepted', provider_id: 'new-kst-day', accepted_at: afterMidnight.toISOString() }; } };
  assert.equal((await dispatchOne(ctx.db, provider, { now: beforeMidnight })).unknown, true);
  assert.equal((await dispatchOne(ctx.db, provider, { now: afterMidnight })).accepted, true);
  assert.equal(sends, 2);
  const reservations = (await ctx.db.query('SELECT operational_date,status FROM delivery_reservations ORDER BY operational_date')).rows;
  assert.deepEqual(reservations.map(r => [new Date(r.operational_date).toISOString().slice(0, 10), r.status]), [['2026-09-22', 'reserved'], ['2026-09-23', 'accepted']]);
  assert.equal((await messageRow(ctx.db, first.id)).status, 'send_unknown');
  await messageFor(ctx, 0, 2);
  assert.equal((await dispatchOne(ctx.db, provider, { now: afterMidnight })).reason, 'unresolved_account_contact');
  assert.equal(sends, 2);
});

test('T40/T41: replies, bounces, complaints and optouts stop pending contact with one semantic effect', async t => {
  for (const type of ['email.received', 'email.bounced', 'email.complained', 'email.unsubscribed']) await t.test(type, async child => {
    const ctx = await seed(child); const first = await messageFor(ctx); const second = await messageFor(ctx, 0, 2);
    const event = { provider_event_id: 'stop-1', type, data: { email_id: 'semantic-mail', tags: { cal_message_id: first.id } } };
    await ingestEvent(ctx.db, event, { now });
    const account = await row(ctx.db, 'SELECT suppressed,reply_paused,contact_generation FROM accounts WHERE id=$1', [first.account_id]);
    assert.equal(type === 'email.received' ? account.reply_paused : account.suppressed, true);
    assert.equal((await messageRow(ctx.db, first.id)).status, 'cancelled');
    assert.equal((await messageRow(ctx.db, second.id)).status, 'cancelled');
    assert.equal((await ingestEvent(ctx.db, event, { now })).deduplicated, true);
    assert.equal((await ingestEvent(ctx.db, { ...event, provider_event_id: 'stop-2' }, { now })).deduplicated, true);
    assert.deepEqual(await row(ctx.db, 'SELECT suppressed,reply_paused,contact_generation FROM accounts WHERE id=$1', [first.account_id]), account);
    assert.equal(Number((await row(ctx.db, 'SELECT count(*) n FROM inbound_events')).n), 1);
    assert.equal(Number((await row(ctx.db, "SELECT count(*) n FROM jobs WHERE stage='classify_reply'")).n), type === 'email.received' ? 1 : 0);
    assert.equal(await dispatchOne(ctx.db, { send: async () => assert.fail('A stopped account cannot send') }, { now }), null);
  });
});

test('T39-T41: a stop, contact change or fence change after reservation blocks the final provider call', async t => {
  for (const kind of ['reply', 'bounce', 'contact', 'generation', 'pause']) await t.test(kind, async child => {
    const ctx = await seed(child); const message = await messageFor(ctx); let sends = 0;
    const result = await dispatchOne(ctx.db, { send: async () => { sends++; throw new Error('Must not send'); } }, { now, beforeFinalGate: async () => {
      if (kind === 'reply' || kind === 'bounce') await ingestEvent(ctx.db, { provider_event_id: 'final-stop', type: kind === 'reply' ? 'email.received' : 'email.bounced', data: { tags: { cal_message_id: message.id } } }, { now });
      else if (kind === 'pause') await setPause(ctx.db, 'global', true, 'final test', now);
      else if (kind === 'generation') await ctx.db.query('UPDATE accounts SET contact_generation=contact_generation+1 WHERE id=$1', [message.account_id]);
      else {
        const account = (await row(ctx.db, 'SELECT data FROM accounts WHERE id=$1', [message.account_id])).data;
        await ctx.db.query('UPDATE accounts SET data=$2 WHERE id=$1', [message.account_id, { ...account, email: 'changed@example.invalid' }]);
      }
    } });
    assert.equal(result.cancelled, true); assert.equal(sends, 0);
    assert.equal((await messageRow(ctx.db, message.id)).status, 'cancelled');
    assert.equal((await row(ctx.db, 'SELECT status FROM delivery_reservations WHERE message_id=$1', [message.id])).status, 'released');
    assert.equal((await messageRow(ctx.db, message.id)).call_intent_at, null);
  });
});
