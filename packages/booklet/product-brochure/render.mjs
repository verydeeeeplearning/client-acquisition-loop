import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, requireValue } from '../../core/util.mjs';
import { LocalArtifactStore } from '../../providers/storage.mjs';
import { h } from '../render.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const APPROVED_BROCHURE_PIN = Object.freeze({ version: '2.0', sha256: 'a8d616dd11bd2125a84582ca46af2ddef429cecec22ebb240f4dd1a01ef3866a' });

export async function verifyFixedProductBrochure({ root = ROOT, version, pdfSha256 }) {
  const output = path.join(root, 'output/pdf/product-brochure');
  const read = async file => {
    try { return await fs.readFile(file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; throw Object.assign(new Error(`Required product brochure input is missing: ${path.basename(file)}`), { code: 'PRODUCT_BROCHURE_MISSING' }); }
  };
  const readJson = async name => {
    const body = await read(path.join(output, name));
    try { return JSON.parse(body); }
    catch { throw Object.assign(new Error(`Invalid product brochure metadata: ${name}`), { code: 'PRODUCT_BROCHURE_INVALID' }); }
  };
  const manifest = await readJson('manifest.json');
  const pdfCheck = await readJson('pdf-check.json');
  const source = await read(path.join(root, 'fixtures/booklet/product-brochure/content.json'));
  const renderer = await read(path.join(root, 'packages/booklet/product-brochure/html.mjs'));
  requireValue(manifest.schema === 'cal.product-brochure-render/v1' && manifest.version === version && manifest.passed === true && manifest.pages === 10 && pdfCheck.passed === true && pdfCheck.pages === 10, 'Build and verify the pinned ten-page product brochure first', 'PRODUCT_BROCHURE_INVALID');
  requireValue(manifest.source_sha256 === hash(source) && manifest.renderer_sha256 === hash(renderer), 'The fixed brochure source changed; rebuild and review it before using this version', 'PRODUCT_BROCHURE_STALE');
  requireValue(Array.isArray(manifest.files), 'The brochure manifest needs verified files', 'PRODUCT_BROCHURE_INVALID');
  const entry = manifest.files.filter(file => file.kind === 'brochure_pdf');
  requireValue(entry.length === 1 && entry[0].name === 'product-brochure.pdf', 'Expected one fixed product brochure PDF', 'PRODUCT_BROCHURE_INVALID');
  const pdf = await read(path.join(output, entry[0].name));
  requireValue(hash(pdf) === entry[0].sha256, 'The fixed product brochure PDF changed after verification', 'ARTIFACT_CHANGED');
  requireValue(entry[0].sha256 === pdfSha256, 'The product brochure PDF must match the frozen campaign digest', 'PRODUCT_BROCHURE_VERSION_CHANGED');
  let content;
  try { content = JSON.parse(source); }
  catch { throw Object.assign(new Error('Invalid product brochure source: content.json'), { code: 'PRODUCT_BROCHURE_INVALID' }); }
  return { manifest, source, renderer, pdf, content };
}

// The approved PDF is shared unchanged. Each customer pack pins a content-addressed copy.
export async function loadFixedProductBrochure({ root = ROOT, version, pdfSha256, cacheDir }) {
  const { source, renderer, pdf, content } = await verifyFixedProductBrochure({ root, version, pdfSha256 });
  const html = Buffer.from(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.brand)} 제품 브로슈어</title><style>body{margin:40px auto;padding:0 24px;max-width:760px;font-family:'Malgun Gothic',sans-serif;color:#202B25;line-height:1.7}h1{font-size:28px}a{color:#2B5945}</style></head><body><h1>${h(content.brand)} 제품 브로슈어</h1><p>${h(content.subtitle)}</p><p><a href="catalogue.pdf">10쪽 제품 브로슈어 PDF 열기</a></p></body></html>`);
  const fingerprint = hash({ version, pdf: hash(pdf), source: hash(source), renderer: hash(renderer), html: hash(html) });
  const store = new LocalArtifactStore({ root: cacheDir });
  const files = [];
  let reused = true;
  for (const [name, kind, mime, body] of [['catalogue.pdf', 'catalogue_pdf', 'application/pdf', pdf], ['catalogue.html', 'catalogue_html', 'text/html; charset=utf-8', html]]) {
    const key = `${fingerprint}/${name}`;
    try { await store.put({ key, body, contentType: mime }); reused = false; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      requireValue(hash(await store.get(key)) === hash(body), 'The fixed brochure cache changed', 'ARTIFACT_CHANGED');
    }
    files.push({ name, kind, mime, path: await store.path(key), sha256: hash(body) });
  }
  return { role: 'common', format: 'product-brochure-10p', version, fingerprint, reused, layout: { passed: true, pdf_pages: 10 }, files };
}
