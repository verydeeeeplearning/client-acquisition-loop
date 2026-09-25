import fs from 'node:fs/promises';
export const DEMO_TEMPLATES = Object.freeze({'followup-v1':{kind:'followup'},'booking-v1':{kind:'booking'},'inquiry-triage-v1':{kind:'triage'}});
const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INDUSTRY_PACK'});};
const text=(v,max=300)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[<>]|javascript:|\b(?:https?:|data:)|\S+@\S+/i.test(v);
const keys=(o,allowed)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>allowed.includes(k));
const ids=v=>Array.isArray(v)&&v.length>0&&new Set(v).size===v.length&&v.every(x=>typeof x==='string'&&/^[a-z0-9_-]+$/i.test(x));
export function validateIndustryPack(pack) {
 if(!keys(pack,['id','industry_id','label','feature_ids','scenario_ids','demo_templates','fixture_only','approved_at','evidence_refs'])||!text(pack.id,120)||!text(pack.industry_id,80)||!text(pack.label,80)||!ids(pack.feature_ids)||!ids(pack.scenario_ids)||!ids(pack.demo_templates)||pack.demo_templates.some(t=>!Object.hasOwn(DEMO_TEMPLATES,t)))fail('Invalid industry pack or unknown demo template');
 return true;
}
export function validateDemoScenario(scenario,{industryPack,release,industryId}={}) {
 if(!keys(scenario,['id','pain_area','demo_template','title','pain','feature_ids','steps','demo_data']))fail('Unexpected scenario field; executable templates are forbidden');
 if(scenario.pain_area!==undefined&&!['revenue_repeat','customer_care','operations_economics'].includes(scenario.pain_area))fail('Unknown scenario pain area');
 // Compatibility only for an approved synthetic fitness fixture; live releases require explicit data.
 if(release?.fixture_only===true&&industryId==='fitness'&&!scenario.demo_data&&(!scenario.demo_template||scenario.demo_template==='fitness-pt-followup-v1')&&industryPack?.scenario_ids?.includes(scenario.id))return legacyFitnessData();
 if(!Object.hasOwn(DEMO_TEMPLATES,scenario?.demo_template||''))fail('Unknown demo template');
 if(industryPack){validateIndustryPack(industryPack);if(!industryPack.scenario_ids.includes(scenario.id)||!industryPack.demo_templates.includes(scenario.demo_template)||industryPack.industry_id!==industryId)fail('Incompatible industry scenario or template');}
 const d=scenario.demo_data;
 if(!keys(d,['role_noun','synthetic_records','stages','copy'])||!text(d.role_noun,60)||!Array.isArray(d.synthetic_records)||d.synthetic_records.length<2||d.synthetic_records.length>8)fail('Explicit synthetic demo data required');
 if(!keys(d.stages,['initial','prepared','completed'])||!['initial','prepared','completed'].every(k=>text(d.stages[k],100))||new Set(Object.values(d.stages)).size!==3)fail('Invalid demo stages');
 if(!keys(d.copy,['select','prepare','complete','reset'])||!['select','prepare','complete','reset'].every(k=>text(d.copy[k],80)))fail('Invalid demo copy');
 if(d.synthetic_records.some(r=>!keys(r,['id','label','detail','draft'])||!['id','label','detail','draft'].every(k=>text(r[k],k==='draft'?300:120)))||new Set(d.synthetic_records.map(r=>r.id)).size!==d.synthetic_records.length)fail('Invalid synthetic records');
 return structuredClone(d);
}
function legacyFitnessData(){return {role_noun:'회원',synthetic_records:['A','B','C'].map((v,i)=>({id:v,label:`가상 회원 ${v}`,detail:['체험 완료 후 다음 일정 확인','상담을 앞두고 희망 시간 확인','재방문 관심 여부 확인'][i],draft:`가상 회원 ${v}님, 다음 상담 또는 방문 일정을 확인해주세요. (가상 안내 초안)`})),stages:{initial:'대기',prepared:'초안 준비 완료',completed:'가상 처리 완료 · 실제 발송 없음'},copy:{select:'가상 회원 선택',prepare:'후속 초안 준비',complete:'가상 처리 완료',reset:'체험 초기화'}};}
export const COMMON_DEMO_SCENARIO={id:'common-workflow',demo_template:'inquiry-triage-v1',title:'공통 업무 처리 체험',feature_ids:[],demo_data:{role_noun:'업무',synthetic_records:['A','B','C'].map(v=>({id:v,label:`가상 업무 ${v}`,detail:'가상 요청의 처리 조건을 확인합니다.',draft:`가상 업무 ${v}의 다음 행동을 확인하는 안내 초안입니다.`})),stages:{initial:'대기',prepared:'초안 준비 완료',completed:'가상 처리 완료 · 실제 발송 없음'},copy:{select:'가상 업무 선택',prepare:'처리 초안 준비',complete:'가상 처리 완료',reset:'체험 초기화'}}};
export async function loadIndustryPacks(paths) {
 if(!Array.isArray(paths))fail('Industry pack paths must be an array');const result={};
 for(const filename of paths){const pack=JSON.parse((await fs.readFile(filename,'utf8')).replace(/^\uFEFF/,''));validateIndustryPack(pack);if(result[pack.industry_id])fail('Duplicate industry pack');result[pack.industry_id]=pack;}return result;
}
