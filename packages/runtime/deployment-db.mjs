import { openDatabase, migrate as migrateDatabase } from '../db/index.mjs';
import { setPause, reconcileJobs } from '../core/store.mjs';

const terminal = phase => ['completed', 'aborted'].includes(phase);
const phases = new Set(['preparing', 'prepared', 'quiescing', 'drained', 'schema_ready', 'web_ready', 'switching_worker', 'verified', 'completed', 'aborted']);
const lockKey = 'deployment:singleton';
function demand(condition, message) { if (!condition) throw new Error(message); }

export async function createDeploymentAdapter({ databaseUrl, config, clock = () => new Date(), db: injected, heartbeatMs = 30000, leaseMs = 300000, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), provider } = {}) {
  if (!injected && !databaseUrl) throw new Error('Managed PostgreSQL DATABASE_URL is required for deployment');
  const db = injected ?? await openDatabase({ mode: 'live', url: databaseUrl });
  let active = null, timer = null, lost = null, closed = false;
  const now = () => new Date(clock());
  const stopHeartbeat = () => { if (timer) clearInterval(timer); timer = null; };
  async function fence(tx, id, generation) {
    demand(!closed && !lost && active?.id === id && active?.generation === generation, 'Deployment fence lost or adapter closed');
    const timestamp = now(), lease = new Date(+timestamp + leaseMs);
    const singleton = (await tx.query('SELECT * FROM controls WHERE key=$1 FOR UPDATE', [lockKey])).rows[0];
    demand(singleton?.value.id === id && Number(singleton.generation) === generation && singleton.value.owner === active.owner && singleton.value.active === true, 'Deployment singleton fence lost');
    const changed = await tx.query(`UPDATE deployments SET lease_until=$4,updated_at=$5
      WHERE id=$1 AND generation=$2 AND owner=$3 AND lease_until>$5 AND phase NOT IN ('completed','aborted') RETURNING id`, [id, generation, active.owner, lease.toISOString(), timestamp.toISOString()]);
    demand(changed.rows.length === 1, 'Deployment lease expired or ownership was lost');
  }
  const adapter = {
    async acquire(id, owner) {
      demand(!closed && !active, 'Adapter already owns a deployment or is closed');
      demand(typeof id === 'string' && id.length > 0 && owner?.nonce, 'Deployment identity and owner nonce required');
      const ownerText = JSON.stringify(owner), timestamp = now();
      const generation = await db.transaction(async tx => {
        await tx.query('INSERT INTO controls(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING', [lockKey, { active: false }]);
        const singleton = (await tx.query('SELECT * FROM controls WHERE key=$1 FOR UPDATE', [lockKey])).rows[0];
        const unfinished = (await tx.query("SELECT * FROM deployments WHERE phase NOT IN ('completed','aborted') FOR UPDATE")).rows;
        demand(!unfinished.some(row => row.id !== id), 'Another unfinished deployment must be recovered first');
        const previous = (await tx.query('SELECT * FROM deployments WHERE id=$1 FOR UPDATE', [id])).rows[0];
        demand(!previous || !terminal(previous.phase), 'Completed deployment identity cannot be reused');
        demand(!previous || new Date(previous.lease_until) <= timestamp, 'Existing deployment owner lease is still valid');
        const next = Number(singleton.generation) + 1;
        const record = previous?.record ?? { id, phase: 'preparing' };
        Object.assign(record, { id, generation: next, owner });
        await tx.query(`INSERT INTO deployments(id,owner,generation,phase,record,lease_until,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,generation=excluded.generation,record=excluded.record,lease_until=excluded.lease_until,updated_at=excluded.updated_at`,
        [id, ownerText, next, previous?.phase ?? 'preparing', record, new Date(+timestamp + leaseMs).toISOString(), timestamp.toISOString()]);
        await tx.query('UPDATE controls SET value=$2,generation=$3,updated_at=$4 WHERE key=$1', [lockKey, { id, owner: ownerText, active: true }, next, timestamp.toISOString()]);
        return next;
      });
      active = { id, generation, owner: ownerText };
      lost = null;
      timer = setInterval(() => { adapter.assertFence(id, generation).catch(error => { if (active?.id === id && active?.generation === generation) { lost = error; stopHeartbeat(); } }); }, heartbeatMs);
      timer.unref?.();
      return generation;
    },
    async assertFence(id, generation) { await db.transaction(tx => fence(tx, id, generation)); },
    async saveDeployment(record) {
      demand(phases.has(record.phase), 'Unknown deployment phase');
      await db.transaction(async tx => {
        await fence(tx, record.id, record.generation);
        await tx.query('UPDATE deployments SET phase=$3,record=$4,updated_at=$5 WHERE id=$1 AND generation=$2', [record.id, record.generation, record.phase, record, now().toISOString()]);
        if (terminal(record.phase)) await tx.query('UPDATE controls SET value=$2,updated_at=$3 WHERE key=$1', [lockKey, { id: record.id, owner: active.owner, active: false }, now().toISOString()]);
      });
      if (terminal(record.phase)) { stopHeartbeat(); active = null; }
    },
    async unfinished() {
      return (await db.query("SELECT * FROM deployments WHERE phase NOT IN ('completed','aborted') ORDER BY updated_at")).rows.map(row => ({ ...row.record, id: row.id, generation: Number(row.generation), phase: row.phase, owner: JSON.parse(row.owner) }));
    },
    async pause(token) { await ownPause(token, true); },
    async resume(token) { await ownPause(token, false); },
    async drain({ timeoutMs }) {
      demand(Number.isFinite(timeoutMs) && timeoutMs >= 0, 'Drain timeout must be bounded');
      const deadline = Date.now() + timeoutMs;
      do {
        if (active) await adapter.assertFence(active.id, active.generation);
        await reconcileJobs(db, now());
        // Expired command owners cannot complete fenced writes. Leave pending work
        // for the new worker after resume, without replaying it during deployment.
        await db.query("UPDATE commands SET status='pending',owner=NULL,lease_until=NULL,fence=fence+1 WHERE status='running' AND lease_until<=$1", [now().toISOString()]);
        let researchCount=0;
        if((await db.query("SELECT to_regclass('public.research_runs') AS relation")).rows[0].relation){
          await db.query("UPDATE research_runs SET status='interrupted',owner=NULL,lease_until=NULL,fence=fence+1 WHERE status='running' AND lease_until<=$1",[now().toISOString()]);
          researchCount=Number((await db.query("SELECT count(*) n FROM research_runs WHERE status='running'")).rows[0].n);
        }
        const result = await db.query("SELECT (SELECT count(*) FROM jobs WHERE status='running') + (SELECT count(*) FROM commands WHERE status='running') + (SELECT count(*) FROM outbound_messages WHERE status='dispatching') AS count");
        if (Number(result.rows[0].count)+researchCount === 0) return true;
        if (Date.now() >= deadline) return false;
        await sleep(Math.min(1000, deadline - Date.now()));
      } while (true);
    },
    async preflight(manifest) {
      const schema = Number((await db.query('SELECT max(version) AS version FROM schema_migrations')).rows[0].version);
      demand(Number.isInteger(manifest.database_schema?.min) && Number.isInteger(manifest.database_schema?.max) && schema >= manifest.database_schema.min && schema <= manifest.database_schema.max, 'Database schema incompatible with release');
      demand(Array.isArray(manifest.job_contract_versions) && Array.isArray(manifest.stage_implementation_versions), 'Release contract versions missing');
      const outstanding = (await db.query("SELECT DISTINCT contract_version,implementation_version FROM jobs WHERE status NOT IN ('succeeded','cancelled','failed')")).rows;
      demand(outstanding.every(job => manifest.job_contract_versions.includes(job.contract_version) && manifest.stage_implementation_versions.includes(job.implementation_version)), 'Outstanding job contract or implementation is unsupported');
      return { schema, outstanding_versions: outstanding };
    },
    async migrate(manifest) {
      demand(active, 'Migration requires deployment ownership');
      await adapter.assertFence(active.id, active.generation);
      await adapter.preflight(manifest);
      await migrateDatabase(db); // Forward additive project migration only. No rollback API exists here.
      await adapter.assertFence(active.id, active.generation);
      return (await db.query('SELECT version,applied_at FROM schema_migrations ORDER BY version')).rows;
    },
    async readiness() {
      const result = await db.query("SELECT (SELECT max(version) FROM schema_migrations) AS schema,(SELECT count(*) FROM outbound_messages WHERE status='send_unknown') AS send_unknown");
      demand(Number(result.rows[0].schema) >= 1, 'Database schema is not initialized');
      return { database: 'reachable', schema: Number(result.rows[0].schema), send_unknown: Number(result.rows[0].send_unknown) };
    },
    async reconcile() {
      const jobs = await reconcileJobs(db, now());
      const messages = (await db.query("SELECT id,provider_id FROM outbound_messages WHERE status='send_unknown'")).rows;
      const observations = [];
      // A lookup adapter may observe provider state; this path never calls send/POST or guesses acceptance.
      if (provider?.lookup) for (const message of messages) if (message.provider_id) observations.push({ id: message.id, state: await provider.lookup(message.provider_id) });
      return { jobs, unresolved_messages: messages.length, observations };
    },
    async close() { closed = true; stopHeartbeat(); if (!injected) await db.close(); }
  };
  async function ownPause(token, enabled) {
    demand(active && token === `deployment:${active.id}`, 'Can only modify the owned deployment pause token');
    await db.transaction(async tx => {
      await fence(tx, active.id, active.generation);
      // setPause owns a transaction normally. Reuse this already fenced transaction
      // so its work_claim_gate lock and pause update commit atomically with the fence.
      const scoped = { ...tx, transaction: callback => callback(tx) };
      await setPause(scoped, token, enabled, enabled ? 'deployment quiescing' : 'deployment verified or aborted', now());
    });
  }
  return adapter;
}
