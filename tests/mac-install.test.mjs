import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { bootstrap, writeAbsent } from '../scripts/mac/bootstrap.mjs';
import { updateCheckout, updateAndDeploy, installRuntime } from '../scripts/mac/cli.mjs';
import { ownedWrite } from '../integrations/hermes/sync.mjs';

test('bootstrap plans without executing commands or writing files', async t => {
  const root = path.join(os.tmpdir(), 'cal-bootstrap-' + Date.now());
  const plan = await bootstrap(['--profile', 'existing', '--runtime-root', root], { runner: () => { throw new Error('must not execute'); } });
  assert.equal(plan.mode, 'plan'); assert.equal(plan.activates_sends, false);
  await assert.rejects(fs.access(root));
  await assert.rejects(bootstrap(['--profile', 'existing', '--runtime-root', process.cwd()]), /outside/);
});
test('bootstrap preserves existing operator files; skill update preserves foreign files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-install-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'host.json');
  assert.equal(await writeAbsent(file, 'original'), 'created');
  assert.equal(await writeAbsent(file, 'replacement'), 'preserved');
  await assert.rejects(ownedWrite(file, 'cal-owned:client-acquisition-loop'), /Foreign/);
  assert.equal(await fs.readFile(file, 'utf8'), 'original');
  const skill = path.join(root, 'skill.md');
  await ownedWrite(skill, 'cal-owned:client-acquisition-loop\nfirst');
  await ownedWrite(skill, 'cal-owned:client-acquisition-loop\nsecond');
  assert.match(await fs.readFile(skill, 'utf8'), /second/);
});
test('bootstrap apply discovers existing profile and versions without installing Hermes', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-bootstrap-apply-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const calls = [];
  const runner = async (binary, args) => {
    calls.push([binary, args]);
    if (args[0] === 'profile') return `Profile: existing\nPath: ${root}/existing-hermes`;
    if (args.includes('model.default')) return JSON.stringify({ value: 'existing/provider-model' });
    if (args[0] === '--version') return binary.endsWith('hermes') ? 'Hermes existing-version' : '10.9.3';
    return args[0] === 'remote' ? 'https://example.invalid/repo' : 'main';
  };
  const options = { platform: 'darwin', arch: 'arm64', runner, discover: async name => path.resolve(root, name) };
  const args = ['--profile', 'existing', '--runtime-root', root, '--apply'];
  const first = await bootstrap(args, options);
  assert.equal(first.activates_sends, false);
  const configPath = path.join(root, 'config/host.production.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  assert.equal(config.hermes.profile_name, 'existing'); assert.equal(config.hermes.required_version, 'Hermes existing-version');
  assert.equal(config.paths.runtime_root, root);
  const campaign = JSON.parse(await fs.readFile(path.join(root, 'config/campaign.production.json'), 'utf8'));
  assert.equal(campaign.enabled, false);
  assert.equal(campaign.models.primary_generation_provider, 'hermes');
  assert.equal(campaign.models.primary_generation_model, 'existing/provider-model');
  assert.equal(first.hermes.observed_model, 'existing/provider-model');
  await fs.writeFile(configPath, 'operator-owned');
  const second = await bootstrap(args, options);
  assert.equal(second.files['config/host.production.json'], 'preserved');
  assert.equal(await fs.readFile(configPath, 'utf8'), 'operator-owned');
  const stringModel = await bootstrap(args, { ...options, runner: (binary, args) => args.includes('model.default') ? JSON.stringify('another-existing-model') : runner(binary, args) });
  assert.equal(stringModel.hermes.observed_model, 'another-existing-model');
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'config/campaign.production.json'), 'utf8')).models.primary_generation_model, 'existing/provider-model');
  const missing = await bootstrap([...args.slice(0, 3), path.join(root, 'missing-model'), '--apply'], { ...options, runner: (binary, args) => { if (args.includes('model.default')) throw new Error('unsupported'); return runner(binary, args); } });
  assert.equal(missing.hermes.observed_model, null);
  assert.ok(missing.missing_initial_values.some(value => value.includes('could not be observed')));
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'missing-model/config/campaign.production.json'), 'utf8')).models.primary_generation_model, null);
  assert.ok(!calls.some(([, args]) => args.includes('install') || args.includes('create')));
});
test('only explicit update pulls pinned clean origin branch using ff-only', async () => {
  const calls = [], config = { paths: { checkout: '/checkout' }, source: { repository_url: 'https://example.invalid/repo', deployment_branch: 'main' } };
  const runner = async (_cmd, args) => { calls.push(args); return args[0] === 'status' ? '' : args[0] === 'remote' ? config.source.repository_url : args[0] === 'branch' ? 'main' : ''; };
  await updateCheckout(config, runner);
  assert.deepEqual(calls.at(-1), ['pull', '--ff-only', 'origin', 'main']);
  await assert.rejects(updateCheckout(config, async () => 'dirty'), /clean/);
  const wrappers = await fs.readFile(new URL('../integrations/hermes/sync.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(wrappers, /git.*pull/);
});
test('update launches deploy in a fresh pinned Node process after pulling', async () => {
  const calls = [], config = { paths: { checkout: path.resolve('checkout') }, source: { repository_url: 'https://example.invalid/repo', deployment_branch: 'main' }, dependencies: { node_binary: process.execPath } };
  await updateAndDeploy(config, '/host.json', { executionEnvironment: {}, runner: async (binary, args) => {
    calls.push({ binary, args });
    if (args[0] === 'remote') return config.source.repository_url;
    if (args[0] === 'branch') return 'main';
    return '';
  } });
  assert.equal(calls.at(-3).args[0], 'pull');
  assert.equal(calls.at(-2).binary, path.join(path.dirname(process.execPath), 'npm'));
  assert.deepEqual(calls.at(-2).args, ['ci', '--ignore-scripts']);
  assert.equal(calls.at(-1).binary, process.execPath);
  assert.deepEqual(calls.at(-1).args, [path.join(config.paths.checkout, 'scripts/mac/cli.mjs'), 'deploy', '--config', '/host.json', '--apply']);
});
test('update dependency installation failure never starts deploy', async () => {
  const calls = [], config = { paths: { checkout: path.resolve('checkout') }, source: { repository_url: 'https://example.invalid/repo', deployment_branch: 'main' }, dependencies: { node_binary: process.execPath, npm_binary: path.resolve('pinned/npm') } };
  await assert.rejects(updateAndDeploy(config, '/host.json', { executionEnvironment: { PATH: 'pinned-node-path' }, runner: async (binary, args, options) => {
    calls.push({ binary, args });
    if (args[0] === 'remote') return config.source.repository_url;
    if (args[0] === 'branch') return 'main';
    if (args[0] === 'ci') { assert.equal(binary, config.dependencies.npm_binary); assert.equal(options.env.PATH, 'pinned-node-path'); throw new Error('dependency installation failed'); }
    return '';
  } }), /dependency installation failed/);
  assert.ok(!calls.some(call => call.args.includes('deploy')));
});
test('install checks readiness after migrate/init and before registering or activating services', async () => {
  const input = { config: { paths: { checkout: path.resolve('repo'), campaign_config: 'campaign.json' } }, configPath: '/host', root: path.resolve('runtime'), secrets: '/secrets', executionEnvironment: {} };
  const calls = [];
  const runner = async (_binary, args) => { calls.push(args[2]); if (args[2] === 'check') throw new Error('not ready'); return '{"readiness":{"ready":false}}'; };
  await assert.rejects(installRuntime(input, { runner, control: async () => { throw new Error('must not register'); } }), /not ready/);
  assert.deepEqual(calls, ['migrate', 'init', 'check']);
  calls.length = 0;
  await installRuntime(input, { runner: async (_binary, args) => { calls.push(args[2]); return ''; }, control: async args => calls.push(args[0]) });
  assert.deepEqual(calls, ['migrate', 'init', 'check', 'setup', 'deploy']);
});
