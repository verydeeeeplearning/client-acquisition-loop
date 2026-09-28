import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBookletHtml } from '../packages/booklet/infrastructure/renderer/html.mjs';
import { brandTheme } from '../packages/booklet/domain/brand.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
// Image and font bytes depend on the resampling cache; the page structure, text and CSS must match the approved fixture.
export const normalizeHtml = html => html.replace(/data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:<omitted>');

function placeholderImages(ir) {
  const images = { r6: 'data:image/png;base64,AAAA' };
  for (const [key, value] of Object.entries(ir.assets.scenes)) {
    if (typeof value === 'string' && /\.(png|jpe?g|webp)$/i.test(value)) images[key] = 'data:image/jpeg;base64,AAAA';
  }
  return images;
}

// EB1 for a real company (dark brand color), a fictional academy with 149 sites (light brand color, wide site grid),
// a fictional academy with missing values (no brand color), and B3 for a cafe without a brand color.
const CASES = [
  ['EB1-hufshs', '마이파이소 · 외대HS어학원 본사 제안'],
  ['EB1-fictional-academy-149', '마이파이소 · 가상어학원 본사 제안'],
  ['EB1-fictional-academy-fallback', '마이파이소 · 가상어학원 본사 제안'],
  ['B3-coffeenie', '마이파이소 · 커피니 본사 제안'],
];
for (const [name, title] of CASES) {
  test(`${name} HTML matches the render fixture`, async () => {
    const ir = await readJson(`fixtures/booklet/golden/${name}.ir.json`);
    const built = buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(ir.company.brand_design) });
    assert.equal(built.title, title);
    assert.equal(normalizeHtml(built.html), await fs.readFile(path.join(root, `fixtures/booklet/render/${name}/booklet.normalized.html`), 'utf8'));
  });
}

test('photo thumbnails need a paired photo with crop boxes', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  delete ir.assets.scenes.photos_crops;
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(ir.company.brand_design) }), { code: 'RENDER_PAIR_MISSING' });
});

test('pages are built by role and an unknown role is rejected', async () => {
  const ir = await readJson('fixtures/booklet/golden/B3-coffeenie.ir.json');
  ir.pages[5].role = 'appendix';
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(undefined) }), { code: 'RENDER_ROLE_UNKNOWN' });
});

test('pages must follow the order of the 6-page structure', async () => {
  const ir = await readJson('fixtures/booklet/golden/B3-coffeenie.ir.json');
  [ir.pages[1], ir.pages[2]] = [ir.pages[2], ir.pages[1]];
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(undefined) }), { code: 'RENDER_PAGE_ORDER' });
  ir.pages.splice(1, 1);
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(undefined) }), { code: 'RENDER_PAGE_ORDER' });
});

test('theme tokens must be hex colors before they are written into the style block', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  const theme = brandTheme(ir.company.brand_design);
  for (const token of ['client', 'client2', 'ink', 'bg']) {
    const bad = { ...theme, tokens: { ...theme.tokens, [token]: '#000</style><script>alert(1)</script>' } };
    assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: bad }), { code: 'RENDER_THEME_INVALID' }, token);
  }
});

test('dark close-to-ink emphasis uses a tint and the three reading elements use at least 26px', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  const theme = brandTheme(ir.company.brand_design);
  const { html } = buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme });
  assert.equal(theme.tokens.mode, 'tint');
  assert.match(html, /\.hl em\{color:var\(--client-ink\);background:var\(--client-bg\)\}/);
  assert.match(html, /\.label\{[^\n]*font-size:26px/);
  assert.match(html, /\.lockup \.desc\{[^\n]*font-size:26px/);
  assert.match(html, /\.guide \.who\{font-size:26px;color:#374151\}/);
});

test('the font and known icons are required', async () => {
  const ir = await readJson('fixtures/booklet/golden/B3-coffeenie.ir.json');
  assert.throws(() => buildBookletHtml(ir, { images: placeholderImages(ir), theme: brandTheme(undefined) }), { code: 'RENDER_FONT_MISSING' });
  ir.pages[1].captions[0].icon = 'rocket';
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(undefined) }), { code: 'RENDER_ICON_UNKNOWN' });
});

test('an image referenced by a page must be provided', async () => {
  const ir = await readJson('fixtures/booklet/golden/B3-coffeenie.ir.json');
  const images = placeholderImages(ir);
  delete images.b3_after;
  assert.throws(() => buildBookletHtml(ir, { font: 'AAAA', images, theme: brandTheme(undefined) }), { code: 'RENDER_IMAGE_MISSING' });
});

test('a supplied account link renders a scannable QR image and a clickable text link', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  const url = 'https://cal.example.com/p/0123456789abcdef0123456789abcdef01234567';
  ir.pages[5].qr.url = url;
  delete ir.pages[5].qr.placeholder;
  ir.pages[5].link.url = url;
  ir.pages[5].link.text = '자료 열기';
  delete ir.pages[5].link.placeholder;
  const html = buildBookletHtml(ir, { font: 'AAAA', images: { ...placeholderImages(ir), qr: 'data:image/png;base64,AAAA' }, theme: brandTheme(ir.company.brand_design) }).html;
  assert.match(html, /<img[^>]+src="data:image\/png;base64,AAAA"/);
  assert.match(html, /<a href="https:\/\/cal\.example\.com\/p\/0123456789abcdef0123456789abcdef01234567"/);
  assert.ok(!html.includes('[QR 코드 자리]'));
  assert.ok(!html.includes('[기능 설명 링크]'));
});

test('a general booklet can show next steps without an invented contact link or QR', async () => {
  const ir = await readJson('fixtures/booklet/golden/EB1-hufshs.ir.json');
  ir.pages[5].qr = null;
  ir.pages[5].link = null;
  ir.pages[5].cta_detail = '적용 업무와 담당자를 함께 확인합니다.';
  ir.pages[5].contact_note = '운영 조건은 시작 전에 협의합니다.';
  const { html } = buildBookletHtml(ir, { font: 'AAAA', images: placeholderImages(ir), theme: brandTheme(ir.company.brand_design) });
  assert.ok(html.includes(ir.pages[5].cta_detail));
  assert.ok(html.includes(ir.pages[5].contact_note));
  assert.ok(!html.includes('class="qr"'));
  assert.ok(!html.includes('[QR 코드 자리]'));
  assert.ok(!html.includes('[기능 설명 링크]'));
});
