import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { openDatabase, migrate } from '../packages/db/index.mjs';

async function temporary(t) { const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cal db tests ')); t.after(()=>fs.rm(dir,{recursive:true,force:true})); return dir; }
test('persistent PGlite prevents concurrent owners and releases on close/reopen',async t=>{
  const dir=path.join(await temporary(t),'data');
  const first=await openDatabase({dataDir:dir});
  try {
    await migrate(first);await first.query("INSERT INTO controls(key,value) VALUES('persisted','{}')");
    await assert.rejects(openDatabase({dataDir:dir}),/already open by PID/);
  } finally {await first.close();}
  const next=await openDatabase({dataDir:dir});
  try {assert.equal((await next.query("SELECT count(*)::int n FROM controls WHERE key='persisted'")).rows[0].n,1);}
  finally {await next.close();}
});
test('crashed fixture owner is reclaimed once and competing open cannot steal replacement',async t=>{
  const dir=path.join(await temporary(t),'data');
  const url=new URL('../packages/db/index.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',`import {openDatabase,migrate} from ${JSON.stringify(url)}; const db=await openDatabase({dataDir:process.argv[1]}); await migrate(db); console.log('READY'); setInterval(()=>{},1000);`,dir],{stdio:['ignore','pipe','pipe']});
  t.after(()=>{if(child.exitCode===null)child.kill();});
  await new Promise((resolve,reject)=>{let output='';child.stdout.on('data',data=>{output+=data;if(output.includes('READY'))resolve();});child.on('error',reject);child.on('exit',code=>reject(new Error('Child exited before ready: '+code)));});
  const exited=once(child,'exit');child.kill('SIGKILL');await exited;
  const attempts=await Promise.allSettled([openDatabase({dataDir:dir}),openDatabase({dataDir:dir})]);
  const success=attempts.filter(item=>item.status==='fulfilled');
  assert.equal(success.length,1);assert.equal(attempts.filter(item=>item.status==='rejected').length,1);
  await success[0].value.close();
});
test('failed PGlite initialization releases the fixture process lock',async t=>{
  const dir=path.join(await temporary(t),'data');await fs.mkdir(dir);await fs.writeFile(path.join(dir,'PG_VERSION'),'invalid-version');
  await assert.rejects(openDatabase({dataDir:dir}));
  await assert.rejects(fs.access(dir+'.cal-lock'),{code:'ENOENT'});
});
test('migrations run once, detect tampering, and roll back failed migrations',async t=>{
  const directory=await temporary(t),db=await openDatabase();t.after(()=>db.close());
  const file=path.join(directory,'001_first.sql');
  const sql="CREATE TABLE effect(n integer); INSERT INTO effect VALUES(1);";
  await fs.writeFile(file,sql);await migrate(db,{directory});await migrate(db,{directory});
  assert.equal((await db.query('SELECT count(*)::int n FROM effect')).rows[0].n,1);
  await fs.writeFile(file,sql+'\n-- changed');await assert.rejects(migrate(db,{directory}),/modified/);
  await fs.writeFile(file,sql);await fs.writeFile(path.join(directory,'002_bad.sql'),'INSERT INTO effect VALUES(2); SELECT nonexistent_column FROM effect;');
  await assert.rejects(migrate(db,{directory}));assert.equal((await db.query('SELECT count(*)::int n FROM effect')).rows[0].n,1);
});
test('current initial migration is compatible and legacy checksumless rows fail closed',async t=>{
  const db=await openDatabase();t.after(()=>db.close());await migrate(db);await migrate(db);
  assert.match((await db.query('SELECT checksum FROM schema_migrations WHERE version=1')).rows[0].checksum,/^[a-f0-9]{64}$/);
  await db.query('UPDATE schema_migrations SET checksum=NULL WHERE version=1');
  await assert.rejects(migrate(db),/no verified checksum/);
});
