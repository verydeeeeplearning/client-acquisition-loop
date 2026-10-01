import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { main, localOptions, localManifest } from '../scripts/mcp-local.mjs';
import { tempDir } from './helpers/booklet-fixture.mjs';
import { hash } from '../packages/core/util.mjs';

test('quick-start options reject unknown, duplicate and missing arguments', () => {
  assert.equal(localOptions([]).command, 'serve');
  assert.equal(localOptions(['setup', '--case', 'GCAF,CR1', '--skip-browser'])['--skip-browser'], true);
  for (const args of [['send'], ['serve', '--case', 'GCAF'], ['setup', '--data-dir'], ['setup', '--case', 'GCAF', '--case', 'CR1'], ['setup', '--reset']]) assert.throws(() => localOptions(args));
});

test('quick-start is idempotent, generates direct-node connections and preserves edited files', async t => {
  const folder = await tempDir(t, 'mcp-local');
  const args = ['setup', '--data-dir', folder, '--case', 'GCAF,CR1', '--skip-browser'];
  const first = await main(args, {});
  assert.equal(first.status, 'passed'); assert.equal(first.reused, false); assert.equal(first.tools.length, 22);
  assert.equal(first.external_delivery, false); assert.equal(first.model_calls, 0);
  const connection = JSON.parse(await fs.readFile(first.connection_files.json, 'utf8')).mcpServers.cal;
  assert.equal(connection.command, process.execPath);
  assert.deepEqual(connection.args.slice(1), ['serve', '--data-dir', folder]);
  const manifest = await localManifest(folder);
  const config = JSON.parse(await fs.readFile(manifest.files.config, 'utf8'));
  assert.equal(config.delivery.initial_user_check_sends, 10);
  const before = Object.fromEntries(await Promise.all(Object.values(manifest.files).map(async file => [file, hash(await fs.readFile(file))])));
  assert.equal((await main(args, {})).reused, true);
  for (const [file, digest] of Object.entries(before)) assert.equal(hash(await fs.readFile(file)), digest);
  await assert.rejects(main(['setup', '--data-dir', folder, '--case', 'GCAF', '--skip-browser'], {}), /Existing cases/);
  await fs.writeFile(first.connection_files.json, 'user connection');
  await assert.rejects(main(args, {}), /Existing connection file preserved/);
  assert.equal(await fs.readFile(first.connection_files.json, 'utf8'), 'user connection');
});

test('quick-start refuses live, relocated and environment-injected manifests', async t => {
  const folder = await tempDir(t, 'mcp-local-invalid');
  await main(['setup', '--data-dir', folder, '--case', 'GCAF', '--skip-browser'], {});
  const file = path.join(folder, 'manifest.json'), original = JSON.parse(await fs.readFile(file, 'utf8'));
  for (const change of [value => value.mode = 'live', value => value.data_dir = path.dirname(folder), value => value.files.config = path.join(folder, '../foreign.json'), value => value.env.DATABASE_URL = 'postgres://not-allowed']) {
    const value = structuredClone(original); change(value); await fs.writeFile(file, JSON.stringify(value));
    await assert.rejects(localManifest(folder));
  }
});
