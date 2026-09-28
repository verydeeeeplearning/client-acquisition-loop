import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PERSPECTIVES, perspectivesViewer } from '../packages/booklet/product-marketing/perspectives/index.mjs';
import { pageCopy, validatePerspective } from '../packages/booklet/product-marketing/perspectives/common.mjs';
import { h } from '../packages/booklet/render.mjs';

const contents = {};
for (const item of PERSPECTIVES) contents[item.id] = JSON.parse(await fs.readFile(new URL(`../fixtures/booklet/product-marketing/perspectives/${item.id}.json`, import.meta.url), 'utf8'));
const uri = 'data:image/png;base64,aGVsbG8=';
const assets = { font: { family: 'Pretendard', css: '@font-face{font-family:Pretendard;src:local(Pretendard)}' }, mascotDataUri: uri, media: { cafe: uri, retail: uri, map: uri } };

test('perspective sources have three ordered narrative pages and independent reader viewpoints', () => {
  assert.deepEqual(PERSPECTIVES.map(item => item.id), ['story', 'map', 'dialogue']);
  const titles = [];
  for (const item of PERSPECTIVES) {
    const content = contents[item.id];
    assert.equal(validatePerspective(content), content);
    assert.deepEqual(content.pages.map(page => page.kind), ['cover', 'workflow', 'improvement']);
    titles.push(content.pages[0].title.join(' '));
  }
  assert.equal(new Set(titles).size, 3);
});

test('perspective contracts reject missing scope, page order and product screen slots', () => {
  for (const item of PERSPECTIVES) for (const mutate of [
    content => content.pages.reverse(),
    content => { content.pages[2].boundary = ''; },
    content => { content.pages[0].screens = ['SA01']; },
    content => { content.schema = 'published'; },
  ]) {
    const content = structuredClone(contents[item.id]);
    mutate(content);
    assert.throws(() => validatePerspective(content));
  }
});

test('new perspective renderers retain source content, original mascot and searchable scope', () => {
  for (const item of PERSPECTIVES) {
    const content = contents[item.id];
    const baseline = structuredClone(content);
    const html = item.render(content, assets);
    assert.equal((html.match(/data-kind="(?:cover|workflow|improvement)"/g) ?? []).length, 3);
    assert.ok(html.includes(uri));
    assert.ok(html.includes('font-variant-numeric:normal'));
    assert.ok(!html.includes('marketing-flywheel-title'), 'the new viewpoints do not reuse the prior circular figure');
    for (const page of content.pages) assert.ok(html.includes(h(page.boundary)));
    assert.deepEqual(content, baseline);
  }
});

test('perspective text is escaped and cannot add executable HTML', () => {
  for (const item of PERSPECTIVES) {
    const content = structuredClone(contents[item.id]);
    content.pages[0].summary = '<script>alert("inert")</script>';
    const html = item.render(content, assets);
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.throws(() => item.render(content, { ...assets, mascotDataUri: 'https://example.com/mascot.png' }));
  }
});

test('recursive copy audit includes new questions, captions and limits without internal source paths', () => {
  for (const content of Object.values(contents)) {
    const copy = pageCopy(content);
    for (const [index, page] of content.pages.entries()) {
      assert.ok(copy[index].includes(page.summary));
      assert.ok(copy[index].includes(page.boundary));
      assert.ok(!copy[index].includes(page.source));
    }
  }
  assert.ok(pageCopy(contents.dialogue)[2].includes(contents.dialogue.pages[2].boundary_title));
  assert.ok(pageCopy(contents.map)[0].includes(contents.map.pages[0].mapCaption));
});

test('perspective viewer offers nine images and only includes the previous round when available', () => {
  const html = perspectivesViewer(assets.font);
  assert.equal((html.match(/<img /g) ?? []).length, 9);
  assert.equal((html.match(/href="[^"]+\.pdf"/g) ?? []).length, 4);
  assert.equal((html.match(/<a /g) ?? []).length, 16);
  assert.ok(!html.includes('product-marketing-variants/index.html'));
  assert.ok(perspectivesViewer(assets.font, { previousHref: '../product-marketing-variants/index.html' }).includes('href="../product-marketing-variants/index.html"'));
});

test('the generated map has a reproducible asset hash and a recorded generation prompt', async () => {
  const record = JSON.parse(await fs.readFile(new URL('../fixtures/booklet/product-marketing/perspectives/assets.json', import.meta.url), 'utf8'));
  const map = record.assets.map;
  assert.equal(map.tool, 'built-in image_gen.imagegen');
  assert.equal(map.transparent_background, true);
  assert.ok(map.prompt.includes('No people'));
  const bytes = await fs.readFile(new URL(`../${map.path}`, import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), map.sha256);
  assert.ok(record.assets.cafe.path.includes('/before-'));
});
