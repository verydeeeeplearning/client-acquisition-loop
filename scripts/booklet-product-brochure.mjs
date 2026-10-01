import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { bookletFont, renderDocument } from '../packages/booklet/render.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { productBrochureHtml, productBrochureViewer } from '../packages/booklet/product-brochure/html.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'output/pdf/product-brochure');
const source = path.join(root, 'fixtures/booklet/product-brochure/content.json');
const sourceBytes = await fs.readFile(source);
const content = JSON.parse(sourceBytes);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const font = await bookletFont();
const assets = new AssetResolver({ root, storeManagerRoot: process.env.CAL_STOREMANAGER_ROOT });
const mascot = await fs.readFile(assets.resolve(assets.shared.R6, 'R6'));
const mascotDataUri = `data:image/png;base64,${mascot.toString('base64')}`;
const html = productBrochureHtml(content, { font, mascotDataUri });
const kinds = { html: 'brochure_html', page: 'brochure_page', pdf: 'brochure_pdf', overview: 'brochure_overview' };
const rendered = await renderDocument({ html, expectedPages: 10, outputDir: output, name: 'product-brochure', kinds, fontFamily: font.family, pageSize: { width: 794, height: 1123 } });
const viewerHtml = productBrochureViewer(content);
await fs.writeFile(path.join(output, 'index.html'), viewerHtml);
rendered.files.push({ name: 'index.html', kind: 'brochure_viewer', mime: 'text/html; charset=utf-8', sha256: sha256(viewerHtml) });

const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
let documentCheck;
const viewerChecks = [];
try {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await page.goto(pathToFileURL(path.join(output, 'product-brochure.html')).href);
  await page.evaluate(() => document.fonts.ready);
  documentCheck = await page.evaluate(({ mascotDataUri, fontFamily }) => {
    const problems = [];
    const visibleText = [];
    for (const [index, section] of [...document.querySelectorAll('.page')].entries()) {
      const blocks = [...section.querySelectorAll('[data-block]')];
      for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
        if (blocks[a].contains(blocks[b]) || blocks[b].contains(blocks[a])) continue;
        const one = blocks[a].getBoundingClientRect(), two = blocks[b].getBoundingClientRect();
        if (Math.min(one.right, two.right) - Math.max(one.left, two.left) > 1 && Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1) problems.push({ page: index + 1, issue: 'content_overlap', blocks: [blocks[a].className, blocks[b].className] });
      }
      for (const element of section.querySelectorAll('*')) {
        if (!(element instanceof HTMLElement) || !element.clientWidth) continue;
        if (element.scrollWidth > element.clientWidth + 1) problems.push({ page: index + 1, issue: 'horizontal_overflow', element: element.className });
        const style = getComputedStyle(element);
        if (['hidden', 'clip'].includes(style.overflowY) && element.scrollHeight > element.clientHeight + 1) problems.push({ page: index + 1, issue: 'clipped_content', element: element.className });
      }
      // Capture visible text runs so PDF QA can detect lost glyphs, not just page counts.
      const runs = [];
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue;
        const style = getComputedStyle(node.parentElement);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some(rect => rect.width > 0 && rect.height > 0)) runs.push(node.textContent.trim());
      }
      visibleText.push(runs);
    }
    const images = [...document.images];
    return {
      pages: document.querySelectorAll('.page').length,
      font_loaded: document.fonts.check(`600 32px "${fontFamily}"`, '가나다'),
      images: images.length,
      broken_images: images.filter(image => !image.complete || !image.naturalWidth).length,
      unexpected_images: images.filter(image => image.src !== mascotDataUri).length,
      visible_text: visibleText,
      problems,
    };
  }, { mascotDataUri, fontFamily: font.family });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto(pathToFileURL(path.join(output, 'index.html')).href);
    await page.evaluate(async () => {
      for (const image of document.images) image.loading = 'eager';
      await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
    });
    const check = await page.evaluate(() => ({
      width: innerWidth,
      overflow: document.documentElement.scrollWidth > innerWidth,
      images: document.images.length,
      broken_images: [...document.images].filter(image => !image.complete || !image.naturalWidth).length,
      links: [...document.querySelectorAll('a')].map(link => link.href),
    }));
    for (const link of check.links) await fs.access(fileURLToPath(link));
    const name = `viewer-${width}.png`;
    const bytes = await page.screenshot({ path: path.join(output, name), fullPage: true });
    rendered.files.push({ name, kind: 'brochure_viewer_capture', mime: 'image/png', sha256: sha256(bytes) });
    viewerChecks.push({ ...check, links: check.links.length });
  }
} finally {
  await browser.close();
}
const problems = [...rendered.problems, ...documentCheck.problems];
if (!documentCheck.font_loaded) problems.push({ issue: 'font_not_loaded' });
if (!documentCheck.images || documentCheck.broken_images || documentCheck.unexpected_images) problems.push({ issue: 'unexpected_document_images' });
if (viewerChecks.some(check => check.overflow || check.broken_images || check.images !== 10)) problems.push({ issue: 'viewer_failed' });
const manifest = {
  schema: 'cal.product-brochure-render/v1', version: content.version,
  source_commit: content.source_commit, pages: rendered.pdfPages, passed: problems.length === 0, problems,
  font: { family: font.family, sha256: font.sha256 },
  mascot: { id: 'R6', source: assets.shared.R6, sha256: sha256(mascot), modified: false },
  source_sha256: sha256(sourceBytes),
  renderer_sha256: sha256(await fs.readFile(path.join(root, 'packages/booklet/product-brochure/html.mjs'))),
  document: documentCheck, viewer: viewerChecks,
  files: rendered.files.map(({ path: local, ...file }) => file),
};
await fs.writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ output, pages: manifest.pages, passed: manifest.passed, problems }, null, 2));
if (!manifest.passed) process.exitCode = 1;
