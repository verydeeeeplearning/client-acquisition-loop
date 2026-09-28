import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { bookletFont, renderDocument, h } from '../packages/booklet/render.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { requiredCopy } from '../packages/booklet/product-marketing/variants/common.mjs';
import { MARKETING_VARIANTS, PAGE_LABELS, variantFilename, variantsViewer } from '../packages/booklet/product-marketing/variants/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'output/pdf/product-marketing-variants');
const source = await fs.readFile(path.join(root, 'fixtures/booklet/product-marketing/content.json'), 'utf8');
const content = JSON.parse(source);
const font = await bookletFont();
const assets = new AssetResolver({ root, storeManagerRoot: process.env.CAL_STOREMANAGER_ROOT });
const mascot = await fs.readFile(assets.resolve(assets.shared.R6, 'R6'));
const mascotDataUri = `data:image/png;base64,${mascot.toString('base64')}`;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
const reports = [];
let viewerChecks, pdfCheck;
try {
  const page = await browser.newPage({ viewport: { width: 1123, height: 794 } });
  for (const variant of MARKETING_VARIANTS) {
    const directory = path.join(output, variant.id);
    const name = variantFilename(variant.id);
    const html = variant.render(content, { font, mascotDataUri });
    const rendered = await renderDocument({ html, expectedPages: 3, outputDir: directory, name, kinds: { html: 'design_html', pdf: 'design_pdf', page: 'design_page', overview: 'design_overview' }, overview: false, fontFamily: font.family, pageSize: { width: 1123, height: 794 } });
    await page.goto(pathToFileURL(path.join(directory, `${name}.html`)).href);
    await page.evaluate(() => document.fonts.ready);
    const checked = await page.evaluate(({ copy, mascotUri }) => {
      const compact = value => value.replace(/\s+/g, '');
      const problems = [];
      for (const [index, section] of [...document.querySelectorAll('.page')].entries()) {
        const visible = compact(section.innerText);
        for (const text of copy[index]) if (!visible.includes(compact(text))) problems.push({ page: index + 1, issue: 'missing_copy', text });
        const blocks = [...section.querySelectorAll('[data-block]')];
        for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
          if (blocks[a].contains(blocks[b]) || blocks[b].contains(blocks[a])) continue;
          const one = blocks[a].getBoundingClientRect(), two = blocks[b].getBoundingClientRect();
          if (Math.min(one.right, two.right) - Math.max(one.left, two.left) > 1 && Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1) problems.push({ page: index + 1, issue: 'content_overlap', blocks: [blocks[a].className, blocks[b].className] });
        }
      }
      const images = [...document.images];
      return { problems, images: images.length, broken_images: images.filter(image => !image.complete || !image.naturalWidth).length, non_original_images: images.filter(image => image.src !== mascotUri).length };
    }, { copy: requiredCopy(content), mascotUri: mascotDataUri });
    const problems = [...rendered.problems, ...checked.problems];
    if (checked.images < 1 || checked.broken_images || checked.non_original_images) problems.push({ issue: 'mascot_contract' });
    const report = { variant: variant.id, label: variant.label, pages: rendered.pdfPages, passed: !problems.length, problems, document: checked, files: rendered.files.map(({ path: local, ...file }) => file) };
    reports.push(report);
    await fs.writeFile(path.join(directory, 'manifest.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ variant: variant.id, passed: report.passed, problems }));
  }

  const merged = await promisify(execFile)(process.env.CAL_PYTHON || 'python', [path.join(root, 'scripts/check-product-marketing-variants.py'), output], { encoding: 'utf8', maxBuffer: 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  pdfCheck = JSON.parse(merged.stdout);
  await fs.writeFile(path.join(output, 'index.html'), variantsViewer(content, font));
  viewerChecks = [];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto(pathToFileURL(path.join(output, 'index.html')).href);
    await page.evaluate(() => document.fonts.ready);
    const check = await page.evaluate(() => ({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth, images: document.images.length, broken_images: [...document.images].filter(image => !image.complete || !image.naturalWidth).length, links: [...document.querySelectorAll('a')].map(link => link.href) }));
    for (const link of check.links) await fs.access(fileURLToPath(link));
    await page.screenshot({ path: path.join(output, `viewer-${width}.png`), fullPage: true });
    viewerChecks.push({ ...check, links: check.links.length });
  }

  const thumbnails = [];
  for (let index = 0; index < 3; index++) for (const variant of MARKETING_VARIANTS) {
    const file = path.join(output, variant.id, `${variantFilename(variant.id)}-page-0${index + 1}.png`);
    thumbnails.push(`<figure><figcaption>${h(variant.label)} · ${h(PAGE_LABELS[index])}</figcaption><img width="360" height="255" src="data:image/png;base64,${(await fs.readFile(file)).toString('base64')}"></figure>`);
  }
  await page.setViewportSize({ width: 1192, height: 960 });
  await page.setContent(`<style>${font.css}body{margin:0;background:#E9ECEA;font-family:Pretendard,sans-serif}main{display:grid;grid-template-columns:repeat(3,360px);gap:24px;padding:28px 32px}figure{margin:0}figcaption{font-size:14px;line-height:20px;margin-bottom:10px;color:#1E2124}img{display:block}</style><main>${thumbnails.join('')}</main>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(output, 'marketing-variants-overview.png'), fullPage: true });
} finally {
  await browser.close();
}
const passed = reports.every(report => report.passed) && viewerChecks.every(check => !check.overflow && !check.broken_images && check.images === 9);
const manifest = { schema: 'cal.product-marketing-variants/v1', stage: 'design-comparison', passed, source_sha256: sha256(source), font: { family: font.family, sha256: font.sha256 }, mascot: { id: 'R6', sha256: sha256(mascot), modified: false }, variants: reports, viewer: viewerChecks, pdf: pdfCheck };
await fs.writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ output, passed, variants: reports.length, pages: 9, viewer: viewerChecks }, null, 2));
if (!passed) process.exitCode = 1;
