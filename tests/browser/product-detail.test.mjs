import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { renderProductDetail, loadProductInputs } from '../../packages/booklet/product-detail/render.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
async function workspace(t) {
  const base=path.join(root,'runtime/product-detail-tests');
  await fs.mkdir(base,{recursive:true});
  const work=await fs.mkdtemp(path.join(base,'case-'));
  t.after(async()=>{
    assert.equal(path.dirname(path.resolve(work)),path.resolve(base));
    assert.ok(path.basename(work).startsWith('case-'));
    await fs.rm(work,{recursive:true,force:true});
  });
  return work;
}

test('product guide is ten A4 landscape pages with loaded images, nine diagrams and no content overlap', {timeout:120000}, async t=>{
  const work=await workspace(t);
  const first=await renderProductDetail({root,cacheDir:work,role:'owner'});
  assert.equal(first.layout.pdf_pages,10);
  assert.deepEqual(first.layout.problems,[]);
  const again=await renderProductDetail({root,cacheDir:work,role:'franchise_headquarters'});
  assert.equal(again.reused,true);
  assert.equal(again.fingerprint,first.fingerprint);
  assert.deepEqual(again.files.map(f=>f.sha256),first.files.map(f=>f.sha256));
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1123,height:794}});
  await page.goto(pathToFileURL(first.files.find(f=>f.kind==='catalogue_html').path).href);
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('.page').count(),10);
  assert.equal(await page.locator('.diagram svg').count(),9);
  const metrics=await page.evaluate(()=>({
    missing:[...document.images].filter(i=>!i.complete||i.naturalWidth===0).length,
    pages:[...document.querySelectorAll('.page')].map(n=>({width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height})),
    overlaps:[...document.querySelectorAll('.page')].flatMap(section=>{
      const body=section.querySelector('.body'),next=section.querySelector('.feedback');
      if(!body||!next)return [];
      const top=next.getBoundingClientRect().top;
      return [...body.querySelectorAll('p,img,figcaption,h3,table')].filter(n=>n.getBoundingClientRect().bottom>top-5).map(n=>({page:section.dataset.page,tag:n.tagName}));
    }),
  }));
  assert.equal(metrics.missing,0);
  assert.deepEqual(metrics.overlaps,[]);
  for(const p of metrics.pages){assert.ok(p.width>1122&&p.width<1124);assert.ok(p.height>793&&p.height<795);}
  for(const mode of ['dry_run','live'])await assert.rejects(renderProductDetail({root,cacheDir:work,mode}),/publication approval/);

  const directory=path.dirname(first.files[0].path),file=path.join(directory,'manifest.json');
  const original=JSON.parse(await fs.readFile(file,'utf8'));
  const duplicate=structuredClone(original),aPage=duplicate.files.find(f=>f.kind==='catalogue_page');
  duplicate.files=duplicate.files.map(f=>f.kind==='catalogue_page'?aPage:f);
  await fs.writeFile(file,JSON.stringify(duplicate));
  await assert.rejects(renderProductDetail({root,cacheDir:work}),/duplicate product guide cache/);
  await fs.writeFile(file,JSON.stringify(original));
  await fs.appendFile(first.files.find(f=>f.kind==='catalogue_pdf').path,'changed');
  await assert.rejects(renderProductDetail({root,cacheDir:work}),/cache changed/);
});

test('concurrent common renders share one complete cache and remove the losing staging', {timeout:120000}, async t=>{
  const work=await workspace(t);
  const results=await Promise.all([renderProductDetail({root,cacheDir:work}),renderProductDetail({root,cacheDir:work})]);
  assert.equal(results[0].fingerprint,results[1].fingerprint);
  assert.deepEqual((await fs.readdir(work)).filter(name=>name.startsWith('.product-detail-')),[]);
  assert.equal((await fs.readdir(work)).filter(name=>name.startsWith('common-')).length,1);
});

test('saved captures match source audit, registry and image bytes', async()=>{
  const inputs=await loadProductInputs(root);
  assert.equal(inputs.captures.length,16);
  for(const capture of inputs.captures){
    assert.equal(capture.source_ui_modified,false);
    assert.equal(capture.data_mode,'neutral_fixture_upstream');
    assert.ok(inputs.registry.assets.some(s=>s.id===capture.id&&s.sha256===capture.sha256));
  }
});
