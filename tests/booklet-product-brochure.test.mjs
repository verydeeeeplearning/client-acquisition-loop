import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { productBrochureHtml, productBrochureViewer, validateProductBrochure } from '../packages/booklet/product-brochure/html.mjs';

const content = JSON.parse(await fs.readFile(new URL('../fixtures/booklet/product-brochure/content.json', import.meta.url), 'utf8'));
const assets = { font: { family: 'Pretendard', css: '@font-face{font-family:Pretendard;src:local(Pretendard)}' }, mascotDataUri: 'data:image/png;base64,aGVsbG8=' };

test('customer brochure requires its ten ordered page roles and authored copy', () => {
  assert.equal(validateProductBrochure(content), content);
  for (const mutate of [
    value => value.pages.pop(),
    value => value.pages.reverse(),
    value => { value.pages[0].title = ''; },
    value => { delete value.pages[1].lead; },
  ]) {
    const copy = structuredClone(content);
    mutate(copy);
    assert.throws(() => validateProductBrochure(copy));
  }
});

test('HTML escapes authored text and only embeds the supplied R6 image', () => {
  const copy = structuredClone(content);
  copy.pages[0].title = '<script>alert("no")</script>';
  copy.pages[1].lead = '<img src=x onerror="alert(1)">';
  const html = productBrochureHtml(copy, assets);
  assert.equal((html.match(/class="page(?: |")/g) ?? []).length, 10);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>'));
  const images = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)];
  assert.ok(images.length > 0);
  assert.ok(images.every(image => image[1] === assets.mascotDataUri));
  assert.throws(() => productBrochureHtml(content, { ...assets, mascotDataUri: 'https://example.com/logo.png' }));
});

test('customer-visible copy has no implementation statuses or internal feature codes', () => {
  const html = productBrochureHtml(content, assets);
  const visible = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ');
  assert.ok(!/개발\s*중|일부\s*구현|미구현|구현\s*(완료|예정)|현재\s*구현|개발\s*완료|로드맵|roadmap|planned|\b(?:F\d{2}|APR|AST|TSK|ONB|SUP)\b/i.test(visible));
});

test('viewer links the brochure PDF and all ten page images', () => {
  const html = productBrochureViewer(content);
  assert.equal((html.match(/<img /g) ?? []).length, 10);
  assert.ok(html.includes('href="product-brochure.pdf"'));
  for (let page = 1; page <= 10; page++) assert.ok(html.includes(`product-brochure-page-${String(page).padStart(2, '0')}.png`));
  assert.ok(!html.includes('product-detail.pdf'));
});
