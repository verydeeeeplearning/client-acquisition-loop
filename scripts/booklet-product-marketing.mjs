import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { bookletFont, renderDocument } from '../packages/booklet/render.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { marketingProofHtml, marketingProofViewer } from '../packages/booklet/product-marketing/html.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'output/pdf/product-marketing-proof');
const source = path.join(root, 'fixtures/booklet/product-marketing/content.json');
const content = JSON.parse(await fs.readFile(source, 'utf8'));
const font = await bookletFont();
const assets = new AssetResolver({ root, storeManagerRoot: process.env.CAL_STOREMANAGER_ROOT });
const mascot = await fs.readFile(assets.resolve(assets.shared.R6, 'R6'));
const html = marketingProofHtml(content, { font, mascotDataUri: `data:image/png;base64,${mascot.toString('base64')}` });
const kinds = { html: 'design_html', page: 'design_page', pdf: 'design_pdf', overview: 'design_overview' };
const rendered = await renderDocument({ html, expectedPages: 3, outputDir: output, name: 'marketing-proof', kinds, overview: false, fontFamily: font.family, pageSize: { width: 1123, height: 794 } });
await fs.writeFile(path.join(output, 'index.html'), marketingProofViewer(content));

const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
let documentCheck, viewerChecks;
try {
  const overview = await browser.newPage({ viewport: { width: 1192, height: 360 } });
  const previews = [];
  for (const file of rendered.files.filter(file => file.kind === kinds.page)) previews.push(`<img width="360" height="255" src="data:image/png;base64,${(await fs.readFile(file.path)).toString('base64')}">`);
  await overview.setContent(`<style>${font.css}body{margin:0;background:#E9ECEA;font-family:Pretendard,sans-serif}main{display:grid;grid-template-columns:repeat(3,360px);gap:24px;padding:28px 32px}figure{margin:0}figcaption{font-size:14px;margin-bottom:14px;color:#1E2124}img{display:block}</style><main>${previews.map((preview, index) => `<figure><figcaption>0${index + 1} · ${['브랜드', '근무 계획', '데이터 플라이휠'][index]}</figcaption>${preview}</figure>`).join('')}</main>`);
  await overview.evaluate(() => document.fonts.ready);
  const overviewPath = path.join(output, 'marketing-proof-overview.png');
  const overviewBytes = await overview.screenshot({ path: overviewPath });
  rendered.files.push({ name: path.basename(overviewPath), kind: kinds.overview, mime: 'image/png', path: overviewPath, sha256: createHash('sha256').update(overviewBytes).digest('hex') });
  await overview.close();
  const page = await browser.newPage({ viewport: { width: 1123, height: 794 } });
  await page.goto(pathToFileURL(path.join(output, 'marketing-proof.html')).href);
  await page.evaluate(() => document.fonts.ready);
  documentCheck = await page.evaluate(() => {
    const problems = [];
    for (const [index, section] of [...document.querySelectorAll('.page')].entries()) {
      const blocks = [...section.querySelectorAll('[data-block]')];
      for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
        const one = blocks[a].getBoundingClientRect(), two = blocks[b].getBoundingClientRect();
        if (Math.min(one.right, two.right) - Math.max(one.left, two.left) > 1 && Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1) problems.push({ page: index + 1, issue: 'content_overlap', blocks: [blocks[a].className, blocks[b].className] });
      }
    }
    const images = [...document.images];
    return { pages: document.querySelectorAll('.page').length, images: images.length, broken_images: images.filter(image => !image.complete || !image.naturalWidth).length, external_images: images.filter(image => !image.src.startsWith('data:image/png;base64,')).length, problems };
  });
  viewerChecks = [];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto(pathToFileURL(path.join(output, 'index.html')).href);
    const check = await page.evaluate(() => ({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth, images: document.images.length, broken_images: [...document.images].filter(image => !image.complete || !image.naturalWidth).length, links: [...document.querySelectorAll('a')].map(link => link.href) }));
    for (const link of check.links) await fs.access(fileURLToPath(link));
    await page.screenshot({ path: path.join(output, `viewer-${width}.png`), fullPage: true });
    viewerChecks.push({ ...check, links: check.links.length });
  }
} finally {
  await browser.close();
}
const problems = [...rendered.problems, ...documentCheck.problems];
if (documentCheck.broken_images || documentCheck.external_images || documentCheck.images !== 1) problems.push({ issue: 'unexpected_document_images' });
if (viewerChecks.some(check => check.overflow || check.broken_images || check.images !== 3)) problems.push({ issue: 'viewer_failed' });
const manifest = {
  schema: 'cal.product-marketing-proof-render/v1', version: content.version, stage: content.stage,
  source_commit: content.source_commit, pages: rendered.pdfPages, passed: problems.length === 0, problems,
  font: { family: font.family, sha256: font.sha256 },
  mascot: { id: 'R6', source: assets.shared.R6, sha256: createHash('sha256').update(mascot).digest('hex'), modified: false },
  source_sha256: createHash('sha256').update(await fs.readFile(source)).digest('hex'),
  document: documentCheck, viewer: viewerChecks,
  files: rendered.files.map(({ path: local, ...file }) => file),
};
await fs.writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ output, pages: manifest.pages, passed: manifest.passed, problems }, null, 2));
if (!manifest.passed) process.exitCode = 1;
