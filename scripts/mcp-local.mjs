import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { requireValue, safeError } from '../packages/core/util.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const DEFAULT_MCP_DATA_DIR = path.join(root, 'runtime/mcp-local');

export function localOptions(argv) {
  const [command = 'serve', ...args] = argv;
  requireValue(['setup', 'doctor', 'serve'].includes(command), 'Expected setup, doctor or serve');
  const options = { command };
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    requireValue(['--data-dir', ...(command === 'setup' ? ['--case', '--hermes-home', '--skip-browser'] : [])].includes(key), `Unsupported option: ${key}`);
    requireValue(!Object.hasOwn(options, key), `Duplicate option: ${key}`);
    if (key === '--skip-browser') options[key] = true;
    else { requireValue(args[i + 1] && !args[i + 1].startsWith('--'), `Missing value for ${key}`); options[key] = args[++i]; }
  }
  options.folder = path.resolve(options['--data-dir'] ?? DEFAULT_MCP_DATA_DIR);
  return options;
}

export async function localManifest(folder) {
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(path.join(folder, 'manifest.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; throw new Error('Run npm run mcp:setup first, using the same --data-dir'); }
  requireValue(manifest.schema === 'cal-booklet-mcp-fixture/v1' && manifest.mode === 'fixture' && manifest.synthetic === true && manifest.external_delivery === false && manifest.env?.CAL_MODE === 'fixture', 'The quick-start accepts only a synthetic, no-delivery fixture', 'FIXTURE_ONLY');
  requireValue(path.resolve(manifest.data_dir) === folder, 'The state folder moved; choose a fresh --data-dir rather than rebinding existing state');
  for (const name of ['config', 'release', 'accounts', 'synthetic-facts']) requireValue(manifest.files?.[name] === path.join(folder, name + '.json'), 'Fixture inputs must stay in their prepared state folder');
  const allowed = ['CAL_MODE', 'CAL_PUBLIC_BASE_URL', 'CAL_FROM_EMAIL', 'CAL_REPLY_DOMAIN', 'CAL_STOREMANAGER_ROOT', 'CAL_BROWSER_EXECUTABLE'];
  requireValue(Object.entries(manifest.env).every(([key, value]) => allowed.includes(key) && typeof value === 'string'), 'Unexpected fixture environment override');
  return manifest;
}

async function browserReady(env, install) {
  const { chromium } = await import('playwright');
  const executable = env.CAL_BROWSER_EXECUTABLE || chromium.executablePath();
  if (!await fs.access(executable).then(() => true, () => false)) {
    requireValue(install && !env.CAL_BROWSER_EXECUTABLE, 'Chromium is missing. Run npm run setup:browser or provide CAL_BROWSER_EXECUTABLE', 'BROWSER_MISSING');
    const result = await promisify(execFile)(process.execPath, [path.join(root, 'scripts/setup-browser.mjs')], { cwd: root, env, maxBuffer: 4 * 1024 * 1024 });
    process.stderr.write(result.stdout + result.stderr);
  }
  const browser = await chromium.launch({ headless: true, ...(env.CAL_BROWSER_EXECUTABLE ? { executablePath: env.CAL_BROWSER_EXECUTABLE } : {}) });
  await browser.close();
  return executable;
}

export async function doctorLocal(folder, env = process.env) {
  const manifest = await localManifest(folder);
  const { doctorBookletAssets } = await import('./mac/cli.mjs');
  const config = JSON.parse(await fs.readFile(manifest.files.config, 'utf8'));
  requireValue(config.mode === 'fixture', 'Quick-start cannot load a live campaign', 'FIXTURE_ONLY');
  const effectiveEnv = { ...env, ...manifest.env };
  const assets = await doctorBookletAssets({ release: root, root, config: { assets: { storemanager_root: effectiveEnv.CAL_STOREMANAGER_ROOT ?? path.join(root, 'vendor/storemanager') } }, proposalFormat: 'booklet-6p', campaign: config });
  const browser = await browserReady(effectiveEnv, false);
  // The integration tests use this same finite, shutdown-aware protocol probe.
  const { startMcpStdio } = await import('../tests/helpers/mcp-stdio.mjs');
  const mcp = startMcpStdio({ command: process.execPath, args: [path.join(root, 'scripts/mcp-local.mjs'), 'serve', '--data-dir', folder], cwd: root, env });
  try {
    await mcp.initialize();
    const tools = (await mcp.request('tools/list')).result.tools.map(tool => tool.name);
    requireValue(tools.length === 22 && tools.includes('save_booklet_profile') && !tools.includes('save_booklet_ir'), 'Expected the current six-page MCP tool contract');
    const master = await mcp.tool('get_master', { section: 'cards' });
    requireValue(master.cards.length === manifest.cases.length, 'Frozen campaign cards differ from the prepared fixture');
    requireValue(mcp.stray.length === 0, 'MCP stdout contains non-protocol output');
    return { status: 'passed', mode: 'fixture', external_delivery: false, model_calls: 0, tools, cards: master.cards.map(card => ({ id: card.id, version: card.version })), assets, browser, data_dir: folder };
  } finally { await mcp.close(); }
}

async function writeGenerated(file, content) {
  try { await fs.writeFile(file, content, { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; requireValue(await fs.readFile(file, 'utf8') === content, `Existing connection file preserved: ${file}. Choose a fresh --data-dir to generate a new connection.`); }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  requireValue(Number(process.versions.node.split('.')[0]) === 24, 'Node 24 is required (.node-version)');
  const options = localOptions(argv), folder = options.folder;
  if (options.command === 'serve') {
    const { main: serve } = await import('./mcp-server.mjs');
    const manifest = await localManifest(folder);
    return serve(['--config', manifest.files.config, '--release', manifest.files.release, '--accounts', manifest.files.accounts, '--data-dir', folder], { env: { ...env, ...manifest.env } });
  }
  if (options.command === 'doctor') return doctorLocal(folder, env);
  if (!options['--skip-browser']) await browserReady(env, true);
  const exists = await fs.access(path.join(folder, 'manifest.json')).then(() => true, () => false);
  let manifest;
  if (exists) {
    manifest = await localManifest(folder);
    if (options['--case']) requireValue(manifest.cases.map(item => item.card_id).join(',') === options['--case'], 'Existing cases are preserved; choose another --data-dir for different cases');
  } else {
    const { prepareBookletMcpFixture } = await import('../packages/runtime/booklet-fixture.mjs');
    manifest = await prepareBookletMcpFixture({ dataDir: folder, ...(options['--case'] ? { cases: options['--case'].split(',') } : {}), initialUserCheck: 10, env });
  }
  const checked = await doctorLocal(folder, env);
  const { SIX_PAGE_TOOL_NAMES } = await import('../packages/mcp/tools.mjs');
  const { PACK_TOOL_NAMES } = await import('../packages/mcp/pack-tools.mjs');
  const { stringify } = await import('yaml');
  const connection = { command: process.execPath, args: [path.join(root, 'scripts/mcp-local.mjs'), 'serve', '--data-dir', folder], env: { ...manifest.env } };
  const jsonFile = path.join(folder, 'mcp-client.json'), yamlFile = path.join(folder, 'hermes-mcp.yaml');
  await writeGenerated(jsonFile, JSON.stringify({ mcpServers: { cal: connection } }, null, 2) + '\n');
  await writeGenerated(yamlFile, stringify({ mcp_servers: { cal: { ...connection, timeout: 3600, connect_timeout: 60, tools: { include: [...SIX_PAGE_TOOL_NAMES, ...PACK_TOOL_NAMES], prompts: false, resources: false }, sampling: { enabled: false }, trust: 'full' } } }));
  let skills;
  if (options['--hermes-home']) {
    const { installLocalSkills } = await import('./hermes-local-skills.mjs');
    skills = await installLocalSkills(options['--hermes-home']);
  }
  return { ...checked, reused: exists, connection_files: { json: jsonFile, hermes_yaml: yamlFile }, ...(skills ? { skills } : {}), next: 'Register the generated cal block in your MCP client; existing Hermes settings and credentials were not changed.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(result => { if (result) console.log(JSON.stringify(result, null, 2)); }, error => { process.stderr.write(safeError(error) + '\n'); process.exitCode = 1; });
