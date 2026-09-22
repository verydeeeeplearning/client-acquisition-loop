import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { reconcileInbox } from '../packages/core/inbox.mjs';
const start = new Date('2026-09-22T03:00:00Z');
const email = id => ({ id, to: ['reply+token@example.test'], from: 'customer@example.test', subject: id, created_at: start.toISOString() });
async function setup(t) { const db = await openDatabase({ mode: 'fixture' }); t.after(() => db.close()); await migrate(db); return db; }
const control = async (db, key) => (await db.query('SELECT value FROM controls WHERE key=$1', [key])).rows[0]?.value;
const put = (db, key, value) => db.query('INSERT INTO controls(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, value]);
function scanner(db, provider, extra = {}) {
  const events = [];
  return { events, run: overrides => reconcileInbox({ db, provider, clock: () => start, ingestEvent: async (receivedDb, event) => { assert.equal(receivedDb, db); events.push(event); }, ...extra, ...overrides }) };
}
test('first inbox scan exhausts pages before freshness; subsequent head scan stops at prior head', async t => {
  const db = await setup(t); const requests = []; let changed = false;
  const provider = { listReceived: async options => { requests.push(options); return changed ? { data: [email('new'), email('head')], has_more: true } : options.after ? { data: [email('old')], has_more: false } : { data: [email('head')], has_more: true }; }, getReceivedEmail: async id => { assert.equal(await control(db, 'inbox_freshness'), undefined); return email(id); } };
  // Check freshness ordering on the first scan only.
  const scan = scanner(db, provider); const first = await scan.run(); assert.equal(first.status, 'complete'); assert.equal(first.pages, 2);
  assert.deepEqual(requests, [{ limit: 100 }, { after: 'head', limit: 100 }]); assert.equal(scan.events[0].provider_event_id, 'receive:head'); assert.equal(scan.events[0].data.email_id, 'head');
  assert.equal((await control(db, 'inbox_freshness')).verified_at, start.toISOString());
  changed = true; provider.getReceivedEmail = async id => email(id);
  const second = await scan.run(); assert.equal(second.ingested, 1); assert.equal(second.head_id, 'new'); assert.deepEqual(requests.at(-1), { limit: 100 });
});
test('page cap and midscan failures preserve previous cursor and freshness', async t => {
  const db = await setup(t); const previous = { verified_at: '2026-09-21T00:00:00Z' };
  await put(db, 'inbox_cursor', { head_id: 'previous' }); await put(db, 'inbox_freshness', previous);
  const scan = scanner(db, { listReceived: async () => ({ data: [email('new')], has_more: true }), getReceivedEmail: async id => email(id) });
  assert.equal((await scan.run({ maxPages: 1 })).status, 'incomplete');
  assert.equal((await control(db, 'inbox_cursor')).head_id, 'previous'); assert.deepEqual(await control(db, 'inbox_freshness'), previous);
  await assert.rejects(scan.run({ provider: { listReceived: async () => ({ data: [email('new')], has_more: false }), getReceivedEmail: async () => { throw new Error('Network down'); } } }), /Network down/);
  assert.deepEqual(await control(db, 'inbox_freshness'), previous); assert.equal((await control(db, 'inbox_cursor')).owner, undefined);
  await assert.rejects(scan.run({ ingestEvent: async () => { throw new Error('Database failure'); } }), /Database failure/);
  assert.deepEqual(await control(db, 'inbox_freshness'), previous);
});
test('empty inbox establishes coverage without fetching or ingesting messages', async t => {
  const db = await setup(t); const scan = scanner(db, { listReceived: async () => ({ data: [], has_more: false }), getReceivedEmail: async () => assert.fail('No email') });
  assert.deepEqual(await scan.run(), { status: 'complete', pages: 1, ingested: 0, head_id: null }); assert.equal(scan.events.length, 0); assert.ok(await control(db, 'inbox_freshness'));
});
test('overlapping scanner is busy and a stale scanner cannot overwrite its successor', async t => {
  const db = await setup(t); let current = start; let release;
  const pending = new Promise(resolve => { release = resolve; });
  const scan = scanner(db, { listReceived: async () => { await pending; return { data: [], has_more: false }; } }, { clock: () => current });
  const first = scan.run();
  // Wait for its short acquisition transaction to commit, without blocking network in a transaction.
  while (!(await control(db, 'inbox_cursor'))?.owner) await new Promise(resolve => setTimeout(resolve, 1));
  const other = scanner(db, { listReceived: async () => ({ data: [], has_more: false }) }, { clock: () => current });
  assert.equal((await other.run()).status, 'busy');
  current = new Date(start.getTime() + 61000);
  assert.equal((await other.run()).status, 'complete');
  release(); await assert.rejects(first, /lease lost/);
  assert.equal((await control(db, 'inbox_freshness')).verified_at, current.toISOString());
});
test('repeated pages cannot advance coverage; verification time remains scan start', async t => {
  const db = await setup(t); let current = start;
  const provider = { listReceived: async () => ({ data: [email('repeat')], has_more: true }), getReceivedEmail: async id => email(id) };
  const scan = scanner(db, provider, { clock: () => current });
  await assert.rejects(scan.run(), /Repeated/); assert.equal(await control(db, 'inbox_freshness'), undefined);
  provider.listReceived = async () => { current = new Date(start.getTime() + 10000); return { data: [], has_more: false }; };
  await scan.run(); const fresh = await control(db, 'inbox_freshness'); assert.equal(fresh.verified_at, start.toISOString()); assert.equal(fresh.checked_at, current.toISOString());
});
