import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from '../packages/booklet/render.mjs';
import { renderProductDetail, loadProductInputs } from '../packages/booklet/product-detail/render.mjs';
import { renderDiagram } from '../packages/booklet/product-detail/diagrams.mjs';
import { syncProductScreenRegistry } from '../packages/booklet/product-detail/registry.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
const reviewIndex=args.indexOf('--register-reviewed');
if(reviewIndex>=0){
  const reviewer=args[reviewIndex+1];
  if(!reviewer||reviewer.startsWith('--'))throw new Error('--register-reviewed needs a reviewer name');
  await syncProductScreenRegistry(root,{reviewedBy:reviewer,reviewedOn:new Date().toISOString().slice(0,10)});
  args.splice(reviewIndex,2);
}
const output=path.resolve(args[0] || path.join(root,'output/pdf/product-detail'));
const result=await renderProductDetail({root});
await fs.mkdir(output,{recursive:true});
for(const file of result.files)await fs.copyFile(file.path,path.join(output,file.name));
const {model,font,captures}=await loadProductInputs(root);
const generalIndex=path.join(root,'output/pdf/smb-general/index.html');
const generalAvailable=await fs.access(generalIndex).then(()=>true,()=>false);
const generalHref=path.relative(output,generalIndex).split(path.sep).map(encodeURIComponent).join('/');
await fs.mkdir(path.join(output,'diagrams'),{recursive:true});
for(const page of model.pages.filter(p=>p.diagram)) {
  const svg=renderDiagram(page.diagram).replace('<defs>',`<defs><style>${font.css}</style>`);
  await fs.writeFile(path.join(output,'diagrams',`page-${String(page.number).padStart(2,'0')}-${page.diagram.type}.svg`),svg);
}
const manifest={...result,files:result.files.map(({path:local,...file})=>file),screen_evidence:captures.map(({id,route,role,commit,sha256,data_mode})=>({id,route,role,commit,sha256,data_mode}))};
await fs.writeFile(path.join(output,'manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);
const index=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>마이파이소 제품 상세</title><style>${font.css}*{box-sizing:border-box}body{margin:0;background:#EDF0EE;color:#1E2124;font-family:Pretendard,sans-serif;letter-spacing:0}header{position:sticky;top:0;z-index:2;background:white;border-bottom:1px solid #CBD3CE;padding:16px 24px;display:flex;justify-content:space-between;align-items:center;gap:16px}h1{font-size:19px;margin:0}a{color:#2B5945;text-underline-offset:3px}nav{display:flex;gap:20px;font-size:14px;flex-wrap:wrap}main{max-width:1190px;padding:28px 24px;margin:auto}section{margin-bottom:28px;scroll-margin-top:90px}h2{font-size:15px;margin:0 0 9px;font-weight:550}img{display:block;width:100%;height:auto;border:1px solid #D8DDDA}footer{font-size:13px;padding:24px;text-align:center;color:#636363}@media(max-width:600px){header{padding:12px 14px;align-items:flex-start}h1{font-size:16px;max-width:180px}nav{gap:12px;font-size:13px}main{padding:18px 8px}h2{font-size:13px;line-height:1.5}}</style></head><body><header><h1>마이파이소 제품 상세</h1><nav><a href="product-detail.pdf">PDF</a><a href="screens.html">제품 화면</a><a href="../smb-general/index.html">업종별 6쪽 자료</a></nav></header><main>${model.pages.map(p=>`<section id="page-${p.number}"><h2>${String(p.number).padStart(2,'0')} · ${h(p.title)}</h2><a href="product-detail-page-${String(p.number).padStart(2,'0')}.png"><img src="product-detail-page-${String(p.number).padStart(2,'0')}.png" alt="${h(p.title)}" width="1123" height="794" ${p.number>1?'loading="lazy"':''}></a></section>`).join('')}</main><footer>제품 공통판 ${h(model.version)} · ${h(model.issued_on)}</footer></body></html>`;
await fs.writeFile(path.join(output,'index.html'),index.replace('<a href="../smb-general/index.html">업종별 6쪽 자료</a>', generalAvailable ? `<a href="${h(generalHref)}">업종별 6쪽 자료</a>` : ''));
await fs.mkdir(path.join(output,'screens'),{recursive:true});
for(const capture of captures)await fs.copyFile(path.join(root,capture.file),path.join(output,'screens',path.basename(capture.file)));
await fs.writeFile(path.join(output,'screens.html'),`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>마이파이소 제품 UI</title><style>${font.css}body{font-family:Pretendard,sans-serif;margin:24px;color:#1E2124}main{max-width:1100px;margin:auto}figure{margin:32px 0}img{max-width:100%;height:auto;border:1px solid #ddd}figcaption{line-height:1.7;margin-bottom:12px;font-size:15px}a{color:#2B5945}</style></head><body><main><a href="index.html">제품 상세 자료</a><h1>제품 UI · 가상 데이터</h1><p>원본 제품 UI에 문서용 가상 응답을 공급한 캡처다. 실제 백엔드·외부 연동 검증이나 고객 성과의 증거가 아니다.</p>${captures.map(c=>`<figure><figcaption><strong>${h(c.id)} · ${h(c.title)}</strong><br>${h(c.route)} · ${h(c.role)} · ${h(c.commit.slice(0,8))}</figcaption><img src="screens/${path.basename(c.file)}" alt="${h(c.title)}" loading="lazy"></figure>`).join('')}</main></body></html>`);
console.log(JSON.stringify({output,reused:result.reused,pdf_pages:result.layout.pdf_pages,problems:result.layout.problems,fingerprint:result.fingerprint},null,2));
