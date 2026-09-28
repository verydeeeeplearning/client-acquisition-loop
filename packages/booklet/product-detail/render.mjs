import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { createHash } from 'node:crypto';
import { bookletFont, renderDocument } from '../render.mjs';
import { productDetailModel, productFingerprint } from './model.mjs';
import { productDetailHtml } from './html.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = file => fs.readFile(file,'utf8').then(JSON.parse);
const check = (ok, message) => { if(!ok)throw new Error(message); };

export async function loadProductInputs(root = ROOT) {
  const content=await json(path.join(root,'fixtures/booklet/product-detail/content.json'));
  const ledger=await fs.readFile(path.join(root,'master/feature-ledger.yaml'),'utf8').then(parse);
  const captures=await json(path.join(root,'fixtures/booklet/product-detail/screens.json'));
  const registry=await fs.readFile(path.join(root,'master/screen-assets.yaml'),'utf8').then(parse);
  const sourceCheck=await json(path.join(root,'fixtures/booklet/product-detail/capture-source.json'));
  const fixtureSha=sha(await fs.readFile(path.join(root,'fixtures/booklet/product-detail/upstream.mjs')));
  const model=productDetailModel({content,ledger});
  const images={};
  for(const capture of captures) {
    check(/^SA\d{2,3}$/.test(capture.id)&&!images[capture.id],`Invalid or duplicate screen ID ${capture.id}`);
    check(/^assets\/screens\/product-[a-z-]+\.png$/.test(capture.file),`Unsafe screen path ${capture.file}`);
    check(capture.commit===content.source_commit,`Screen source mismatch ${capture.id}`);
    check(capture.data_mode==='neutral_fixture_upstream'&&capture.source_ui_modified===false,`Screen provenance missing ${capture.id}`);
    check(capture.source_digest===sourceCheck.digest&&capture.commit===sourceCheck.commit&&capture.fixture_sha256===fixtureSha,`Screen source audit mismatch ${capture.id}`);
    const registered=registry.assets.find(item=>item.id===capture.id);
    check(registered?.sha256===capture.sha256&&registered.file===capture.file&&registered.capture.commit===capture.commit&&registered.neutral_brand_check.result==='passed',`Screen not registered ${capture.id}`);
    const bytes=await fs.readFile(path.join(root,capture.file));
    check(sha(bytes)===capture.sha256,`Screen hash mismatch ${capture.id}`);
    images[capture.id]={...capture,src:`data:image/png;base64,${bytes.toString('base64')}`};
  }
  for(const p of model.pages)for(const id of p.screens)check(images[id],`Missing screen ${id}`);
  return {model,ledger,captures,images,registry,font:await bookletFont()};
}

async function verifiedCache(directory, fingerprint) {
  let manifest;
  try {manifest=await json(path.join(directory,'manifest.json'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
  check(manifest.fingerprint===fingerprint&&manifest.layout?.passed===true&&manifest.layout.pdf_pages===10,'Invalid product guide cache manifest');
  const expected=new Map([['product-detail.html','catalogue_html'],['product-detail.pdf','catalogue_pdf'],['product-detail-overview.png','catalogue_overview'],...Array.from({length:10},(_,i)=>[`product-detail-page-${String(i+1).padStart(2,'0')}.png`,'catalogue_page'])]);
  check(Array.isArray(manifest.files)&&manifest.files.length===expected.size&&new Set(manifest.files.map(f=>f.name)).size===expected.size&&manifest.files.every(f=>expected.get(f.name)===f.kind),'Incomplete or duplicate product guide cache');
  for(const file of manifest.files) {
    check(file.name===path.basename(file.name),'Unsafe cache file path');
    check(sha(await fs.readFile(path.join(directory,file.name)))===file.sha256,`Product guide cache changed: ${file.name}`);
  }
  return {...manifest,reused:true,files:manifest.files.map(file=>({...file,path:path.join(directory,file.name)}))};
}

// Compatible with createPrepService's catalogueRenderer injection. Role and customer
// do not enter the model or cache key; the common artifact is reused across customers.
export async function renderProductDetail({root=ROOT,cacheDir=path.join(root,'runtime/product-detail-cache'),browserExecutable,mode='fixture'}={}) {
  const {model,ledger,captures,images,registry,font}=await loadProductInputs(root);
  check(['fixture','dry_run','live'].includes(mode),'Unknown product guide mode');
  if(mode!=='fixture')check(model.approval?.status==='approved'&&ledger.features.every(f=>f.approval?.status==='approved')&&captures.every(c=>registry.assets.find(s=>s.id===c.id)?.approval.status==='approved'),'Product guide content and screens require publication approval');
  const renderer=[];
  for(const file of ['model.mjs','html.mjs','diagrams.mjs','render.mjs','../render.mjs'])renderer.push(await fs.readFile(new URL(file,import.meta.url),'utf8'));
  const fingerprint=productFingerprint({content:model,ledger,renderer,font:font.sha256,screens:captures});
  const directory=path.join(cacheDir,`common-${fingerprint.slice(0,20)}`);
  const cached=await verifiedCache(directory,fingerprint);
  if(cached)return cached;
  await fs.mkdir(cacheDir,{recursive:true});
  const staging=await fs.mkdtemp(path.join(cacheDir,'.product-detail-'));
  const html=productDetailHtml(model,{font,images});
  const result=await renderDocument({html,expectedPages:10,outputDir:staging,name:'product-detail',kinds:{html:'catalogue_html',page:'catalogue_page',pdf:'catalogue_pdf',overview:'catalogue_overview'},browserExecutable,fontFamily:font.family,pageSize:{width:1123,height:794}});
  const manifest={schema:'cal.product-detail-render/v1',version:model.version,role:'common',fingerprint,source_commit:model.source_commit,layout:{passed:result.problems.length===0,problems:result.problems,pdf_pages:result.pdfPages,font:{family:font.family,sha256:font.sha256}},feature_ids:[...model.status.provided,...model.status.planned].map(f=>f.id),files:result.files.map(({path:local,...file})=>file)};
  await fs.writeFile(path.join(staging,'manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);
  check(manifest.layout.passed,`Product layout failed at ${staging}: ${JSON.stringify(result.problems)}`);
  try {await fs.rename(staging,directory);}
  catch(error) {
    if(!['EEXIST','ENOTEMPTY','EPERM'].includes(error.code))throw error;
    const winner=await verifiedCache(directory,fingerprint);
    if(!winner)throw error;
    check(path.dirname(path.resolve(staging))===path.resolve(cacheDir)&&path.basename(staging).startsWith('.product-detail-'),'Unsafe staging cleanup');
    await fs.rm(staging,{recursive:true,force:true});
    return winner;
  }
  return {...manifest,reused:false,files:manifest.files.map(file=>({...file,path:path.join(directory,file.name)}))};
}
