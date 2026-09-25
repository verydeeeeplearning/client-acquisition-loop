import fs from 'node:fs/promises';
import path from 'node:path';
import {hash,requireValue,safeError} from '../core/util.mjs';
import {collectWebsite,collectRepository} from '../../references/orchard-proposal-harness/src/collect.mjs';
import {AI,makePlan,verifyPlan} from '../../references/orchard-proposal-harness/src/plan.mjs';
import {render} from '../../references/orchard-proposal-harness/src/render.mjs';
import {qa} from '../../references/orchard-proposal-harness/src/qa.mjs';

const short=(value,max)=>[...String(value??'')].slice(0,max).join('')||'확인이 필요합니다.';
const claim=(text,kind,evidenceId)=>({text:short(text,100),kind,evidence_ids:[evidenceId]});

function fixturePlan(account,release,scenario,existingPlan){
 const featureIds=scenario.feature_ids.filter(id=>release.features.some(f=>f.id===id&&['released','configurable'].includes(f.status)));
 const features=featureIds.map(id=>release.features.find(f=>f.id===id));
 const facts=(account.facts??[]).filter(f=>!f.criterion);
 const steps=(scenario.steps??[]).slice(0,4);
 while(steps.length<3)steps.push('현재 업무 조건 확인');
 const signal=facts[0]?.text??`${account.name}의 실제 업무는 확인이 필요합니다.`;
 const detailFeatures=[...features,{title:'첫 적용 조건',description:'실제 자료와 제공 범위를 확인한 뒤 적용 가능성을 검토합니다.'}].slice(0,3);
 while(detailFeatures.length<3)detailFeatures.push(detailFeatures.at(-1));
 return {
  customer:short(account.name,36),tone:'공개 자료와 승인 기능을 구분한 검토 초안',brand_reason:'합성 검증용 브랜드 자료이며 실제 고객 디자인은 아닙니다.',
  cover:{title:short(existingPlan.headline,48),subtitle:short(`${account.name}의 업무에 맞는 적용 범위를 함께 확인합니다.`,90)},
  problem:{title:short(`${scenario.title}, 현재 방식은 어떠신가요?`,48),context:short(existingPlan.context,100),
   signals:[claim(signal,'hypothesis','W1'),claim(scenario.pain,'hypothesis','W1')],
   priorities:[claim(`${scenario.title}의 처리 흐름 확인`,'proposal','R1'),claim('담당자와 다음 행동을 함께 정리','proposal','R1')]},
  insight:{title:short(`${scenario.title}의 다음 장면`,48),context:short(scenario.pain,90),root:short('고객 요청 접수',24),
   branches:steps.map((step,i)=>({title:short(step,28),body:short(`단계 ${i+1}에서 담당자가 실제 처리 기준을 확인합니다.`,65)})),
   takeaway:claim('현재 업무와 승인된 기능의 연결 범위를 확인합니다.','proposal','R1')},
  action:{title:short('작은 업무 하나부터 검토합니다.',48),body:short('현재 자료와 담당자의 확인 절차를 바탕으로 적용 조건을 정합니다.',100),cta:short('적용안 살펴보기',30),topics:['고객 요청과 담당자 업무','확인할 제품 기능','실제 도입에 필요한 조건']},
  details:detailFeatures.map((f,i)=>({title:short(f.title,24),heading:short(i===2?'도입 전에 확인할 범위':`${f.title} 적용 검토`,48),body:short(f.description,200),
   items:[claim('현재 업무의 입력과 담당자를 확인합니다.','hypothesis','W1'),claim(`${f.title}의 제공 범위를 확인합니다.`,'proposal','R1'),claim('가상 데이터로 처리 전후를 점검합니다.','proposal','R1')],
   caveat:'개발 검증용 합성 사례입니다. 실제 기능·연동·성과는 별도 확인해야 합니다.'})),
  assumptions:['모든 업체 정보와 제품 기능은 개발 검증용 합성 자료입니다.'],review_notes:['실제 고객과 제품 릴리스의 근거·표현·이미지 권리를 확인해야 합니다.']
 };
}

async function completed(directory,inputHash){
 let status;
 try{status=JSON.parse(await fs.readFile(path.join(directory,'status.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}
 requireValue(status.input_hash===inputHash,'Orchard checkpoint belongs to different inputs','ORCHARD_INPUT_CHANGED');
 requireValue(status.status==='qa_passed','Orchard call was interrupted; reconcile before replay','ORCHARD_CALL_UNRESOLVED');
 const html=await fs.readFile(path.join(directory,'proposal.html'));
 const pdf=await fs.readFile(path.join(directory,'proposal.pdf'));
 requireValue(hash(html)===status.html_hash&&hash(pdf)===status.pdf_hash,'Orchard artifact changed after QA','ORCHARD_ARTIFACT_CHANGED');
 return {files:[{name:'proposal.html',kind:'orchard_proposal',mime:'text/html; charset=utf-8',body:html},{name:'proposal.pdf',kind:'orchard_proposal_pdf',mime:'application/pdf',body:pdf}],qa:status.qa,commit:status.commit,model_calls:status.model_calls,reused:true};
}

export async function generateOrchardProposal({account,release,scenario,plan,outputDir,mode,env={},maxAiCalls=180,websiteCollector=collectWebsite,repositoryCollector=collectRepository,planner=makePlan,renderer=render,validator=qa}){
 requireValue(account?.id&&account.website&&release?.id&&scenario?.id&&plan?.scenario_id===scenario.id,'Orchard proposal inputs are incomplete','ORCHARD_INPUT_REQUIRED');
 const repository=release.source_repository;
 if(mode!=='fixture')requireValue(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(repository?.url??'')&&/^[a-f0-9]{40}$/i.test(repository?.commit??''),'Approved product release must pin a GitHub repository URL and commit','ORCHARD_REPOSITORY_REQUIRED');
 const inputHash=hash({account,release,scenario,plan});
 const prior=await completed(outputDir,inputHash);if(prior)return prior;
 await fs.mkdir(outputDir,{recursive:true,mode:0o700});
 const statusPath=path.join(outputDir,'status.json');
 let claim;
 try{claim=await fs.open(statusPath,'wx',0o600);}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  const finished=await completed(outputDir,inputHash);
  requireValue(finished,'Orchard call was interrupted; reconcile before replay','ORCHARD_CALL_UNRESOLVED');
  return finished;
 }
 try{await claim.writeFile(JSON.stringify({status:'call_unknown',input_hash:inputHash}));}
 finally{await claim.close();}
 // This directory is outside the Git checkout. Only proposal.html/pdf may enter a public pack.
 try{
  let brand,source,orchardPlan,modelCalls=0;
  if(mode==='fixture'){
   brand={pages:[{id:'W1',url:account.website,title:account.name,font:'sans-serif',colors:[{color:release.material?.accent??'#285b46',count:1}]}],assets:[],warnings:[]};
   source={commit:'FIXTURE',coverage:{total:1,included:1,excluded:0},sources:[{id:'R1',url:'fixture:approved-release',file:'synthetic-product-release'}]};
   orchardPlan=fixturePlan(account,release,scenario,plan);
   await fs.writeFile(path.join(outputDir,'brand.json'),JSON.stringify(brand));
   await fs.writeFile(path.join(outputDir,'repository.json'),JSON.stringify(source));
   await fs.writeFile(path.join(outputDir,'plan.json'),JSON.stringify(orchardPlan));
  }else{
   requireValue(env.OPENAI_API_KEY&&env.OPENAI_MODEL,'Orchard OpenAI API key and model are required','ORCHARD_PROVIDER_REQUIRED');
   requireValue(Number.isInteger(maxAiCalls)&&maxAiCalls>0&&maxAiCalls<=180,'Invalid Orchard AI call limit','ORCHARD_BUDGET_REQUIRED');
   brand=await websiteCollector(account.website,outputDir);
   source=await repositoryCollector(repository.url,outputDir);
   requireValue(source.commit.toLowerCase()===repository.commit.toLowerCase(),'Product repository moved beyond the approved release commit','ORCHARD_REPOSITORY_CHANGED');
   const ai=new AI({key:env.OPENAI_API_KEY,model:env.OPENAI_MODEL,limit:maxAiCalls});
   orchardPlan=await planner(brand,source,outputDir,ai);modelCalls=ai.calls;
  }
  verifyPlan(orchardPlan,new Set([...brand.pages.map(p=>p.id),...source.sources.map(s=>s.id)]));
  await fs.writeFile(path.join(outputDir,'plan.json'),JSON.stringify(orchardPlan,null,2));
  // Unapproved website image rights are not inherited from scraping; use the Harness's typography fallback.
  const publicationBrand={...brand,assets:brand.assets.filter(asset=>asset.rights==='approved')};
  await renderer(orchardPlan,publicationBrand,outputDir);
  const result=await validator(outputDir);
  requireValue(result.passed,'Orchard visual QA did not pass','ORCHARD_QA_FAILED');
  const html=await fs.readFile(path.join(outputDir,'proposal.html'));
  const pdf=await fs.readFile(path.join(outputDir,'proposal.pdf'));
  await fs.writeFile(statusPath,JSON.stringify({status:'qa_passed',input_hash:inputHash,html_hash:hash(html),pdf_hash:hash(pdf),qa:result,commit:source.commit,model_calls:modelCalls}));
  return {files:[{name:'proposal.html',kind:'orchard_proposal',mime:'text/html; charset=utf-8',body:html},{name:'proposal.pdf',kind:'orchard_proposal_pdf',mime:'application/pdf',body:pdf}],qa:result,commit:source.commit,model_calls:modelCalls,reused:false};
 }catch(error){
  await fs.writeFile(statusPath,JSON.stringify({status:'call_unknown',input_hash:inputHash,error:safeError(error)}));
  throw error;
 }
}
