import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DeploymentManager, readJson, runtimeRoot, requireMac, run, currentRelease, verifyRelease } from './deployment.mjs';
import { LaunchdService } from '../../integrations/macos/launchd.mjs';
import { HermesSync } from '../../integrations/hermes/sync.mjs';
import { hostEnvironment } from '../../integrations/macos/worker-launcher.mjs';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';
import { verifyFixedProductBrochure } from '../../packages/booklet/product-brochure/render.mjs';
import { requireValue } from '../../packages/core/util.mjs';

export async function doctorBookletAssets({ release, root, config, proposalFormat, campaign }) {
  if (proposalFormat !== 'booklet-6p') return { checked: false };
  const storeManagerRoot = config.assets?.storemanager_root ?? path.join(root, 'vendor', 'storemanager');
  const assets = new AssetResolver({ root: release, storeManagerRoot });
  const missing = await assets.missing();
  if (missing.length) throw Object.assign(new Error(`Six-page booklet assets are missing: ${missing.map(item => `${item.name} ${item.file}`).join(', ')}`), { code: 'BOOKLET_ASSET_MISSING', missing });
  for (const file of [assets.font, path.resolve(release, assets.shared.R6)]) {
    try {
      const handle = await fs.open(file, 'r');
      try { if ((await handle.stat()).size === 0) throw new Error('empty file'); }
      finally { await handle.close(); }
    } catch (error) { throw Object.assign(new Error(`Six-page booklet asset is unreadable: ${file} (${error.message})`), { code: 'BOOKLET_ASSET_MISSING' }); }
  }
  let brochure;
  if (campaign) {
    const version = campaign.booklet?.product_brochure_version, sha256 = campaign.booklet?.product_brochure_sha256;
    requireValue(version && /^[a-f0-9]{64}$/.test(sha256 ?? ''), 'The six-page campaign requires its fixed product brochure pin', 'PRODUCT_BROCHURE_REQUIRED');
    const verified = await verifyFixedProductBrochure({ root: release, version, pdfSha256: sha256 });
    brochure = { version, sha256, pages: verified.manifest.pages };
  }
  return { checked: true, storemanager_root: storeManagerRoot, ...(brochure ? { brochure } : {}) };
}

export async function main(argv = process.argv.slice(2)) {
  const command = argv[0] ?? 'status';
  if (command === 'init-host' || command === 'bootstrap') { const { bootstrap } = await import('./bootstrap.mjs'); const result = await bootstrap(argv.slice(1)); console.log(JSON.stringify(result, null, 2)); return result; }
  if (!['setup', 'install', 'update', 'deploy', 'doctor', 'logs', 'pause', 'resume', 'start', 'stop', 'schedules-on', 'schedules-off', 'status', 'rollback', 'recover', 'hermes-sync'].includes(command)) throw new Error(`Unknown Mac command ${command}`);
  const configIndex = argv.indexOf('--config');
  const configPath = path.resolve(configIndex < 0 ? 'config/runtime.mac-mini.example.json' : argv[configIndex + 1]);
  const config = await readJson(configPath), root = runtimeRoot(config.paths.runtime_root);
  if (!argv.includes('--apply') && !['status', 'doctor', 'logs'].includes(command)) {
    const plan = { command, mode: 'plan', host: `${process.platform}/${process.arch}`, root, config: configPath, requirements: ['macOS arm64', 'pinned Node/npm/Hermes', 'managed PostgreSQL deployment adapter', 'verified web compatibility', 'host credentials'], effects: command === 'rollback' ? ['pause', 'drain', 'compatibility', 'owned worker switch', 'verify', 'release owned pause; preserve business DB'] : ['target Git snapshot and validation', 'authoritative deployment reconciliation', 'owned services/schedules only'] };
    console.log(JSON.stringify(plan, null, 2)); return plan;
  }
  requireMac();
  if (!config.enabled || config.configuration_status === 'design_example') throw new Error('Configure and enable a real host file before apply');
  if (config.dependencies.node_exact_version !== process.versions.node) throw new Error('Node exact version mismatch');
  if (!path.isAbsolute(config.dependencies.node_binary ?? '') || config.dependencies.node_binary !== process.execPath) throw new Error('Pinned absolute Node executable required');
  const executionEnvironment = hostEnvironment(config);
  const npmCommand = config.dependencies.npm_binary ?? path.join(path.dirname(config.dependencies.node_binary), 'npm');
  if (!path.isAbsolute(npmCommand)) throw new Error('npm_binary must be absolute');
  if (await run(npmCommand, ['--version'], { env: executionEnvironment }) !== config.dependencies.npm_exact_version) throw new Error('npm exact version mismatch');
  const hermes = new HermesSync({ config, root, hostConfig: configPath });
  const hermesInfo = await hermes.inspect();
  if (command === 'install' || command === 'doctor') await hermes.verifyWorkflowCapabilities();
  const launcher = path.join(root, 'control', 'worker-launcher.mjs');
  const service = new LaunchdService({ root, config: configPath, node: process.execPath, launcher, label: config.services.worker_label });
  const emit = value => { console.log(JSON.stringify(value, null, 2)); return value; };
  if (command === 'logs') {
    const result = {};
    for (const name of ['worker.log', 'worker-error.log']) { try { result[name] = (await fs.readFile(path.join(root, 'logs', name), 'utf8')).split('\n').slice(-100).join('\n'); } catch (error) { if (error.code !== 'ENOENT') throw error; result[name] = ''; } }
    return emit(result);
  }
  if (command === 'stop') return emit(await service.stop());
  if (command === 'start') { const release = await currentRelease(root); if (!release) throw new Error('Install a release first'); const manifest = await verifyRelease(release); if (!(await service.status()).loaded) await service.start(); return emit(await service.verify(release, manifest.git_sha)); }
  if (command === 'schedules-on' || command === 'schedules-off') return emit(await hermes.setSchedules(command === 'schedules-on'));
  if (command === 'install') {
    if (await currentRelease(root)) throw new Error('Host already has an installed release; use deploy/update so migration runs under the deployment pause');
    const secrets = path.resolve(root, config.paths.secrets_file);
    if (((await fs.stat(secrets)).mode & 0o077) !== 0) throw new Error('Secrets file must have mode 0600');
    return installRuntime({ config, configPath, root, secrets, executionEnvironment });
  }
  if (command === 'update') { const result = await updateAndDeploy(config, configPath, { executionEnvironment }); console.log(result); return result; }
  if (command === 'setup') {
    await fs.mkdir(path.dirname(launcher), { recursive: true });
    const source = await fs.readFile(new URL('../../integrations/macos/worker-launcher.mjs', import.meta.url));
    try { const existing = await fs.readFile(launcher); if (!existing.equals(source)) throw new Error('Installed control launcher differs; perform a separate reviewed control-tool upgrade'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; await fs.writeFile(launcher, source, { mode: 0o700 }); }
    // Setup preserves the existing profile and writes a launchd definition. Activation is deployment's job.
    const result = { service: await service.setup(), hermes: { profile: hermesInfo.profile, version: hermesInfo.version, preserved: true } };
    console.log(JSON.stringify(result, null, 2)); return result;
  }
  if (command === 'hermes-sync') { const result = await hermes.sync(); console.log(JSON.stringify(result, null, 2)); return result; }
  const secretFile = path.resolve(root, config.paths.secrets_file);
  if (((await fs.stat(secretFile)).mode & 0o077) !== 0) throw new Error('Secrets file must have mode 0600');
  process.loadEnvFile(secretFile);
  if (['doctor', 'pause', 'resume'].includes(command)) {
    const release = await currentRelease(root) ?? path.resolve(config.paths.checkout);
    if (command === 'doctor') {
      const campaign = await readJson(path.resolve(root, config.paths.campaign_config));
      await doctorBookletAssets({ release, root, config, proposalFormat: campaign.releases?.proposal_format, campaign });
    }
    const result = await run(process.execPath, [path.join(release, 'scripts/cli.mjs'), command === 'doctor' ? 'check' : command, '--config', path.resolve(root, config.paths.campaign_config)], { cwd: release, env: { ...hostEnvironment(config), CAL_RUNTIME_ROOT: root, CAL_DATA_DIR: path.join(root, 'data') } });
    console.log(result); return result;
  }
  const { createDeploymentAdapter } = await import('../../packages/runtime/deployment-db.mjs');
  const db = await createDeploymentAdapter({ databaseUrl: process.env.DATABASE_URL, runtimeRoot: root, config });
  try {
    if (command === 'status') {
      const result = { current: await currentRelease(root), service: await service.status(), incomplete: await db.unfinished(), hermes: { version: hermesInfo.version, profile: hermesInfo.profile } };
      console.log(JSON.stringify(result, null, 2)); return result;
    }
    // Web promotion belongs to a configured adapter; no fake successful Vercel handoff.
    const campaign = await readJson(path.resolve(root, config.paths.campaign_config));
    const cloud = campaign.mode === 'live' || campaign.publication?.target === 'cloud';
    let web;
    if (cloud) {
      if (!config.cloud.web_adapter_module) throw new Error('cloud.web_adapter_module required for cloud publication compatibility');
      const webModule = await import(pathToFileURL(path.resolve(root, config.cloud.web_adapter_module)).href);
      web = await webModule.createWebAdapter({ config });
    } else web = { ensureCompatible: async () => ({ mode: 'headless_local', public_delivery: false }), verify: async evidence => { if (evidence.mode !== 'headless_local') throw new Error('Publication mode changed during recovery'); } };
    const runner = (command, args, options = {}) => run(command, args, { ...options, env: { ...(options.env ?? executionEnvironment), PATH: executionEnvironment.PATH } });
    const manager = new DeploymentManager({ root, checkout: path.resolve(config.paths.checkout), db, service, hermes, web, runner, npmCommand, hermesVersion: hermesInfo.version, npmVersion: config.dependencies.npm_exact_version, drainTimeoutMs: config.deployment.drain_timeout_seconds * 1000, validateTarget: release => doctorBookletAssets({ release, root, config, proposalFormat: campaign.releases?.proposal_format, campaign }) });
    const result = command === 'recover' ? await manager.recover() : await manager.deploy({ rollbackSha: command === 'rollback' ? argv[1] : undefined });
    console.log(JSON.stringify(result, null, 2)); return result;
  } finally { await db.close(); }
}
export async function installRuntime({ config, configPath, root, secrets, executionEnvironment }, { runner = run, control = main } = {}) {
  for (const operation of ['migrate', 'init', 'check']) await runner(process.execPath, ['--env-file=' + secrets, path.join(config.paths.checkout, 'scripts/cli.mjs'), operation, '--config', path.resolve(root, config.paths.campaign_config)], { cwd: config.paths.checkout, env: { ...executionEnvironment, CAL_RUNTIME_ROOT: root, CAL_DATA_DIR: path.join(root, 'data') } });
  // check exits nonzero for held readiness. No services/skills/schedules are installed before it succeeds.
  await control(['setup', '--config', configPath, '--apply']);
  return control(['deploy', '--config', configPath, '--apply']);
}
export async function updateAndDeploy(config, configPath, { runner = run, executionEnvironment = hostEnvironment(config) } = {}) {
  await updateCheckout(config, runner);
  const npm = config.dependencies.npm_binary ?? path.join(path.dirname(config.dependencies.node_binary), 'npm');
  if (!path.isAbsolute(npm)) throw new Error('Pinned absolute npm executable required');
  await runner(npm, ['ci', '--ignore-scripts'], { cwd: config.paths.checkout, env: executionEnvironment });
  // Reload all modules from the new checkout; this process still has the old deployment code cached.
  return runner(config.dependencies.node_binary, [path.join(config.paths.checkout, 'scripts/mac/cli.mjs'), 'deploy', '--config', configPath, '--apply'], { cwd: config.paths.checkout, env: executionEnvironment });
}
export async function updateCheckout(config, runner = run) {
  const cwd = path.resolve(config.paths.checkout), source = config.source;
  if (!source.repository_url || !source.deployment_branch) throw new Error('Pin repository URL and deployment branch before update');
  if (await runner('git', ['status', '--porcelain'], { cwd })) throw new Error('Update requires a completely clean checkout');
  if (await runner('git', ['remote', 'get-url', 'origin'], { cwd }) !== source.repository_url) throw new Error('Origin repository URL mismatch');
  if (await runner('git', ['branch', '--show-current'], { cwd }) !== source.deployment_branch) throw new Error('Deployment branch mismatch');
  return runner('git', ['pull', '--ff-only', 'origin', source.deployment_branch], { cwd });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
