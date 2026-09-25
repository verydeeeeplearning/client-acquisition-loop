// Intentionally stdlib-only: runs immediately after git clone, before npm ci.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run, requireMac } from './deployment.mjs';

export async function findExecutable(name, env = process.env) {
  for (const directory of (env.PATH ?? '').split(path.delimiter)) {
    const file = path.resolve(directory, name);
    try { await fs.access(file, fs.constants.X_OK); if ((await fs.stat(file)).isFile()) return file; } catch {}
  }
  throw new Error(`Install or expose existing ${name} on PATH before bootstrap`);
}
export async function writeAbsent(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { await fs.writeFile(file, content, { flag: 'wx', mode: 0o600 }); return 'created'; }
  catch (error) { if (error.code === 'EEXIST') return 'preserved'; throw error; }
}
export async function bootstrap(argv = process.argv.slice(2), { runner = run, platform = process.platform, arch = process.arch, discover = findExecutable } = {}) {
  const option = name => { const index = argv.indexOf(name); return index < 0 ? undefined : argv[index + 1]; };
  const checkout = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const rawRoot = option('--runtime-root') ?? path.join(os.homedir(), 'Library', 'Application Support', 'ClientAcquisitionLoop');
  const root = path.resolve(rawRoot.startsWith('~/') ? path.join(os.homedir(), rawRoot.slice(2)) : rawRoot);
  const relative = path.relative(checkout, root);
  if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('Runtime root must be outside the Git checkout');
  const profile = option('--profile');
  if (!profile || !/^[A-Za-z0-9_-]+$/.test(profile)) throw new Error('--profile must name an existing Hermes profile');
  if (!argv.includes('--apply')) return { mode: 'plan', checkout, root, profile, effects: ['discover existing executables and profile', 'create missing host/campaign/env.example outside checkout; preserve existing files'], activates_sends: false };
  requireMac(platform, arch);
  if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Use Node 24 for bootstrap');
  const npm = await discover('npm'), hermes = await discover('hermes'), git = await discover('git');
  const version = await runner(hermes, ['--version']);
  const show = await runner(hermes, ['profile', 'show', profile]);
  const home = show.match(/^\s*(?:Path|Home):\s+(.+)$/m)?.[1]?.trim();
  if (!home) throw new Error('Official hermes profile show did not resolve an existing profile home');
  const host = JSON.parse(await fs.readFile(path.join(checkout, 'config/runtime.mac-mini.example.json'), 'utf8'));
  Object.assign(host, { enabled: true, configuration_status: 'configured' });
  Object.assign(host.paths, { checkout, runtime_root: root });
  Object.assign(host.dependencies, { node_binary: process.execPath, node_exact_version: process.versions.node, npm_binary: npm, npm_exact_version: await runner(npm, ['--version']) });
  Object.assign(host.hermes, { binary: hermes, profile_name: profile, required_version: version, reuse_or_create_profile: false });
  host.cloud.web_adapter_module = path.join(checkout, 'scripts', 'mac', 'web-adapter.mjs');
  host.source.repository_url = await runner(git, ['remote', 'get-url', 'origin'], { cwd: checkout });
  host.source.deployment_branch = await runner(git, ['branch', '--show-current'], { cwd: checkout });
  const campaign = JSON.parse(await fs.readFile(path.join(checkout, 'config/campaign.example.json'), 'utf8'));
  let observedModel = null;
  try {
    const response = JSON.parse(await runner(hermes, ['-p', profile, 'config', 'get', 'model.default', '--json'], { timeout: 15000 }));
    const value = typeof response === 'string' ? response : response?.value;
    if (typeof value === 'string' && value.trim()) observedModel = value.trim();
  } catch { /* Missing/unsupported setting remains an explicit operator input. */ }
  if (observedModel) Object.assign(campaign.models, { primary_generation_provider: 'hermes', primary_generation_model: observedModel });
  campaign.mode = 'dry_run'; campaign.enabled = false;
  campaign.publication = { ...campaign.publication, target: 'local', enabled: false };
  const files = {};
  for (const [file, value] of [[host.paths.host_config, host], [host.paths.campaign_config, campaign]]) files[file] = await writeAbsent(path.join(root, file), JSON.stringify(value, null, 2) + '\n');
  const example = '# Copy to runtime.env and chmod 600; fill actual values. Never commit secrets.\nCAL_MODE=dry_run\nCAL_ENVIRONMENT=production\nDATABASE_URL=\nCAL_LINK_SECRET=\nCAL_RELEASE_FILE=\nJEV_API_KEY=\n# Orchard Harness analyzes the approved private product repo per customer.\nOPENAI_API_KEY=\nOPENAI_MODEL=\nRESEND_API_KEY=\nRESEND_WEBHOOK_SECRET=\nCAL_FROM_EMAIL=\nCAL_REPLY_DOMAIN=\n# Required only for cloud publication:\n# CAL_PUBLIC_BASE_URL=https://your-cloud-host\nCAL_S3_BUCKET=\nCAL_S3_REGION=\nCAL_S3_ENDPOINT=\nAWS_ACCESS_KEY_ID=\nAWS_SECRET_ACCESS_KEY=\n';
  files['secrets/runtime.env.example'] = await writeAbsent(path.join(root, 'secrets/runtime.env.example'), example);
  return { mode: 'applied', campaign_scaffold: { enabled: false, mode: 'dry_run', publication_target: 'local', note: 'Operator must replace actual product/policy/credential placeholders and explicitly enable the campaign before install passes readiness' }, root, files, hermes: { binary: hermes, version, profile, home, observed_model: observedModel, preserved: true }, missing_initial_values: ['secrets/runtime.env: DATABASE_URL, CAL_LINK_SECRET, CAL_RELEASE_FILE (approved product JSON)', 'campaign: actual industry/source, product and policy IDs, cost bounds; enable only after configuring', ...(!observedModel ? ['campaign.models: existing Hermes model could not be observed; set primary_generation_provider and primary_generation_model'] : []), 'Hermes profile timezone Asia/Seoul and running existing gateway for schedules'], next: `npm ci; npm run install:mac -- --config "${path.join(root, host.paths.host_config)}" --apply`, activates_sends: false };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) bootstrap().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
