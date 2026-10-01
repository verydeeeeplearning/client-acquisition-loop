import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { openDatabase, migrate } from '../packages/db/index.mjs';
import { createService } from '../packages/core/engine.mjs';
import { loadBookletFixture } from '../packages/runtime/booklet-fixture.mjs';
import { LocalArtifactStore } from '../packages/providers/storage.mjs';
import { fixtureProvider } from '../packages/runtime/bootstrap.mjs';
import { renderPackLanding } from '../apps/portal/views.mjs';
import { hash, escaped, requireValue } from '../packages/core/util.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const now = new Date();
const output = path.join(root, 'output/coldcall-preview');
const work = await fs.mkdtemp(path.join(root, 'runtime/coldcall-'));
const { config, release, accounts, categories, master, env: fixtureEnv } = await loadBookletFixture({ cases: ['GCAF', 'GRET', 'GFIT', 'GBEA', 'GEDU', 'GHOM'], executor: 'fixture', now });
const guidePdf = { sha256: config.booklet.product_brochure_sha256 };
const db = await openDatabase({ mode: 'fixture' });
try {
  await migrate(db);
  const store = new LocalArtifactStore({ root: path.join(work, 'store') });
  const env = { ...fixtureEnv, ...(process.env.CAL_BROWSER_EXECUTABLE ? { CAL_BROWSER_EXECUTABLE: process.env.CAL_BROWSER_EXECUTABLE } : {}) };
  const provider = fixtureProvider({ clock: () => now });
  const service = createService({ db, config, release, master, accounts, dataDir: work, store, provider, env, clock: () => now });
  await service.initialize();
  const selected = await service.batch();
  await service.drain({ send: true });
  const members = (await db.query('SELECT * FROM members ORDER BY account_id')).rows;
  requireValue(members.length === categories.length && members.every(member => member.status === 'sent'), `Coldcall fixture did not finish: ${JSON.stringify(members.map(member => ({ account: member.account_id, status: member.status, reason: member.reason })))}`);
  const messages = (await db.query('SELECT * FROM outbound_messages WHERE touch=1 ORDER BY account_id')).rows;
  const previews = [];
  await fs.mkdir(output, { recursive: true });
  for (const message of messages) {
    const member = members.find(item => item.account_id === message.account_id);
    const account = member.snapshot.account;
    const { pack } = await service.getPublicPack((await db.query('SELECT token FROM packs WHERE id=$1', [message.pack_id])).rows[0].token);
    const directory = path.join(output, account.industry_id);
    await fs.mkdir(directory, { recursive: true });
    for (const file of pack.manifest.files) {
      const artifact = await service.getArtifact(pack.token, file.name);
      requireValue(hash(artifact.body) === file.sha256, 'Published coldcall artifact changed');
      await fs.writeFile(path.join(directory, file.name), file.kind === 'catalogue_html' ? artifact.body.toString('utf8').replaceAll('files/catalogue.pdf', 'catalogue.pdf') : artifact.body);
    }
    const url = `${env.CAL_PUBLIC_BASE_URL}/p/${pack.token}`;
    const localHtml = message.payload.html.replaceAll(`${url}/files/`, './').replaceAll(url, './index.html');
    await fs.writeFile(path.join(directory, 'email.html'), `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped(message.payload.subject)}</title><body style="max-width:620px;margin:24px auto;padding:0 16px;font-family:'Malgun Gothic',sans-serif;line-height:1.7">${localHtml}</body></html>`);
    await fs.writeFile(path.join(directory, 'email.txt'), message.payload.text);
    await fs.writeFile(path.join(directory, 'index.html'), renderPackLanding({ account, pack }).replaceAll(`/p/${pack.token}/files/`, './'));
    requireValue((message.payload.html.match(/<img /g) ?? []).length === 6, 'Expected six images in the first mail');
    requireValue(pack.manifest.catalogue.format === 'product-brochure-10p' && pack.manifest.files.find(file => file.kind === 'catalogue_pdf').sha256 === guidePdf.sha256, 'The fixed brochure differs across customers');
    previews.push({ industry: account.industry_id, account: account.name, card: pack.manifest.hero_card_id, images: 6, brochure_sha256: guidePdf.sha256, message_status: message.status });
  }
  const first = messages[0];
  const reply = { provider_event_id: 'coldcall-fixture-reply', type: 'email.received', data: { email_id: first.provider_id, text: '관심 있습니다. 상담하고 싶습니다.' }, created_at: now.toISOString() };
  await service.ingestEvent(reply, { provider: 'fixture' });
  const duplicate = await service.ingestEvent(reply, { provider: 'fixture' });
  await service.drain({ send: false });
  const replied = (await db.query('SELECT reply_paused FROM accounts WHERE id=$1', [first.account_id])).rows[0];
  requireValue(replied.reply_paused && duplicate.deduplicated, 'Reply stop or reply deduplication failed');
  const report = { external_delivery: false, executor: config.agents.executor, batch_id: selected.batch.id, completed: previews.length, simulated_accepted: messages.filter(message => message.status === 'accepted').length, reply_stops_followup: true, reply_deduplicated: true, previews };
  await fs.writeFile(path.join(output, 'index.html'), `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>콜드메일 로컬 검증</title><style>body{max-width:900px;margin:36px auto;padding:0 20px;font-family:'Malgun Gothic',sans-serif;line-height:1.8;color:#202b25}h1{font-size:28px}table{width:100%;table-layout:fixed;border-collapse:collapse}th,td{padding:12px 6px;border-bottom:1px solid #d8dbdd;text-align:left;overflow-wrap:anywhere}a{color:#2b5945;display:inline-block;padding:4px 0}@media(max-width:600px){body{padding:0 12px;font-size:14px}h1{font-size:24px}th,td{padding:10px 4px}}</style><body><h1>업종별 콜드메일 미리보기</h1><p>가상 업체와 모의 발송으로 확인한 자료입니다.</p><table><thead><tr><th>업종</th><th>메일</th><th>맞춤 6쪽</th><th>공통 10쪽</th></tr></thead><tbody>${previews.map(item => `<tr><td>${escaped(item.account)}</td><td><a href="${item.industry}/email.html">메일 보기</a></td><td><a href="${item.industry}/index.html">카탈로그 이미지</a></td><td><a href="${item.industry}/catalogue.pdf">제품 브로슈어</a></td></tr>`).join('')}</tbody></table></body></html>`);
  const screenshots = path.join(root, 'output/playwright/coldcall');
  await fs.mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ ...(env.CAL_BROWSER_EXECUTABLE ? { executablePath: env.CAL_BROWSER_EXECUTABLE } : {}) });
  report.browser_checks = [];
  try {
    const page = await browser.newPage();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 960 });
      for (const file of ['index.html', ...previews.flatMap(item => [`${item.industry}/email.html`, `${item.industry}/index.html`])]) {
        await page.goto(pathToFileURL(path.join(output, file)).href);
        const metrics = await page.evaluate(async () => {
          const images = [...document.images];
          for (const image of images) { image.loading = 'eager'; await image.decode(); }
          return { images: images.length, overflow: document.documentElement.scrollWidth > innerWidth, links: [...document.querySelectorAll('a[href]')].map(link => link.href).filter(href => href.startsWith('file:')) };
        });
        requireValue(!metrics.overflow && metrics.images === (file === 'index.html' ? 0 : 6), `Coldcall browser check failed: ${file} at ${width}px`);
        for (const link of metrics.links) await fs.access(fileURLToPath(link));
        report.browser_checks.push({ file, width, images: metrics.images, overflow: false, valid_links: metrics.links.length });
        if (file === 'index.html' || file.startsWith('cafe_restaurant/')) await page.screenshot({ path: path.join(screenshots, `${file.replaceAll('/', '-').replace('.html', '')}-${width}.png`), fullPage: file !== 'cafe_restaurant/email.html' });
      }
    }
  } finally { await browser.close(); }
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, output }, null, 2));
} finally { await db.close(); }
