import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { brandTheme } from '../domain/brand.mjs';
import { BookletError } from '../domain/errors.mjs';
import { AssetResolver } from './asset-resolver.mjs';
import { buildBookletHtml, pairedScene, PAGE_WIDTH, PAGE_HEIGHT, FOOTER_TOP } from './renderer/html.mjs';
import { measurePages } from './renderer/metrics.mjs';
import QRCode from 'qrcode';

const IMAGE_FILE = /\.(png|jpe?g|webp)$/i;
const SOURCE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
// Images are resampled before embedding, because the originals (mascot 3MB, scenes 2MB) make the PDF large.
// The widths are the values of the reviewed samples: mascot 400px PNG, paired photo 1200px and other scenes 1400px JPEG.
const MASCOT_SIZE = { width: 400, type: 'image/png' };
const PAIR_SIZE = { width: 1200, type: 'image/jpeg', quality: 0.9 };
const SCENE_SIZE = { width: 1400, type: 'image/jpeg', quality: 0.9 };

// Windows refuses to replace a file that another render has open. The resampled image is already in memory,
// so a render that loses this race only skips the cache update; the temporary file is removed in both cases.
const LOST_RACE = new Set(['EPERM', 'EACCES', 'EBUSY']);
export async function replaceCacheFile(temporary, dst, rename = fs.rename) {
  try {
    await rename(temporary, dst);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    if (!LOST_RACE.has(error.code)) throw error;
  }
}

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const readImage = (file, key) => fs.readFile(file).catch(error => {
  throw new BookletError('RENDER_ASSET_MISSING', `Cannot read the image for '${key}': ${error.code ?? error.message}`, { image: key, file });
});

// Renderer port implementation: IR -> booklet.html, metrics.json, theme.json, 6 page PNGs, PDF and an overview PNG.
export class PlaywrightRenderer {
  constructor({ root, fontPath, cacheDir, executablePath, assetRoots = [] } = {}) {
    if (!root || !fontPath || !cacheDir) throw new BookletError('RENDER_CONFIG', 'PlaywrightRenderer needs root, fontPath and cacheDir');
    this.root = path.resolve(root);
    this.fontPath = path.resolve(this.root, fontPath);
    this.cacheDir = path.resolve(this.root, cacheDir);
    this.executablePath = executablePath || undefined;
    // Asset files must stay inside the repository or an explicitly configured asset root (for example the StoreManager checkout).
    this.assets = new AssetResolver({ root: this.root, extraRoots: assetRoots });
  }

  // The images that render(ir) reads, keyed as buildBookletHtml expects them, with their output sizes.
  sources(ir) {
    const pair = pairedScene(ir.assets?.scenes);
    const sources = { r6: [this.assets.resolve(ir.assets?.mascot?.file, 'assets.mascot.file'), MASCOT_SIZE] };
    for (const [key, file] of Object.entries(ir.assets?.scenes ?? {})) {
      if (typeof file === 'string' && IMAGE_FILE.test(file)) sources[key] = [this.assets.resolve(file, `assets.scenes.${key}`), key === pair ? PAIR_SIZE : SCENE_SIZE];
    }
    return sources;
  }

  readFont() {
    return fs.readFile(this.fontPath).catch(error => {
      throw new BookletError('RENDER_FONT_MISSING', `Cannot read the booklet font: ${error.code ?? error.message}`, { file: this.fontPath });
    });
  }

  // A digest of the content of every file that render(ir) reads besides the IR: the font, the mascot and the scene images.
  // Stored renders are keyed on it, so that a file replaced at the same path gives a new render.
  async fingerprint(ir) {
    const files = { font: sha256(await this.readFont()) };
    for (const [key, [file]] of Object.entries(this.sources(ir))) files[key] = sha256(await readImage(file, key));
    return sha256(JSON.stringify(files));
  }

  async render(ir, outDir, { sceneBytes } = {}) {
    const out = path.resolve(outDir);
    const theme = brandTheme(ir.company?.brand_design);
    const sources = this.sources(ir);
    const font = await this.readFont();
    await fs.mkdir(out, { recursive: true });
    await fs.mkdir(this.cacheDir, { recursive: true });

    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true, ...(this.executablePath ? { executablePath: this.executablePath } : {}) });
    try {
      const images = {};
      for (const [key, [file, size]] of Object.entries(sources)) images[key] = await this.resample(browser, file, key, size, sceneBytes?.get(key));
      if (ir.pages?.[5]?.qr?.url) images.qr = await QRCode.toDataURL(ir.pages[5].qr.url, { errorCorrectionLevel: 'M', margin: 1, width: 196 });
      const { html, title } = buildBookletHtml(ir, { font: font.toString('base64'), images, theme });
      const files = {
        html: path.join(out, 'booklet.html'),
        metrics: path.join(out, 'metrics.json'),
        theme: path.join(out, 'theme.json'),
        pages: [],
        pdf: path.join(out, 'booklet.pdf'),
        overview: path.join(out, 'overview.png'),
      };
      await fs.writeFile(files.html, html);

      const page = await browser.newPage({ viewport: { width: PAGE_WIDTH, height: PAGE_HEIGHT } });
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      // stackSteps is defined by the booklet's own script; step heights are only correct after the font is applied.
      await page.evaluate(() => globalThis.stackSteps());
      // The returned values are the persisted JSON, so callers see the same data as metrics.json and theme.json.
      const metrics = JSON.parse(JSON.stringify(await page.evaluate(measurePages, { W: PAGE_WIDTH, H: PAGE_HEIGHT, FOOTER_TOP })));
      const themeJson = JSON.parse(JSON.stringify(theme));
      await fs.writeFile(files.metrics, JSON.stringify(metrics, null, 2));
      await fs.writeFile(files.theme, JSON.stringify(themeJson, null, 2));

      for (const [i, section] of (await page.$$('section.page')).entries()) {
        const file = path.join(out, `page-${String(i + 1).padStart(2, '0')}.png`);
        await section.screenshot({ path: file });
        files.pages.push(file);
      }
      await page.pdf({ path: files.pdf, width: `${PAGE_WIDTH}px`, height: `${PAGE_HEIGHT}px`, printBackground: true });

      // Overview: the 6 pages in 3 columns and 2 rows.
      const shots = await Promise.all(files.pages.map(file => fs.readFile(file)));
      const overview = await browser.newPage({ viewport: { width: 1176, height: 1032 } });
      await overview.setContent(`<body style="margin:0;background:#d8dade;display:grid;grid-template-columns:repeat(3,360px);gap:24px;padding:24px">${shots.map(b => `<img style="width:360px;height:480px;display:block;box-shadow:0 2px 8px rgba(0,0,0,.2)" src="data:image/png;base64,${b.toString('base64')}">`).join('')}</body>`);
      await overview.screenshot({ path: files.overview });
      return { title, metrics, theme: themeJson, files };
    } finally {
      await browser.close();
    }
  }

  // The cache name includes a digest of the image content and the output size, so a replaced image is resampled again
  // whatever its modification time, and images with the same content share one cache file.
  async resample(browser, src, key, { width, type, quality }, capturedBytes) {
    const bytes = capturedBytes ?? await readImage(src, key);
    const digest = crypto.createHash('sha256').update(bytes).update(`|${width}|${type}|${quality ?? ''}`).digest('hex').slice(0, 12);
    const dst = path.join(this.cacheDir, `${key.replace(/[^A-Za-z0-9]+/g, '-')}-${width}-${digest}.${type === 'image/png' ? 'png' : 'jpg'}`);
    const cached = await fs.readFile(dst).catch(() => null);
    if (cached) return `data:${type};base64,${cached.toString('base64')}`;
    const sourceType = SOURCE_TYPES[path.extname(src).slice(1).toLowerCase()];
    const page = await browser.newPage();
    try {
      await page.setContent(`<img src="data:${sourceType};base64,${bytes.toString('base64')}">`);
      const dataUrl = await page.evaluate(async ({ width, type, quality }) => {
        const img = document.querySelector('img');
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round(img.naturalHeight * (width / img.naturalWidth));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL(type, quality);
      }, { width, type, quality });
      const temporary = `${dst}.${process.pid}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(temporary, Buffer.from(dataUrl.split(',')[1], 'base64'));
      await replaceCacheFile(temporary, dst);
      return dataUrl;
    } finally {
      await page.close();
    }
  }
}
