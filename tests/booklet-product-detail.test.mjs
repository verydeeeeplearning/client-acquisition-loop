import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { productDetailModel, productFingerprint } from '../packages/booklet/product-detail/model.mjs';
import { syncProductScreenRegistry } from '../packages/booklet/product-detail/registry.mjs';

const read = async name => JSON.parse(await fs.readFile(new URL(`../fixtures/booklet/product-detail/${name}`, import.meta.url), 'utf8'));
const ledger = await fs.readFile(new URL('../master/feature-ledger.yaml', import.meta.url), 'utf8').then(parse);

test('common product guide maps all current features to exactly ten fixed pages', async () => {
  const content = await read('content.json');
  const model = productDetailModel({ content, ledger });
  assert.equal(model.pages.length, 10);
  assert.deepEqual(model.pages.map(page => page.number), [1,2,3,4,5,6,7,8,9,10]);
  assert.equal(model.status.provided.length, 16);
  assert.equal(model.status.planned.length, 13);
  assert.equal(new Set(model.pages.flatMap(page => page.features)).size, 16);
  assert.equal(model.product, '마이파이소');
  assert.equal(model.pages[1].scope, 'design_partial');
});

test('unknown feature, missing coverage and duplicate page are rejected', async () => {
  const content = await read('content.json');
  const bad = structuredClone(content);
  bad.pages[2].features.push('F99');
  assert.throws(() => productDetailModel({ content: bad, ledger }), /Unknown feature/);
  const missing = structuredClone(content);
  missing.pages[9].features = [];
  assert.throws(() => productDetailModel({ content: missing, ledger }), /coverage/);
  const duplicate = structuredClone(content);
  duplicate.pages[9].number = 9;
  assert.throws(() => productDetailModel({ content: duplicate, ledger }), /page order/);
});

test('common guide rejects customer personalization and unverified autonomy status', async () => {
  const content = await read('content.json');
  assert.throws(() => productDetailModel({ content: { ...content, customer: 'customer' }, ledger }), /personalization/);
  const bad = structuredClone(content);
  bad.pages[1].scope = 'provided';
  assert.throws(() => productDetailModel({ content: bad, ledger }), /design_partial/);
});

test('fingerprint binds content, ledger, renderer, font and actual image bytes', () => {
  const input = { content: 'a', ledger: 'b', renderer: 'c', font: 'd', screens: ['e', 'f'] };
  assert.equal(productFingerprint(input), productFingerprint(structuredClone(input)));
  for (const key of Object.keys(input)) assert.notEqual(productFingerprint(input), productFingerprint({ ...input, [key]: 'changed' }));
});

test('fixed page kinds and required diagram fields cannot silently remove content', async () => {
  const content = await read('content.json');
  const swapped = structuredClone(content);
  swapped.pages[9].kind = 'status';
  assert.throws(() => productDetailModel({content: swapped, ledger}), /page kind/);
  const broken = structuredClone(content);
  broken.pages[1].diagram.nodes.pop();
  assert.throws(() => productDetailModel({content: broken, ledger}), /diagram/);
  const noCopy = structuredClone(content);
  noCopy.pages[2].technical = [];
  assert.throws(() => productDetailModel({content: noCopy, ledger}), /technical/);
});

test('screen registration preserves an existing failed review and needs explicit review for new images', async t => {
  const root=fileURLToPath(new URL('../',import.meta.url));
  const base=path.join(root,'runtime/product-detail-registry-tests');
  await fs.mkdir(base,{recursive:true});
  const work=await fs.mkdtemp(path.join(base,'case-'));
  t.after(async()=>{assert.equal(path.dirname(path.resolve(work)),path.resolve(base));await fs.rm(work,{recursive:true,force:true});});
  await fs.mkdir(path.join(work,'master'),{recursive:true});
  await fs.mkdir(path.join(work,'fixtures/booklet/product-detail'),{recursive:true});
  await fs.mkdir(path.join(work,'assets/screens'),{recursive:true});
  const capture=(await read('screens.json'))[0];
  const registry=parse(await fs.readFile(path.join(root,'master/screen-assets.yaml'),'utf8'));
  const entry=structuredClone(registry.assets.find(s=>s.id===capture.id));
  entry.neutral_brand_check.result='failed';
  entry.approval={status:'approved',approved_by:'reviewer',approved_on:'2026-09-28'};
  registry.assets=[entry];
  await fs.copyFile(path.join(root,capture.file),path.join(work,capture.file));
  await fs.writeFile(path.join(work,'fixtures/booklet/product-detail/screens.json'),JSON.stringify([capture]));
  await fs.writeFile(path.join(work,'master/screen-assets.yaml'),stringify(registry));
  const after=await syncProductScreenRegistry(work);
  assert.equal(after.assets[0].neutral_brand_check.result,'failed');
  registry.assets=[];
  await fs.writeFile(path.join(work,'master/screen-assets.yaml'),stringify(registry));
  await assert.rejects(syncProductScreenRegistry(work),/explicit neutral review/);
});
