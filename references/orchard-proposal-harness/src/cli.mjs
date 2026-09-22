#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { root, json, readJson, githubURL, publicURL } from './core.mjs';
import { collectWebsite, collectRepository } from './collect.mjs';
import { makePlan, verifyPlan } from './plan.mjs';
import { render } from './render.mjs';
import { qa } from './qa.mjs';

async function runDirectory() {
  const parent=path.join(root,'runs');await fs.mkdir(parent,{recursive:true});
  return fs.mkdtemp(path.join(parent,new Date().toISOString().replace(/[:.]/g,'-')+'-'));
}
export async function report(plan,brand,repo,out) {
  const sourceIndex=[...brand.pages.map(p=>({id:p.id,url:p.url,label:p.title})),...repo.sources.map(s=>({id:s.id,url:s.url,label:s.file}))];
  await json(path.join(out,'sources.json'),{commit:repo.commit,coverage:repo.coverage,sources:sourceIndex,assets:brand.assets.map(({data,...a})=>a)});
  const lines=['# 내부 검토 보고서','',`고객: ${plan.customer}`,`저장소 commit: ${repo.commit}`,'',
    '## 배포 전 확인','',...plan.review_notes.map(x=>`- ${x}`),'','## 가정 및 한계','',...plan.assumptions.map(x=>`- ${x}`),
    '',`전체 파일 ${repo.coverage.total}개 중 지원 텍스트 ${repo.coverage.included}개 분석, ${repo.coverage.excluded}개 제외. 제외 사유는 repository.json 참조.`,
    'PDF·PPTX·DOCX·이미지·LFS 포인터는 내용 전수 분석에 포함되지 않습니다. 제외된 문서에 핵심 제품 정보가 있는지 사람이 확인해야 합니다.',
    '','## 웹사이트 수집 경고','',...brand.warnings.map(w=>`- ${w.url||''}: ${w.error}`),
    '','## 주장별 근거',''];
  function walk(v) {if(!v||typeof v!=='object')return;if(v.evidence_ids)lines.push(`- [${v.kind}] ${v.text} — ${v.evidence_ids.join(', ')}`);Object.values(v).forEach(walk);}walk(plan);
  lines.push('','## 출처 색인','',...sourceIndex.map(s=>`- ${s.id}: ${s.label} — ${s.url}`));
  await fs.writeFile(path.join(out,'review.md'),lines.join('\n'));
}
async function main() {
  const [mode,...args]=process.argv.slice(2);
  if(mode==='qa') {if(args.length!==1)throw new Error('Usage: npm run qa -- /absolute/run-directory');console.log(await qa(path.resolve(args[0])));return;}
  if(!['generate','collect','demo'].includes(mode)||((mode==='generate'||mode==='collect')&&args.length!==2)||(mode==='demo'&&args.length)) {
    console.log('Usage:\n  npm run generate -- https://CUSTOMER https://github.com/OWNER/REPO\n  npm run collect -- https://CUSTOMER https://github.com/OWNER/REPO\n  npm run demo\n  npm run qa -- /absolute/run-directory');process.exitCode=1;return;
  }
  if(mode==='generate') {
    if(process.env.ALLOW_REPO_UPLOAD!=='true')throw new Error('Read README privacy notice, then set ALLOW_REPO_UPLOAD=true to approve sending selected source text to the API. collect mode makes no AI requests.');
    if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL)throw new Error('Set OPENAI_API_KEY and OPENAI_MODEL in local .env first.');
  }
  if(mode!=='demo'){githubURL(args[1]);await publicURL(args[0]);}
  const out=await runDirectory();console.log(`Output: ${out}`);
  try {
    let brand,repo,plan;
    if(mode==='demo') {
      const ref=await fs.readFile(path.join(root,'examples/beauty-and-beast-reference.html'),'utf8');
      const photo=ref.match(/class="cover-photo"[^>]*src="([^"]+)"/)?.[1];
      const logo=ref.match(/class="cover-logo"[^>]*src="([^"]+)"/)?.[1];
      brand={pages:[{id:'W1',url:'offline-reference',title:'미녀와야수짐 레퍼런스',font:'sans-serif',colors:[{color:'#285b46',count:1}]}],assets:[...(photo?[{kind:'photo',data:photo}]:[]),...(logo?[{kind:'logo',data:logo}]:[])],warnings:[{error:'OFFLINE DEMO — live website and API were not used.'}]};
      repo={commit:'DEMO-NOT-A-REPOSITORY-ANALYSIS',coverage:{total:0,included:0,excluded:0},sources:[{id:'R1',url:'offline-demo',file:'Demo proposal, not implementation evidence'}]};
      plan=await readJson(path.join(root,'examples/plan.json'));verifyPlan(plan,new Set(['W1','R1']));await json(path.join(out,'plan.json'),plan);
    } else {
      console.log('1/4 Collecting public brand evidence');brand=await collectWebsite(args[0],out);
      console.log('2/4 Read-only repository inventory');repo=await collectRepository(args[1],out);
      if(mode==='collect'){console.log('Collected locally; no AI API request. Inspect brand.json and repository.json before upload.');await json(path.join(out,'status.json'),{status:'collected',apiCalls:0});return;}
      console.log('3/4 Source-grounded content planning');plan=await makePlan(brand,repo,out);
    }
    await report(plan,brand,repo,out);await render(plan,brand,out);
    console.log('4/4 Desktop/mobile/navigation/print QA');const result=await qa(out);
    await json(path.join(out,'status.json'),{status:'review_required',demo:mode==='demo',automatedQA:result.passed,entry:'proposal.html',generatedAt:new Date().toISOString()});
    console.log(`Ready for human review: ${path.join(out,'proposal.html')}\nPDF: ${path.join(out,'proposal.pdf')}\nInternal evidence: review.md (do NOT send entire run folder to customers).`);
  } catch(e) {await json(path.join(out,'status.json'),{status:'failed',error:e.message});throw e;}
}
main().catch(e=>{console.error(`STOP: ${e.message}`);process.exitCode=1;});
