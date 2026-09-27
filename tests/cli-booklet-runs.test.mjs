import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const RUN = 'run-0123456789abcdef01234567';

test('booklet-runs-prune CLI lists first and removes only with --apply', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-prune-cli-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const folder = path.join(dataDir, 'booklet-runs', RUN);
  await fs.mkdir(folder, { recursive: true });
  await fs.utimes(folder, new Date('2025-01-01'), new Date('2025-01-01'));
  const invoke = (...args) => {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/cli.mjs'), 'booklet-runs-prune', '--data-dir', dataDir, ...args], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const preview = invoke();
  assert.equal(preview.applied, false);
  assert.deepEqual(preview.candidates.map(item => item.name), [RUN]);
  assert.ok(await fs.stat(folder));
  const applied = invoke('--apply');
  assert.equal(applied.applied, true);
  assert.deepEqual(applied.candidates.map(item => item.name), [RUN]);
  await assert.rejects(fs.stat(folder), { code: 'ENOENT' });
});
