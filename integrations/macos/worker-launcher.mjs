import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const runtimeRoot = value => path.resolve(value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value);
const currentRelease = root => fs.realpath(path.join(root, 'current'));
const requireMac = () => { if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('macOS arm64 required'); };

export function hostEnvironment(config, base = process.env) {
  if (config.deployment_role !== 'mac_mini_production_worker') throw new Error('Host deployment_role must be mac_mini_production_worker');
  if (!path.isAbsolute(config.hermes?.binary ?? '') || !/^[A-Za-z0-9_-]+$/.test(config.hermes?.profile_name ?? '')) throw new Error('Absolute Hermes binary and named profile required');
  if (!path.isAbsolute(config.dependencies?.node_binary ?? '')) throw new Error('Absolute Node binary required');
  return { ...base, CAL_DEPLOYMENT_ROLE: config.deployment_role, HERMES_COMMAND: config.hermes.binary, HERMES_PROFILE: config.hermes.profile_name, PATH: [path.dirname(config.dependencies.node_binary), base.PATH ?? '/usr/bin:/bin'].join(path.delimiter) };
}
export async function main() {
requireMac();
const configPath = process.argv[process.argv.indexOf('--config') + 1];
if (!configPath || configPath === process.argv[0]) throw new Error('--config is required');
const config = await readJson(configPath), root = runtimeRoot(config.paths.runtime_root);
const release = await currentRelease(root);
if (!release) throw new Error('No finalized active release');
const manifest = await readJson(path.join(release, 'release-manifest.json'));
const secrets = path.resolve(root, config.paths.secrets_file);
const stat = await fs.stat(secrets);
if ((stat.mode & 0o077) !== 0) throw new Error('Secrets file must have mode 0600');
process.loadEnvFile(secrets);
const env = { ...hostEnvironment(config), CAL_RUNTIME_ROOT: root, CAL_DATA_DIR: path.join(root, 'data'), CAL_RELEASE_SHA: manifest.git_sha, CAL_RELEASE_PATH: release, PLAYWRIGHT_BROWSERS_PATH: path.join(release, '.browsers') };
process.chdir(release);
// execve preserves launchd PID; the worker itself reports evidence and checks DB deployment pauses.
process.execve(process.execPath, [process.execPath, path.join(release, 'scripts', 'cli.mjs'), 'worker', '--config', path.resolve(root, config.paths.campaign_config)], env);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
