import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { MARKETING_VARIANTS, variantsViewer } from '../packages/booklet/product-marketing/variants/index.mjs';
import { requiredCopy } from '../packages/booklet/product-marketing/variants/common.mjs';
import { h } from '../packages/booklet/render.mjs';

const content = JSON.parse(await fs.readFile(new URL('../fixtures/booklet/product-marketing/content.json', import.meta.url), 'utf8'));
const assets = { font: { family: 'Pretendard', css: '@font-face{font-family:Pretendard;src:local(Pretendard)}' }, mascotDataUri: 'data:image/png;base64,aGVsbG8=' };

test('three marketing variants preserve the same three-page source and original image contract', () => {
  assert.deepEqual(MARKETING_VARIANTS.map(variant => variant.id), ['editorial', 'typography', 'infographic']);
  const baseline = structuredClone(content);
  const outputs = [];
  for (const variant of MARKETING_VARIANTS) {
    const html = variant.render(content, assets);
    outputs.push(html);
    assert.equal((html.match(/data-kind="(?:cover|decision|flywheel)"/g) ?? []).length, 3);
    for (const page of content.pages) {
      assert.ok(html.includes(h(page.summary)), `${variant.id}: summary`);
      assert.ok(html.includes(h(page.boundary)), `${variant.id}: boundary`);
    }
    assert.ok(html.includes(assets.mascotDataUri));
    assert.ok(html.includes('검토 근거'), `${variant.id}: the draft is evidence for confirmation, not its result`);
    assert.ok(html.includes('font-variant-numeric:normal'));
    assert.deepEqual(content, baseline);
  }
  assert.equal(new Set(outputs).size, 3);
});

test('variant helpers reject wrong proof types and external replacement images', () => {
  for (const variant of MARKETING_VARIANTS) {
    assert.throws(() => variant.render({ ...content, stage: 'approved' }, assets));
    assert.throws(() => variant.render(content, { ...assets, mascotDataUri: 'https://example.com/logo.png' }));
    const copy = structuredClone(content);
    copy.pages[0].screens = ['SA01'];
    assert.throws(() => variant.render(copy, assets));
  }
});

test('all variant templates escape content instead of treating authored text as markup', () => {
  for (const variant of MARKETING_VARIANTS) {
    const copy = structuredClone(content);
    copy.pages[0].summary = '<script>alert("inert")</script>';
    const html = variant.render(copy, assets);
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
  }
});

test('browser copy audit covers every key message, role and implementation boundary', () => {
  const copy = requiredCopy(content);
  assert.equal(copy.length, 3);
  for (const [index, page] of content.pages.entries()) {
    assert.ok(copy[index].includes(page.summary));
    assert.ok(copy[index].includes(page.boundary));
  }
  assert.ok(copy[1].includes(content.pages[1].states[1].actor));
  assert.ok(copy[2].includes(content.pages[2].targetlabel));
});

test('comparison viewer groups nine page images and links all four PDF deliverables', () => {
  const html = variantsViewer(content, assets.font);
  assert.equal((html.match(/<img /g) ?? []).length, 9);
  assert.equal((html.match(/<a /g) ?? []).length, 16);
  assert.equal((html.match(/href="[^"]+\.pdf"/g) ?? []).length, 4);
  assert.ok(html.includes('id="page-3"'));
  assert.ok(!html.includes('product-marketing-proof/'));
});
