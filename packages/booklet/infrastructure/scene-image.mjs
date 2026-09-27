import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BookletError } from '../domain/errors.mjs';

const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};
const mimeOf = bytes => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;

export class SceneImageConverter {
  constructor({ uploadsDir, draftsDir, browserExecutable, maxBytes = 30 * 1024 * 1024 }) {
    if (!uploadsDir || !draftsDir) throw new BookletError('SCENE_CONFIG', 'Scene registration needs upload and draft folders');
    this.uploadsDir = path.resolve(uploadsDir);
    this.draftsDir = path.resolve(draftsDir);
    this.browserExecutable = browserExecutable;
    this.maxBytes = maxBytes;
  }

  async convert({ sourceFile, outputFile }) {
    const source = await fs.realpath(sourceFile).catch(() => null);
    const uploads = await fs.realpath(this.uploadsDir).catch(() => null);
    if (!source || !uploads || !inside(uploads, source)) throw new BookletError('SCENE_INPUT_OUTSIDE', 'The image must be in the upload folder');
    const output = path.resolve(outputFile);
    if (!inside(this.draftsDir, output) || path.extname(output).toLowerCase() !== '.jpg') throw new BookletError('SCENE_OUTPUT_OUTSIDE', 'The JPEG must be inside the draft folder');
    if (!/\.(png|jpe?g|webp)$/i.test(source)) throw new BookletError('SCENE_FORMAT', 'Only PNG, JPEG and WebP images can be registered');
    const stat = await fs.stat(source);
    if (stat.size > this.maxBytes || stat.size === 0) throw new BookletError('SCENE_TOO_LARGE', `Image must be between 1 and ${this.maxBytes} bytes`);
    const bytes = await fs.readFile(source);
    const mime = mimeOf(bytes);
    if (!mime) throw new BookletError('SCENE_FORMAT', 'The upload content is not PNG, JPEG or WebP');

    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true, ...(this.browserExecutable ? { executablePath: this.browserExecutable } : {}) });
    let converted;
    try {
      const page = await browser.newPage();
      await page.setContent(`<img src="data:${mime};base64,${bytes.toString('base64')}">`);
      converted = await page.evaluate(async () => {
        const image = document.querySelector('img');
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 1400;
        canvas.height = Math.round(image.naturalHeight * 1400 / image.naturalWidth);
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return { sourceWidth: image.naturalWidth, sourceHeight: image.naturalHeight, width: canvas.width, height: canvas.height, data: canvas.toDataURL('image/jpeg', 0.9).split(',')[1] };
      });
    } finally {
      await browser.close();
    }
    if (converted.sourceWidth < 600 || converted.sourceHeight < 400 || converted.sourceWidth < converted.sourceHeight) throw new BookletError('SCENE_SIZE', 'Scene source must be a landscape image of at least 600x400px');
    await fs.mkdir(path.dirname(output), { recursive: true });
    if (!inside(await fs.realpath(this.draftsDir), await fs.realpath(path.dirname(output)))) throw new BookletError('SCENE_OUTPUT_OUTSIDE', 'The output folder escapes the draft folder');
    const jpg = Buffer.from(converted.data, 'base64');
    try { await fs.writeFile(output, jpg, { flag: 'wx' }); }
    catch (error) {
      if (error.code === 'EEXIST') throw new BookletError('SCENE_OUTPUT_EXISTS', 'A scene image with this name already exists');
      throw error;
    }
    return { path: output, width: converted.width, height: converted.height, mime: 'image/jpeg', bytes: jpg.length, sha256: crypto.createHash('sha256').update(jpg).digest('hex'), human_review: 'pending' };
  }
}
