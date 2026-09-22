import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { requireValue } from '../core/util.mjs';

const migrationPath=fileURLToPath(new URL('../../db/migrations/',import.meta.url));
const processAlive = pid => {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; if (error.code === 'EPERM') return true; throw error; }
};
async function fixtureLock(dataDir) {
  await fs.mkdir(dataDir, { recursive: true });
  const realDir = await fs.realpath(dataDir);
  const lock = `${realDir}.cal-lock`, nonce = randomUUID();
  const owner = { pid: process.pid, host: os.hostname(), nonce, createdAt: new Date().toISOString() };
  const candidate = `${lock}.candidate.${nonce}`;
  await fs.mkdir(candidate);
  await fs.writeFile(path.join(candidate, 'owner.json'), JSON.stringify(owner), { mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await fs.rename(candidate, lock); return { directory: realDir, release: async () => {
        const current = JSON.parse(await fs.readFile(path.join(lock, 'owner.json'), 'utf8'));
        requireValue(current.nonce === nonce, 'Fixture lock ownership changed; refusing to release', 'DB_LOCK_LOST');
        await fs.rm(lock, { recursive: true });
      } }; }
      catch (error) { if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error; }
      let previous;
      try { previous = JSON.parse(await fs.readFile(path.join(lock, 'owner.json'), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      requireValue(Number.isInteger(previous.pid) && previous.pid > 0 && previous.nonce && previous.host === os.hostname(), 'Fixture database lock is invalid or belongs to another host; inspect it before recovery', 'DB_LOCK_INVALID');
      requireValue(!processAlive(previous.pid), `Fixture database is already open by PID ${previous.pid}; close that CLI/dev process first`, 'DB_LOCKED');
      // Only one reaper can enter an old owner directory. A contender that races into
      // a new directory checks its nonce before moving anything. An interrupted
      // reaper is deliberately fail-closed: never steal that marker automatically.
      const reaping = path.join(lock, 'reaping');
      try { await fs.mkdir(reaping); }
      catch (error) { if (error.code === 'EEXIST') throw new Error('Fixture lock reclamation already in progress; inspect stale reaping marker'); if (error.code === 'ENOENT') continue; throw error; }
      const observed = JSON.parse(await fs.readFile(path.join(lock, 'owner.json'), 'utf8'));
      if (observed.nonce !== previous.nonce) { await fs.rmdir(reaping); continue; }
      const quarantine = `${lock}.stale.${randomUUID()}`;
      await fs.rename(lock, quarantine);
      await fs.rm(quarantine, { recursive: true });
    }
    throw new Error('Fixture database lock acquisition raced repeatedly; retry');
  } finally { await fs.rm(candidate, { recursive: true, force: true }); }
}
export async function openDatabase({mode='fixture',url,dataDir,testDatabaseUrl}={}) {
  const connection=mode==='fixture'?testDatabaseUrl:url;
  if(!connection) {
    requireValue(mode==='fixture','PostgreSQL DATABASE_URL is required outside fixture mode','CONFIG_REQUIRED');
    const lock=dataDir?await fixtureLock(path.resolve(dataDir)):null;
    let engine;
    try { engine=new PGlite(lock?.directory); await engine.waitReady; }
    catch(error){ try { if(engine)await engine.close(); } catch {} finally { await lock?.release(); } throw error; }
    let closed=false;
    return {
      kind:'pglite', query:(sql,args=[])=>engine.query(sql,args), exec:sql=>engine.exec(sql),
      transaction:fn=>engine.transaction(tx=>fn({query:(sql,args=[])=>tx.query(sql,args),exec:sql=>tx.exec(sql)})),
      async close(){if(closed)return;await engine.close();closed=true;await lock?.release();}
    };
  }
  const pool=new pg.Pool({connectionString:connection,max:8,connectionTimeoutMillis:10000});
  try {await pool.query('SELECT 1');} catch(error){await pool.end();throw error;}
  return {
    kind:'postgres',query:(sql,args=[])=>pool.query(sql,args),exec:sql=>pool.query(sql),
    async transaction(fn) {
      const client=await pool.connect();
      try {await client.query('BEGIN');const result=await fn({query:(sql,args=[])=>client.query(sql,args),exec:sql=>client.query(sql)});await client.query('COMMIT');return result;}
      catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    },
    close:()=>pool.end()
  };
}
export async function migrate(db,{directory=migrationPath}={}) {
  const migrations=[];
  for(const file of (await fs.readdir(directory)).filter(x=>/^\d+.*\.sql$/.test(x)).sort()){
    const version=Number(file.match(/^\d+/)[0]);
    requireValue(Number.isSafeInteger(version)&&version>0&&!migrations.some(item=>item.version===version),'Invalid or duplicate migration version: '+file,'MIGRATION_INVALID');
    const sql=(await fs.readFile(path.join(directory,file),'utf8')).replaceAll('\r\n','\n');
    migrations.push({version,sql,checksum:createHash('sha256').update(sql).digest('hex')});
  }
  migrations.sort((a,b)=>a.version-b.version);
  await db.transaction(async tx=>{
    // The advisory lock also protects first-time schema_migrations creation on PostgreSQL.
    // PGlite serializes transactions on its single engine and has no advisory lock API.
    if(db.kind==='postgres')await tx.query('SELECT pg_advisory_xact_lock($1,$2)',[1128352844,1296648018]);
    await tx.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now(), checksum text)');
    await tx.exec('LOCK TABLE schema_migrations IN EXCLUSIVE MODE');
    await tx.exec('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text');
    const applied=(await tx.query('SELECT version,checksum FROM schema_migrations ORDER BY version')).rows;
    for(const row of applied){
      const migration=migrations.find(item=>item.version===row.version);
      requireValue(migration,'Applied migration is missing from checkout: '+row.version,'MIGRATION_MISSING');
      requireValue(row.checksum,'Legacy migration has no verified checksum: '+row.version+'; recreate disposable fixture or perform a separately reviewed schema adoption','MIGRATION_UNVERIFIED');
      requireValue(row.checksum===migration.checksum,'Applied migration was modified: '+row.version,'MIGRATION_CHANGED');
    }
    for(const migration of migrations){
      if(applied.some(row=>row.version===migration.version))continue;
      await tx.exec(migration.sql);
      await tx.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2) ON CONFLICT(version) DO UPDATE SET checksum=excluded.checksum',[migration.version,migration.checksum]);
    }
  });
}
