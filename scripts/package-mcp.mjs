import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hash, requireValue, safeError } from '../packages/core/util.mjs';
import { verifyRelease } from './mac/deployment.mjs';
import { verifyFixedProductBrochure, APPROVED_BROCHURE_PIN } from '../packages/booklet/product-brochure/render.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const execute = promisify(execFile);
const excluded = /^(?:node_modules|\.git|\.env(?:\..*)?|secrets|logs|\.cache|\.omc|\.omx)$|\.(?:local\.(?:json|ya?ml)|pem|key|log|pid)$/i;

export async function packageMcp(destination = path.join(root, 'runtime/packages')) {
  requireValue(Number(process.versions.node.split('.')[0]) === 24, 'Node 24 is required');
  destination = path.resolve(destination);
  const workspace = await fs.realpath(root), runtime = path.join(workspace, 'runtime');
  const checkOutput = directory => {
    const relative = path.relative(workspace, directory), local = path.relative(runtime, directory);
    const outside = relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
    const inRuntime = local !== '..' && !local.startsWith('..' + path.sep) && !path.isAbsolute(local);
    requireValue(relative !== '' && (outside || inRuntime), 'Package output must be outside the checkout or under runtime/');
  };
  checkOutput(destination);
  await verifyFixedProductBrochure({ version: APPROVED_BROCHURE_PIN.version, pdfSha256: APPROVED_BROCHURE_PIN.sha256 });
  const assets = new AssetResolver({ root });
  requireValue((await assets.missing()).length === 0, 'The bundled font and mascot are required');
  await fs.mkdir(destination, { recursive: true });
  destination = await fs.realpath(destination);
  checkOutput(destination);
  const directory = await fs.mkdtemp(path.join(path.resolve(destination), 'cal-mcp-'));
  const source = path.join(directory, 'source'), files = {};
  const copy = async name => {
    const input = path.join(root, name), stat = await fs.lstat(input);
    requireValue(stat.isFile(), `Package inputs cannot be symlinks: ${name}`);
    const bytes = await fs.readFile(input), target = path.join(source, name);
    await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, bytes);
    files[name.split(path.sep).join('/')] = hash(bytes);
  };
  const walk = async folder => {
    for (const entry of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
      if (excluded.test(entry.name)) continue;
      const name = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(name); else await copy(name);
    }
  };
  for (const folder of ['api', 'apps', 'packages', 'scripts', 'integrations', 'db', 'master', 'assets/fonts', 'fixtures', 'industry-packs', 'agents', 'tests', 'references/orchard-proposal-harness', 'docs']) await walk(folder);
  for (const name of ['package.json', 'package-lock.json', '.node-version', 'release.contract.json', 'README.md', 'references/SOURCES.md', 'vendor/storemanager/README.md', assets.shared.R6, 'output/pdf/product-brochure/product-brochure.pdf', 'output/pdf/product-brochure/manifest.json', 'output/pdf/product-brochure/pdf-check.json']) await copy(name);
  for (const name of await fs.readdir(path.join(root, 'config'))) if (/(?:\.(?:example|default)\.json|^message-cards\.v1\.json)$/.test(name)) await copy(path.join('config', name));
  const manifest = { kind: 'cal_mcp_source_package', built_at: new Date().toISOString(), node: process.version, formal_git_release: false, files };
  await fs.writeFile(path.join(source, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await verifyRelease(source, { kind: manifest.kind });
  const archive = path.join(directory, 'cal-mcp-source.tar.gz');
  await execute('tar', ['-czf', archive, '-C', source, '.'], { maxBuffer: 1024 * 1024 });
  const extracted = path.join(directory, 'verified-extraction'); await fs.mkdir(extracted);
  await execute('tar', ['-xzf', archive, '-C', extracted], { maxBuffer: 1024 * 1024 });
  await verifyRelease(extracted, { kind: manifest.kind });
  const result = { status: 'passed', archive, sha256: hash(await fs.readFile(archive)), files: Object.keys(files).length, source, verified_extraction: extracted, formal_git_release: false, external_delivery: false };
  await fs.writeFile(path.join(directory, 'package-proof.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireValue(process.argv.length === 2 || process.argv.length === 4 && process.argv[2] === '--output', 'Usage: node scripts/package-mcp.mjs [--output directory]');
  packageMcp(process.argv[3]).then(result => console.log(JSON.stringify(result, null, 2)), error => { console.error(safeError(error)); process.exitCode = 1; });
}
