import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { packageMcp } from '../scripts/package-mcp.mjs';
import { tempDir } from './helpers/booklet-fixture.mjs';

test('source package includes runtime modules, lockfile and approved assets, not local state or secrets', async t => {
  const privateDocs = await fs.mkdtemp(fileURLToPath(new URL('../docs/mcp-package-private-', import.meta.url)));
  t.after(() => fs.rm(privateDocs, { recursive: true, force: true }));
  for (const name of ['.omc', '.omx']) {
    await fs.mkdir(`${privateDocs}/${name}/state`, { recursive: true });
    await fs.writeFile(`${privateDocs}/${name}/state/model.jsonl`, '{"private_test_state":true}\n');
  }
  const result = await packageMcp(await tempDir(t, 'mcp-package'));
  assert.equal(result.status, 'passed'); assert.equal(result.external_delivery, false);
  const manifest = JSON.parse(await fs.readFile(result.verified_extraction + '/release-manifest.json', 'utf8'));
  for (const file of ['packages/runtime/bootstrap.mjs', 'packages/runtime/booklet-fixture.mjs', 'scripts/mcp-local.mjs', 'tests/helpers/mcp-stdio.mjs', 'package-lock.json', 'output/pdf/product-brochure/product-brochure.pdf', 'docs/runbooks/mcp-quickstart.md']) assert.ok(manifest.files[file], file);
  assert.ok(Object.keys(manifest.files).some(file => file.startsWith('vendor/storemanager/') && file.endsWith('.png')));
  assert.ok(Object.keys(manifest.files).every(file => !/^runtime\/|(?:^|\/)(?:node_modules|\.git|\.env[^/]*|secrets|logs|\.omc|\.omx)(?:\/|$)|\.(?:pem|key|local\.json|local\.ya?ml|log|pid)$/i.test(file)));
  assert.ok(!Object.keys(manifest.files).some(file => file.startsWith('output/') && !['product-brochure.pdf', 'manifest.json', 'pdf-check.json'].some(name => file === 'output/pdf/product-brochure/' + name)));
  await assert.rejects(packageMcp(fileURLToPath(new URL('../packages/not-an-output', import.meta.url))), /Package output/);
  if (process.platform === 'win32') await assert.rejects(packageMcp(fileURLToPath(new URL('../packages/not-an-output', import.meta.url)).toUpperCase()), /Package output/);
});
