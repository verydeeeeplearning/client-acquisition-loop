import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureResponse } from '../fixtures/booklet/product-detail/upstream.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = process.env.CAL_STOREMANAGER_ROOT || path.join(root, 'runtime/content-ideation-storemanager');
const output = path.join(root, 'assets/screens');
const evidence = path.join(root, 'fixtures/booklet/product-detail');
const scratch = path.join(root, 'runtime/product-detail-capture');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const secret = 'local-booklet-capture-only';
const definitions = [
  ['SA01','today','/today',['F01'],'owner'],
  ['SA02','approvals','/notifications/approvals',['APR'],'owner'],
  ['SA03','assistant','/today',['AST'],'owner'],
  ['SA04','standards','/ops/standards',['HQ'],'owner'],
  ['SA05','checklist','/ops/checklist-status',['F02'],'owner'],
  ['SA06','tasks','/ops/tasks',['TSK'],'owner'],
  ['SA07','schedule','/ops/schedule',['F03'],'owner'],
  ['SA08','attendance','/ops/attendance',['F04'],'owner'],
  ['SA09','margin','/store/margin',['F05'],'owner'],
  ['SA10','inventory','/store/inventory',['F07'],'owner'],
  ['SA11','inquiries','/store/inquiries',['F08'],'owner'],
  ['SA12','incidents','/store/incidents',['F09'],'owner'],
  ['SA13','campaigns','/store/campaigns',['F10'],'owner'],
  ['SA14','grants','/store/grants',['F06'],'owner'],
  ['SA15','onboarding','/onboarding',['ONB'],'owner'],
  ['SA16','data-return','/settings/data-return',['SUP'],'owner'],
];

await fs.mkdir(output, { recursive: true });
await fs.mkdir(scratch, { recursive: true });
const commit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const tree = execFileSync('git', ['-C', source, 'ls-tree', '-rz', commit, '--', 'web'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const sourceChecks = [];
for (const row of tree) {
  const [metadata, file] = row.split('\t');
  if (!/\.(tsx?|css|json)$/.test(file) || file === 'web/next-env.d.ts') continue;
  const bytes = await fs.readFile(path.join(source, file));
  const normalized = Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
  const hash = createHash('sha1').update(`blob ${normalized.length}\0`).update(normalized).digest('hex');
  if (hash !== metadata.split(' ')[2]) throw new Error(`Product source differs from pinned commit: ${file}`);
  sourceChecks.push({ file, blob: hash });
}
const stage = await fs.mkdtemp(path.join(scratch, 'screens-'));
await fs.writeFile(path.join(stage, 'capture-source.json'), `${JSON.stringify({ commit, normalization: 'CRLF to LF', excluded_generated_file: 'web/next-env.d.ts', checked_files: sourceChecks.length, digest: sha(JSON.stringify(sourceChecks)) }, null, 2)}\n`);
const pending = new Set();
const fixtureServer = http.createServer((request, response) => {
  const value = request.method === 'GET' ? captureResponse(request.url) : undefined;
  if (value === undefined) pending.add(`${request.method} ${request.url.split('?')[0]}`);
  response.writeHead(value === undefined ? 503 : 200, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value ?? { detail: 'capture_fixture_not_configured' }));
});
const fixturePort = await listen(fixtureServer);
const probe = http.createServer();
const port = await listen(probe);
await new Promise(resolve => probe.close(resolve));
let log = '';
const child = spawn(process.execPath, [path.join(source, 'web/node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], {
  cwd: path.join(source, 'web'), windowsHide: true,
  env: { ...process.env, NODE_ENV: 'development', E2E_MOCK: '1', E2E_TEST_SECRET: secret, STOREOS_API_URL: `http://127.0.0.1:${fixturePort}`, NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '', STOREOS_HIDE_DEV_INDICATOR: '1' },
  stdio: ['ignore','pipe','pipe'],
});
child.stdout.on('data', chunk => { log += chunk; });
child.stderr.on('data', chunk => { log += chunk; });
let browser;
const manifest = [];
try {
  const deadline = Date.now() + 180_000;
  while (!log.includes('Ready in')) {
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`Capture server did not start: ${log.slice(-4000)}`);
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  console.log(`Capturing product UI on loopback port ${port}`);
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 2 });
  const origin = `http://127.0.0.1:${port}`;
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const login = await context.request.post(`${origin}/api/test/session`, { data: { email: 'demo-operator', role: 'owner', secret } });
  if (!login.ok()) throw new Error(`Local session failed: ${login.status()}`);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  for (const [id, name, route, features, role] of definitions) {
    console.log(`${id} ${route}`);
    await page.setViewportSize({ width: ['today','schedule'].includes(name) ? 1200 : 820, height: 1000 });
    const response = await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 180_000 });
    if (response.status() !== 200) throw new Error(`${route}: HTTP ${response.status()}`);
    await page.evaluate(() => document.fonts.ready);
    // Product pages poll their local status endpoints; networkidle is not a readiness signal.
    await page.locator('.pos-main').waitFor({ state: 'visible' });
    await page.waitForFunction(() => ![...document.querySelectorAll('.pos-main [role="status"]')].some(node => /불러오는 중|불러오고/.test(node.textContent)), null, { timeout: 15_000 });
    if (name === 'assistant') {
      const trigger = page.getByRole('button', { name: /질문|파이소|물어/ }).first();
      if (await trigger.count()) await trigger.click();
    }
    if (name === 'approvals') await page.locator('.pos-main table tbody tr').first().waitFor();
    if (name === 'attendance') await page.getByText('직원 A', { exact: true }).first().waitFor();
    const selectors = { assistant: '.asst-panel', schedule: '.sched-draft table', margin: '.margin-board-rank', approvals: '.pos-main table', checklist: '.pos-main table', inquiries: '.pos-main table', incidents: '.pos-main table', grants: '.pos-main table', campaigns: '.pending-wiring:has-text("발송안을 만들 수 있습니다.")', 'data-return': '.pos-main fieldset' };
    const selector = selectors[name] || '.pos-main';
    const main = page.locator(selector).first();
    await main.scrollIntoViewIfNeeded();
    await main.evaluate(node => node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
    const box = await main.boundingBox();
    if (!box) throw new Error(`Product content missing: ${route}`);
    const text = await main.innerText();
    await fs.writeFile(path.join(scratch, `${name}.txt`), text);
    if (/청솔로|서리단|아퀴스튜디오/.test(text)) throw new Error(`Non-neutral brand remains: ${name}`);
    const clip = { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, name === 'checklist' ? 620 : 800) };
    const file = `assets/screens/product-${name}.png`;
    const bytes = selectors[name] ? await main.screenshot() : await page.screenshot({ clip });
    await fs.writeFile(path.join(stage, path.basename(file)), bytes);
    const heading = await page.locator('.pos-head-title').innerText().catch(() => text.split('\n')[0]);
    manifest.push({ id, name, title: heading.split('\n').find(Boolean), feature_ids: features, file, sha256: sha(bytes), route, role, selector, clip, captured_at: new Date().toISOString(), commit, data_mode: 'neutral_fixture_upstream', source_ui_modified: false, source_digest: sha(JSON.stringify(sourceChecks)), fixture: 'fixtures/booklet/product-detail/upstream.mjs', fixture_sha256: sha(await fs.readFile(path.join(evidence, 'upstream.mjs'))) });
  }
  for (const capture of manifest) await fs.copyFile(path.join(stage, path.basename(capture.file)), path.join(root, capture.file));
  await fs.copyFile(path.join(stage,'capture-source.json'),path.join(evidence,'capture-source.json'));
  await fs.writeFile(path.join(evidence, 'screens.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  if (path.dirname(path.resolve(stage)) !== path.resolve(scratch) || !path.basename(stage).startsWith('screens-')) throw new Error('Unsafe capture staging cleanup');
  await fs.rm(stage, { recursive: true, force: true });
  console.log(JSON.stringify({ screens: manifest.length, unconfigured_reads: [...pending] }, null, 2));
} finally {
  await browser?.close();
  if (child.exitCode === null) {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  fixtureServer.closeAllConnections();
  await new Promise(resolve => fixtureServer.close(resolve));
  await fs.writeFile(path.join(scratch, 'next.log'), log);
  await fs.writeFile(path.join(scratch, 'unconfigured.json'), JSON.stringify([...pending], null, 2));
}
