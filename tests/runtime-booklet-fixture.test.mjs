import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceFromEnv } from '../packages/runtime/bootstrap.mjs';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { seedBooklet, tempDir } from './helpers/booklet-fixture.mjs';
import { loadBookletFixture, prepareBookletMcpFixture, BOOKLET_FIXTURE_CASES } from '../packages/runtime/booklet-fixture.mjs';
import { APPROVED_BROCHURE_PIN } from '../packages/booklet/product-brochure/render.mjs';
import { hash } from '../packages/core/util.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

test('T01: explicit fixture configuration, release and account files are not replaced by the legacy loader', async t => {
  const ctx = await seedBooklet(t);
  const files = {};
  for (const [name, body] of Object.entries({ config: ctx.config, release: ctx.release, accounts: [] })) {
    files[name] = path.join(ctx.dataDir, `${name}.json`);
    await fs.writeFile(files[name], JSON.stringify(body));
  }
  const service = await createServiceFromEnv({ env: { CAL_MODE: 'fixture' }, configPath: files.config, releasePath: files.release, accountsPath: files.accounts, dataDir: path.join(ctx.dataDir, 'explicit'), inMemory: true });
  t.after(() => service.close());
  assert.equal(service.config.campaign_id, ctx.config.campaign_id);
  assert.equal(service.config.releases.product_release_id, ctx.release.id);
  assert.equal((await service.db.query("SELECT data FROM releases WHERE kind='product'")).rows[0].data.id, ctx.release.id);
  assert.equal((await service.db.query('SELECT count(*)::integer n FROM accounts')).rows[0].n, 0);
});

test('the local fixture can expose six-page account and pack tools without live settings', async t => {
  const env = { CAL_MODE: 'fixture', CAL_FIXTURE_PROPOSAL_FORMAT: 'booklet-6p' };
  const service = await createServiceFromEnv({ env, inMemory: true });
  t.after(() => service.close());
  assert.equal(service.config.mode, 'fixture');
  assert.equal(service.config.releases.proposal_format, 'booklet-6p');
  assert.equal(service.config.releases.summary_total_pages, 6);
  const server = await createCalMcpServer({ db: service.db, config: service.config, dataDir: service.dataDir, env });
  await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  const names = (await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.map(tool => tool.name);
  assert.ok(names.includes('save_booklet_profile'));
  assert.ok(names.includes('preview_booklet'));
  assert.ok(!names.includes('save_booklet_ir'));
});

test('T25: legacy, multi-industry and monthly automatic fixture loading is preserved', async t => {
  for (const suite of [undefined, 'multi-industry', 'monthly-research']) {
    const service = await createServiceFromEnv({ env: { CAL_MODE: 'fixture', ...(suite ? { CAL_FIXTURE_SUITE: suite } : {}) }, inMemory: true, dataDir: await tempDir(t, 'fixture-suite') });
    try {
      assert.equal(service.config.mode, 'fixture');
      assert.ok((await service.db.query('SELECT count(*)::integer n FROM accounts')).rows[0].n > 0);
      if (suite === 'monthly-research') assert.equal(service.config.monthly_research.enabled, true);
      if (suite === 'multi-industry') assert.ok(service.config.audience.industry_ids.length >= 3);
    } finally { await service.close(); }
  }
});

test('T26/T28: explicit input errors never fall back to a default campaign or real recipient', async t => {
  const fixture = await loadBookletFixture({ cases: ['GCAF'] });
  const folder = await tempDir(t, 'explicit-errors');
  const files = Object.fromEntries(['config', 'release', 'accounts'].map(name => [name, path.join(folder, `${name}.json`)]));
  for (const name of Object.keys(files)) await fs.writeFile(files[name], JSON.stringify(fixture[name]));
  const args = { configPath: files.config, releasePath: files.release, accountsPath: files.accounts, dataDir: path.join(folder, 'db-state'), inMemory: true };
  await assert.rejects(createServiceFromEnv({ ...args, env: { CAL_MODE: 'live' } }), /disagree/);
  await assert.rejects(createServiceFromEnv({ ...args, env: { CAL_MODE: 'fixture', CAL_FIXTURE_PROPOSAL_FORMAT: 'booklet-v1' } }), { code: 'CONFIG_MISMATCH' });
  await assert.rejects(createServiceFromEnv({ ...args, env: { CAL_MODE: 'fixture' }, releasePath: path.join(folder, 'missing.json') }), { code: 'ENOENT' });
  await fs.writeFile(files.release, JSON.stringify({ ...fixture.release, id: 'foreign-release' }));
  await assert.rejects(createServiceFromEnv({ ...args, env: { CAL_MODE: 'fixture' } }), { code: 'RELEASE_MISMATCH' });
  await fs.writeFile(files.release, JSON.stringify(fixture.release));
  await fs.writeFile(files.accounts, JSON.stringify([{ ...fixture.accounts[0], email: 'owner@real-company.co.kr' }]));
  await assert.rejects(createServiceFromEnv({ ...args, env: { CAL_MODE: 'fixture' } }), { code: 'FIXTURE_ONLY' });
  await assert.rejects(loadBookletFixture({ publicBaseUrl: 'https://operating-company.example.com/' }), { code: 'FIXTURE_ONLY' });
});

test('T27: the shared factory seeds all seven cases and closes the DB before MCP ownership', async t => {
  const folder = await tempDir(t, 'booklet-prepared');
  const manifest = await prepareBookletMcpFixture({ dataDir: folder });
  assert.deepEqual(manifest.cases.map(item => item.card_id), BOOKLET_FIXTURE_CASES);
  assert.deepEqual(manifest.brochure, APPROVED_BROCHURE_PIN);
  const args = { env: manifest.env, configPath: manifest.files.config, releasePath: manifest.files.release, accountsPath: manifest.files.accounts, dataDir: manifest.data_dir };
  const service = await createServiceFromEnv(args);
  let account;
  try {
    assert.equal(service.config.campaign_id, manifest.campaign_id);
    const states = (await service.db.query('SELECT stage,executor,status FROM jobs')).rows;
    assert.equal(states.filter(job => job.stage === 'research' && job.status === 'queued').length, 7);
    assert.ok(states.every(job => job.stage === 'enrich' || job.stage === 'research'));
    assert.equal((await service.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 0);
    const facts = JSON.parse(await fs.readFile(manifest.files['synthetic-facts'], 'utf8'));
    assert.ok(Object.values(facts).flat().every(fact => !Object.hasOwn(fact, 'synthetic')));
    const { request, tool } = await (await import('./helpers/booklet-fixture.mjs')).connectMcp(await createCalMcpServer({ db: service.db, config: service.config, dataDir: folder, env: manifest.env }));
    assert.equal((await request('tools/list')).result.tools.length, 22);
    const work = await tool('next_work', { stage: 'research' });
    assert.equal(work.claims.length, 1);
    assert.equal((await tool('get_account', { claim_id: work.claims[0].claim_id })).stage, 'research');
    account = (await service.db.query('SELECT id,data FROM accounts ORDER BY id LIMIT 1')).rows[0];
    account.data.eligibility.allowed = false;
    await service.db.query('UPDATE accounts SET data=$2,reply_paused=true WHERE id=$1', [account.id, account.data]);
  } finally { await service.close(); }
  const restarted = await createServiceFromEnv(args);
  try {
    const row = (await restarted.db.query('SELECT data,reply_paused FROM accounts WHERE id=$1', [account.id])).rows[0];
    assert.equal(row.data.eligibility.allowed, false);
    assert.equal(row.reply_paused, true);
  } finally { await restarted.close(); }
  const configHash = hash(await fs.readFile(manifest.files.config));
  await assert.rejects(prepareBookletMcpFixture({ dataDir: folder }), { code: 'FIXTURE_EXISTS' });
  assert.equal(hash(await fs.readFile(manifest.files.config)), configHash);
  const cli = await promisify(execFile)(process.execPath, ['scripts/cli.mjs', 'status', '--config', manifest.files.config, '--release', manifest.files.release, '--accounts', manifest.files.accounts, '--data-dir', folder], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, ...manifest.env }, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  const status = JSON.parse(cli.stdout);
  assert.equal(status.campaign_id, manifest.campaign_id);
  assert.equal(status.mode, 'fixture');
});
