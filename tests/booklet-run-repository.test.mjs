import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FileRunRepository } from '../packages/booklet/infrastructure/file-run-repository.mjs';

const RUN = 'run-0123456789abcdef01234567';

async function repository(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-runs-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, runs: new FileRunRepository({ dir }) };
}

// Stands in for the renderer: writes a few files into the staged folder and returns their absolute paths.
async function renderInto(outDir) {
  await fs.mkdir(outDir, { recursive: true });
  const files = { html: path.join(outDir, 'booklet.html'), pages: [path.join(outDir, 'page-1.png'), path.join(outDir, 'page-2.png')], pdf: path.join(outDir, 'booklet.pdf') };
  for (const file of [files.html, ...files.pages, files.pdf]) await fs.writeFile(file, path.basename(file));
  return files;
}

test('a committed run keeps its inputs and returns absolute file paths inside the run folder', async t => {
  const { dir, runs } = await repository(t);
  assert.equal(await runs.get(RUN), null);
  const staged = await runs.stage(RUN);
  const files = await renderInto(staged);
  const stored = await runs.commit(RUN, staged, { record: { run_id: RUN, title: 't', files }, ir: { pages: [] }, profile: { schema: 'p' } });
  const base = path.join(dir, RUN);
  assert.deepEqual(stored, {
    run_id: RUN,
    title: 't',
    files: { html: path.join(base, 'render', 'booklet.html'), pages: [path.join(base, 'render', 'page-1.png'), path.join(base, 'render', 'page-2.png')], pdf: path.join(base, 'render', 'booklet.pdf') },
  });
  assert.deepEqual(await runs.get(RUN), stored);
  assert.equal(await fs.readFile(stored.files.pdf, 'utf8'), 'booklet.pdf');
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(base, 'ir.json'), 'utf8')), { pages: [] });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(base, 'profile.json'), 'utf8')), { schema: 'p' });
  // run.json keeps the paths relative to the run folder, so that the data folder can move.
  assert.equal(JSON.parse(await fs.readFile(path.join(base, 'run.json'), 'utf8')).files.html, 'render/booklet.html');
  assert.deepEqual(await fs.readdir(dir), [RUN]);
});

test('the first committed run wins when two previews of the same input finish together', async t => {
  // On Windows the second folder rename fails with EPERM, elsewhere with ENOTEMPTY or EEXIST.
  const { dir, runs } = await repository(t);
  const first = await runs.stage(RUN);
  const second = await runs.stage(RUN);
  assert.notEqual(first, second);
  const a = await runs.commit(RUN, first, { record: { run_id: RUN, title: 'first', files: await renderInto(first) }, ir: {}, profile: {} });
  const b = await runs.commit(RUN, second, { record: { run_id: RUN, title: 'second', files: await renderInto(second) }, ir: {}, profile: {} });
  assert.equal(a.title, 'first');
  assert.deepEqual(b, a);
  assert.deepEqual(await fs.readdir(dir), [RUN]);
});

test('run IDs, staged folders and file paths must stay inside the run repository', async t => {
  const { runs } = await repository(t);
  for (const bad of ['../outside', 'run-XYZ', 'run-0123', `${RUN}/..`, 42]) {
    await assert.rejects(runs.get(bad), { code: 'RUN_ID_INVALID' }, String(bad));
    await assert.rejects(runs.stage(bad), { code: 'RUN_ID_INVALID' }, String(bad));
  }
  const other = await runs.stage('run-ffffffffffffffffffffffff');
  await assert.rejects(runs.commit(RUN, other, { record: {}, ir: {}, profile: {} }), { code: 'RUN_STAGE_INVALID' });
  await assert.rejects(runs.commit(RUN, path.join(os.tmpdir(), 'render'), { record: {}, ir: {}, profile: {} }), { code: 'RUN_STAGE_INVALID' });
  const staged = await runs.stage(RUN);
  await assert.rejects(runs.commit(RUN, staged, { record: { files: { html: path.join(os.tmpdir(), 'booklet.html') } }, ir: {}, profile: {} }), { code: 'RUN_FILE_OUTSIDE' });
  assert.ok(!(await fs.readdir(runs.dir)).includes(path.basename(path.dirname(staged))), 'a refused commit removes its staging folder');
});

test('discard removes a staged folder of the run and refuses other folders', async t => {
  const { dir, runs } = await repository(t);
  const staged = await runs.stage(RUN);
  await renderInto(staged);
  await runs.discard(RUN, staged);
  assert.deepEqual(await fs.readdir(dir), []);
  await assert.rejects(runs.discard(RUN, path.join(os.tmpdir(), 'render')), { code: 'RUN_STAGE_INVALID' });
  await assert.rejects(runs.discard('../x', staged), { code: 'RUN_ID_INVALID' });
});

test('stage removes staging folders that a crashed preview left more than an hour ago', async t => {
  const { dir, runs } = await repository(t);
  const old = path.dirname(await runs.stage(RUN));
  const recent = path.dirname(await runs.stage(RUN));
  const earlier = new Date(Date.now() - 2 * 3600 * 1000);
  await fs.utimes(old, earlier, earlier);
  await runs.stage('run-ffffffffffffffffffffffff');
  const left = await fs.readdir(dir);
  assert.ok(!left.includes(path.basename(old)), 'the old staging folder is removed');
  assert.ok(left.includes(path.basename(recent)), 'a staging folder in use stays');
});

test('an unreadable run.json moves the run folder aside, so that the next preview renders again', async t => {
  const { dir, runs } = await repository(t);
  const staged = await runs.stage(RUN);
  await runs.commit(RUN, staged, { record: { run_id: RUN, title: 'old', files: await renderInto(staged) }, ir: {}, profile: {} });
  await fs.writeFile(path.join(dir, RUN, 'run.json'), '{"run_id": "run-01');
  assert.equal(await runs.get(RUN), null);
  const names = await fs.readdir(dir);
  assert.equal(names.length, 1);
  assert.ok(names[0].startsWith(`.corrupt-${RUN}-`), names[0]);
  const again = await runs.stage(RUN);
  assert.equal((await runs.commit(RUN, again, { record: { run_id: RUN, title: 'new', files: await renderInto(again) }, ir: {}, profile: {} })).title, 'new');
  // Valid JSON that is not a run record counts as unreadable too.
  await fs.writeFile(path.join(dir, RUN, 'run.json'), 'null');
  assert.equal(await runs.get(RUN), null);
  assert.equal((await fs.readdir(dir)).filter(name => name.startsWith(`.corrupt-${RUN}-`)).length, 2);
});

test('30-day run pruning previews first and deletes only old direct run folders on apply', async t => {
  const { dir, runs } = await repository(t);
  const old = [RUN, `.staging-${RUN}-ab12`, `.corrupt-${RUN}-1234`];
  const fresh = 'run-ffffffffffffffffffffffff';
  const other = 'keep-me';
  const now = new Date('2026-09-28T00:00:00Z');
  for (const name of [...old, fresh, other]) await fs.mkdir(path.join(dir, name));
  for (const name of [...old, other]) await fs.utimes(path.join(dir, name), new Date('2026-08-01T00:00:00Z'), new Date('2026-08-01T00:00:00Z'));
  await fs.utimes(path.join(dir, fresh), new Date('2026-09-23T00:00:00Z'), new Date('2026-09-23T00:00:00Z'));
  const preview = await runs.pruneOld({ now });
  assert.equal(preview.applied, false);
  assert.deepEqual(preview.candidates.map(item => item.name), [...old].sort((a, b) => a.localeCompare(b, 'en')));
  assert.ok((await fs.readdir(dir)).includes(RUN));
  const applied = await runs.pruneOld({ now, apply: true });
  assert.deepEqual(applied.candidates.map(item => item.name), preview.candidates.map(item => item.name));
  assert.deepEqual((await fs.readdir(dir)).sort(), [fresh, other].sort());
});
