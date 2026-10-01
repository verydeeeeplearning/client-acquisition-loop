import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from '../packages/core/util.mjs';
import { loadFixedProductBrochure } from '../packages/booklet/product-brochure/render.mjs';
import { loadMaster } from '../packages/master/index.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { classifySegment } from '../packages/prep/classify.mjs';
import { approvedSixPageCards } from '../packages/orchard/six-page-plan.mjs';
import { renderPackLanding } from '../apps/portal/views.mjs';
import { createApp } from '../apps/portal/app.mjs';

const workspace = fileURLToPath(new URL('../', import.meta.url));

async function fixture(t) {
  const base = path.join(workspace, 'runtime/coldcall-contract-tests');
  await fs.mkdir(base, { recursive: true });
  const root = await fs.mkdtemp(path.join(base, 'case-'));
  t.after(async () => { assert.equal(path.dirname(root), base); await fs.rm(root, { recursive: true, force: true }); });
  const output = path.join(root, 'output/pdf/product-brochure');
  const sourceDir = path.join(root, 'fixtures/booklet/product-brochure');
  const rendererDir = path.join(root, 'packages/booklet/product-brochure');
  for (const dir of [output, sourceDir, rendererDir]) await fs.mkdir(dir, { recursive: true });
  const source = JSON.stringify({ brand: '마이파이소', subtitle: '운영 파트너' });
  const renderer = 'fixture-renderer';
  const pdf = '%PDF-fixed-fixture';
  await fs.writeFile(path.join(sourceDir, 'content.json'), source);
  await fs.writeFile(path.join(rendererDir, 'html.mjs'), renderer);
  await fs.writeFile(path.join(output, 'product-brochure.pdf'), pdf);
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify({ schema: 'cal.product-brochure-render/v1', version: '2.0', passed: true, pages: 10, source_sha256: hash(source), renderer_sha256: hash(renderer), files: [{ kind: 'brochure_pdf', name: 'product-brochure.pdf', sha256: hash(pdf) }] }));
  await fs.writeFile(path.join(output, 'pdf-check.json'), JSON.stringify({ passed: true, pages: 10 }));
  return { root, output, sourceDir, rendererDir, pdf, options: { root, version: '2.0', pdfSha256: hash(pdf), cacheDir: path.join(root, 'cache') } };
}

test('fixed product brochure is shared atomically and refuses modified cache bytes', async t => {
  const data = await fixture(t);
  const results = await Promise.all([loadFixedProductBrochure(data.options), loadFixedProductBrochure(data.options)]);
  assert.equal(results[0].fingerprint, results[1].fingerprint);
  const reused = await loadFixedProductBrochure(data.options);
  assert.equal(reused.reused, true);
  assert.equal(reused.role, 'common');
  assert.equal(reused.format, 'product-brochure-10p');
  const pdf = reused.files.find(file => file.kind === 'catalogue_pdf');
  assert.equal((await fs.readFile(pdf.path)).toString(), data.pdf);
  await fs.writeFile(pdf.path, 'changed');
  await assert.rejects(loadFixedProductBrochure(data.options), { code: 'ARTIFACT_CHANGED' });
});

test('T34: original brochure HTML links resolve from actual pack and common HTTP routes', async t => {
  const data = await fixture(t);
  const guide = await loadFixedProductBrochure(data.options);
  const token = 'fixture-public-token';
  const getArtifact = async (_token, name) => {
    const file = guide.files.find(file => file.name === name);
    return file && { body: await fs.readFile(file.path), contentType: file.mime, sha256: file.sha256 };
  };
  const service = { getPublicPack: async value => value === token ? { pack: { token, manifest: { format: 'booklet-6p', catalogue: { format: 'product-brochure-10p' } } }, account: { name: 'Fictional company' } } : null, getArtifact, getCommonArtifact: getArtifact };
  const server = createApp({ service, mode: 'fixture' }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const route of [`/p/${token}/catalogue`, `/p/${token}/files/catalogue.html`, '/materials/fixture-material/catalogue']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    const html = await response.text();
    assert.equal(hash(html), guide.files.find(file => file.kind === 'catalogue_html').sha256);
    const href = html.match(/<a href="([^"]+)"/)[1];
    const pdf = await fetch(new URL(href, response.url));
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get('content-type'), /^application\/pdf/);
    assert.equal(hash(Buffer.from(await pdf.arrayBuffer())), hash(data.pdf));
  }
});

test('a stale source, changed PDF and wrong campaign digest cannot replace the fixed brochure', async t => {
  for (const [file, value, code] of [['source', 'changed', 'PRODUCT_BROCHURE_STALE'], ['pdf', 'changed', 'ARTIFACT_CHANGED'], ['renderer', 'changed', 'PRODUCT_BROCHURE_STALE']]) {
    const data = await fixture(t);
    const target = file === 'source' ? path.join(data.sourceDir, 'content.json') : file === 'renderer' ? path.join(data.rendererDir, 'html.mjs') : path.join(data.output, 'product-brochure.pdf');
    await fs.writeFile(target, value);
    await assert.rejects(loadFixedProductBrochure(data.options), { code });
  }
  const data = await fixture(t);
  await assert.rejects(loadFixedProductBrochure({ ...data.options, pdfSha256: '0'.repeat(64) }), { code: 'PRODUCT_BROCHURE_VERSION_CHANGED' });
});

test('T17: malformed matching brochure source stays a typed shared error without cache writes', async t => {
  const data = await fixture(t), source = '{invalid';
  await fs.writeFile(path.join(data.sourceDir, 'content.json'), source);
  const file = path.join(data.output, 'manifest.json'), manifest = JSON.parse(await fs.readFile(file, 'utf8'));
  manifest.source_sha256 = hash(source);
  await fs.writeFile(file, JSON.stringify(manifest));
  await assert.rejects(loadFixedProductBrochure(data.options), { code: 'PRODUCT_BROCHURE_INVALID' });
  await assert.rejects(fs.access(data.options.cacheDir), { code: 'ENOENT' });
});

test('approved six-page packs cover the six operating industries and keep segment aliases aligned', async () => {
  const master = await loadMaster();
  const cards = await new YamlPackRepository({ root: workspace }).allCards();
  const release = masterRelease(master, { mode: 'fixture', sixPageCards: cards });
  assert.deepEqual(Object.keys(release.industry_packs).sort(), ['beauty_wellness', 'cafe_restaurant', 'education', 'fitness', 'home_services', 'retail']);
  assert.ok(!release.scenarios.some(item => item.id === 'GPRO'));
  for (const card of cards.filter(item => item.status === 'approved')) {
    const result = classifySegment({ master, industryId: card.industry_id, subsegmentId: card.segment_id, facts: [{ id: 'F1', kind: card.perspective === 'franchisee' ? 'franchisee_of' : 'franchise_disclosure_absent', text: '운영 역할 확인' }] });
    assert.equal(result.hold, null);
    assert.ok(approvedSixPageCards({ segment: result.segment, cards, approvedCardIds: [card.id] }).some(item => item.id === card.id));
  }
  const cafe = cards.find(card => card.id === 'GCAF');
  for (const id of ['general_restaurant', 'quick_delivery', 'pub_bar']) assert.equal(approvedSixPageCards({ segment: { industry_id: 'cafe_restaurant', entity_role: 'independent_business', subsegment_id: id }, cards, approvedCardIds: [cafe.id] })[0].id, cafe.id);
  const changed = structuredClone(cards);
  changed.find(card => card.id === 'GCAF').ir.pages[0].headline[0] += ' 변경';
  assert.notEqual(release.id, masterRelease(master, { mode: 'fixture', sixPageCards: changed }).id);
});

test('six-page customer landing shows its images and actual PDF links without a nonexistent demo', () => {
  const files = [{ name: 'booklet.pdf', kind: 'booklet_pdf' }, { name: 'catalogue.pdf', kind: 'catalogue_pdf' }, ...Array.from({ length: 6 }, (_, index) => ({ name: `page-0${index + 1}.png`, kind: 'booklet_page' }))];
  const html = renderPackLanding({ account: { name: '<고객>' }, pack: { token: 'test-token', manifest: { format: 'booklet-6p', files } } });
  assert.ok(html.includes('&lt;고객&gt;'));
  assert.equal((html.match(/<img /g) ?? []).length, 6);
  assert.ok(html.includes('/p/test-token/files/catalogue.pdf'));
  assert.ok(html.includes('/p/test-token/files/booklet.pdf'));
  assert.ok(!html.includes('/p/test-token/demo'));
  assert.ok(!html.includes('/p/test-token/summary'));
});
