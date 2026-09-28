import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { marketingProofHtml, marketingProofViewer, validateMarketingProof } from '../packages/booklet/product-marketing/html.mjs';
import { flywheelSvg } from '../packages/booklet/product-marketing/diagrams.mjs';

const content = JSON.parse(await fs.readFile(new URL('../fixtures/booklet/product-marketing/content.json', import.meta.url), 'utf8'));
const assets = { font: { family: 'Pretendard', css: '@font-face{font-family:Pretendard;src:local(Pretendard)}' }, mascotDataUri: 'data:image/png;base64,aGVsbG8=' };

test('marketing design proof keeps three distinct page roles and excludes product screens', () => {
  assert.equal(validateMarketingProof(content), content);
  for (const mutate of [
    value => value.pages.pop(),
    value => value.pages.reverse(),
    value => { value.stage = 'approved'; },
    value => { value.pages[0].screens = ['SA01']; },
    value => { value.pages[1].states[0].title = ''; },
    value => { value.pages[2].targetlabel = ''; },
  ]) {
    const copy = structuredClone(content);
    mutate(copy);
    assert.throws(() => validateMarketingProof(copy));
  }
});

test('marketing HTML uses one original mascot image and escapes authored copy', () => {
  const copy = structuredClone(content);
  copy.pages[0].summary = '<script>alert("no")</script>';
  const html = marketingProofHtml(copy, assets);
  assert.equal((html.match(/class="page /g) ?? []).length, 3);
  assert.equal((html.match(/<img /g) ?? []).length, 1);
  assert.ok(html.includes(assets.mascotDataUri));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('font-variant-numeric:normal'));
  assert.throws(() => marketingProofHtml(content, { ...assets, mascotDataUri: 'https://example.com/new-logo.png' }));
});

test('flywheel keeps implementation labels and explicit target relationships in editable SVG', () => {
  const svg = flywheelSvg();
  assert.equal((svg.match(/data-station=/g) ?? []).length, 6);
  assert.equal((svg.match(/data-relationship="available"/g) ?? []).length, 1);
  assert.ok(svg.includes('연결 개발 중'));
  assert.ok(svg.includes('일부 구현'));
  assert.ok(svg.includes('stroke-dasharray='));
  assert.ok(svg.includes('aria-labelledby="marketing-flywheel-title marketing-flywheel-desc"'));
  assert.ok(!/NaN|undefined/.test(svg));
});

test('proof viewer links only the proof PDF and its three page images', () => {
  const html = marketingProofViewer(content);
  assert.equal((html.match(/<img /g) ?? []).length, 3);
  assert.equal((html.match(/<a /g) ?? []).length, 4);
  assert.ok(html.includes('href="marketing-proof.pdf"'));
  assert.ok(!html.includes('product-detail.pdf'));
});
