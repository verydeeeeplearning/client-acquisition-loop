import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { createDeploymentAdapter } from '../packages/runtime/deployment-db.mjs';
import { paused, setPause } from '../packages/core/store.mjs';

// The fixture database carries every repository migration, so the schema range comes from the release contract.
const contract = JSON.parse(await fs.readFile(new URL('../release.contract.json', import.meta.url), 'utf8'));
const manifest = { database_schema: contract.database_schema, job_contract_versions: ['1'], stage_implementation_versions: ['1'] };
async function fixture(t) {
  const db = await openDatabase(); await migrate(db); t.after(() => db.close());
  let time = new Date('2026-09-22T00:00:00Z');
  const adapters = [];
  const make = async () => { const value = await createDeploymentAdapter({ db, clock: () => time, heartbeatMs: 600000 }); adapters.push(value); return value; };
  t.after(async () => { for (const adapter of adapters) await adapter.close(); });
  return { db, make, advance: ms => { time = new Date(+time + ms); } };
}
test('PostgreSQL deployment singleton rejects another owner and stale fence after lease recovery', async t => {
  const f = await fixture(t), first = await f.make(), other = await f.make();
  const gen = await first.acquire('deploy-a', { nonce: 'first' });
  await first.saveDeployment({ id: 'deploy-a', generation: gen, phase: 'quiescing', candidate: '/candidate' });
  await assert.rejects(other.acquire('deploy-a', { nonce: 'other' }), /still valid/);
  await assert.rejects(other.acquire('deploy-b', { nonce: 'other' }), /unfinished/);
  f.advance(300001);
  const next = await other.acquire('deploy-a', { nonce: 'other' }); assert.ok(next > gen);
  await assert.rejects(first.assertFence('deploy-a', gen), /fence lost/);
  const record = (await other.unfinished())[0]; assert.equal(record.candidate, '/candidate'); assert.equal(record.generation, next);
  await other.assertFence('deploy-a', next);
});
test('deployment pause is independently owned and terminal save stops further fenced writes', async t => {
  const f = await fixture(t), adapter = await f.make();
  await setPause(f.db, 'global', true);
  const gen = await adapter.acquire('a', { nonce: 'owner' });
  await adapter.pause('deployment:a');
  await assert.rejects(adapter.resume('deployment:other'), /owned/);
  await adapter.resume('deployment:a');
  assert.equal(await paused(f.db, 'campaign'), true);
  await adapter.saveDeployment({ id: 'a', generation: gen, phase: 'completed' });
  assert.deepEqual(await adapter.unfinished(), []);
  await assert.rejects(adapter.assertFence('a', gen), /fence lost/);
  const next = await adapter.acquire('b', { nonce: 'next' }); assert.ok(next > gen);
  await adapter.close(); await assert.rejects(adapter.assertFence('b', next), /closed/);
});
test('preflight checks real schema and outstanding job versions; drain respects running work', async t => {
  const f = await fixture(t), adapter = await f.make();
  await adapter.preflight(manifest);
  await assert.rejects(adapter.preflight({ ...manifest, database_schema: { min: 4, max: 4 } }), /schema/);
  await f.db.query(`INSERT INTO jobs(id,unique_key,stage,contract_version,implementation_version,status,run_after,expires_at) VALUES('j','j','render','2','old','running',now(),now()+interval '1 day')`);
  await assert.rejects(adapter.preflight(manifest), /unsupported/);
  assert.equal(await adapter.drain({ timeoutMs: 0 }), false);
  await f.db.query("UPDATE jobs SET status='succeeded' WHERE id='j'");
  await adapter.preflight(manifest); assert.equal(await adapter.drain({ timeoutMs: 0 }), true);
  assert.equal((await adapter.readiness()).database, 'reachable');
});
test('fenced additive migration and lease renewal keep current owner; absent live database refuses', async t => {
  const f = await fixture(t), adapter = await f.make();
  const gen = await adapter.acquire('a', { nonce: 'owner' });
  f.advance(200000); await adapter.assertFence('a', gen);
  f.advance(200000); await adapter.assertFence('a', gen);
  assert.equal((await adapter.migrate(manifest))[0].version, 1);
  const result = await adapter.reconcile(); assert.equal(result.unresolved_messages, 0);
  await assert.rejects(createDeploymentAdapter({}), /DATABASE_URL/);
});
test('drain waits for live durable commands and fences expired commands without replay', async t => {
  const f = await fixture(t), adapter = await f.make();
  await f.db.query("INSERT INTO commands(id,request_id,kind,input,status,owner,fence,lease_until,created_at) VALUES('cmd','request','feedback','{}','running','old',3,$1,$2)", ['2026-09-22T00:05:00Z', '2026-09-22T00:00:00Z']);
  assert.equal(await adapter.drain({ timeoutMs: 0 }), false);
  f.advance(300001);
  assert.equal(await adapter.drain({ timeoutMs: 0 }), true);
  const command = (await f.db.query("SELECT * FROM commands WHERE id='cmd'")).rows[0];
  assert.equal(command.status, 'pending'); assert.equal(command.owner, null); assert.equal(Number(command.fence), 4);
});
test('automatic heartbeat renews a long preparation lease and terminal phase stops renewal', async t => {
  const db = await openDatabase(); await migrate(db);
  let time = new Date('2026-09-22T00:00:00Z');
  const adapter = await createDeploymentAdapter({ db, clock: () => time, heartbeatMs: 10 });
  t.after(async () => { await adapter.close(); await db.close(); });
  const generation = await adapter.acquire('heartbeat', { nonce: 'heartbeat-owner' });
  time = new Date(+time + 200000);
  let renewed = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    const row = (await db.query("SELECT lease_until FROM deployments WHERE id='heartbeat'")).rows[0];
    if (+new Date(row.lease_until) === +time + 300000) { renewed = true; break; }
  }
  assert.equal(renewed, true);
  await adapter.saveDeployment({ id: 'heartbeat', generation, phase: 'completed' });
  const before = (await db.query("SELECT lease_until FROM deployments WHERE id='heartbeat'")).rows[0].lease_until;
  time = new Date(+time + 200000); await new Promise(resolve => setTimeout(resolve, 30));
  const after = (await db.query("SELECT lease_until FROM deployments WHERE id='heartbeat'")).rows[0].lease_until;
  assert.equal(+new Date(before), +new Date(after));
});

test('drain includes standalone monthly research and fences its expired owner',async t=>{
  const f=await fixture(t),adapter=await f.make();
  await f.db.query("INSERT INTO campaigns(id,config,config_hash) VALUES('monthly','{}','fixture')");
  await f.db.query("INSERT INTO research_runs(id,campaign_id,period,config,release_snapshot,taxonomy,owner,fence,lease_until,started_at) VALUES('r','monthly','2026-09','{}','{}','{}','old-worker',1,$1,$2)",['2026-09-22T00:05:00Z','2026-09-22T00:00:00Z']);
  assert.equal(await adapter.drain({timeoutMs:0}),false);
  f.advance(300001);assert.equal(await adapter.drain({timeoutMs:0}),true);
  const run=(await f.db.query("SELECT * FROM research_runs WHERE id='r'")).rows[0];
  assert.equal(run.status,'interrupted');assert.equal(run.owner,null);assert.equal(Number(run.fence),2);
});
