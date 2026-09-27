import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBooklet } from '../../packages/booklet/domain/compose.mjs';
import { AssetResolver } from '../../packages/booklet/infrastructure/asset-resolver.mjs';
import { YamlPackRepository } from '../../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { PlaywrightRenderer } from '../../packages/booklet/infrastructure/playwright-renderer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const shared = new AssetResolver({ root, fontPath: process.env.CAL_PRETENDARD_PATH || undefined });
const skip = (await shared.missing()).length ? 'StoreManager font or mascot is missing from the shared asset root' : false;

test('account material URL renders as a loaded QR and clickable link on page six', { skip, timeout: 240000 }, async t => {
  const repository = new YamlPackRepository({ root });
  const { pack, card, assets } = await repository.loadCard('EB1');
  const profile = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles/hufshs.json'), 'utf8'));
  const { ir } = composeBooklet({ pack, card, profile, assets: { ...assets, shared: shared.shared }, sender: { company: '테스트 회사', contact: 'ops@example.test' } });
  const url = 'https://cal.example.test/p/0123456789abcdef0123456789abcdef01234567';
  ir.pages[5].qr.url = url;
  ir.pages[5].link.url = url;
  ir.pages[5].link.text = '자료 열기';
  delete ir.pages[5].qr.placeholder;
  delete ir.pages[5].link.placeholder;
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-link-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const renderer = new PlaywrightRenderer({ root, fontPath: shared.font, cacheDir: path.join(work, 'cache'), executablePath: process.env.CAL_BROWSER_EXECUTABLE, assetRoots: shared.roots });
  const result = await renderer.render(ir, path.join(work, 'render'));
  const html = await fs.readFile(result.files.html, 'utf8');
  assert.match(html, /<a href="https:\/\/cal\.example\.test\/p\/0123456789abcdef0123456789abcdef01234567"/);
  const encoded = /<div class="qr">.*?<img[^>]+src="data:image\/png;base64,([^"]+)"/s.exec(html)?.[1];
  assert.ok(encoded && Buffer.from(encoded, 'base64').length > 500, 'QR image has real PNG data');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const qr = await page.locator('.qr img').evaluate(image => ({ loaded: image.complete && image.naturalWidth > 0, width: image.naturalWidth }));
    assert.deepEqual(qr, { loaded: true, width: 196 });
    assert.equal(await page.locator(`a[href="${url}"]`).count(), 1);
  } finally { await browser.close(); }
  assert.equal(result.files.pages.length, 6);
  assert.ok((await fs.stat(result.files.pdf)).size > 1000);
  assert.deepEqual(result.metrics[5].issues, []);
});
