import { validateDemoScenario, COMMON_DEMO_SCENARIO } from '../industries/index.mjs';
import { cardsForIndustry, MESSAGE_AREAS } from '../industries/messaging.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';

const require = createRequire(import.meta.url);
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const e = escapeHtml;
const hash = value => createHash('sha256').update(value).digest('hex');
const statusNames = {released:'제공 가능',configurable:'설정 필요',custom_build:'별도 구축',unavailable:'제공 제외'};
const fail = message => { const error = new Error(message); error.code = 'INVALID_PACK'; throw error; };
export function validateMaterialPatch(patch,scenarioIds) {
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!['accent','copy_variant','scenario_order'].includes(k)))fail('Unsupported material patch');
  if('accent' in patch && !/^#[0-9a-f]{6}$/i.test(patch.accent))fail('Material accent requires a six-digit hex color');
  if('copy_variant' in patch){const copy=patch.copy_variant;if(!copy||typeof copy!=='object'||Array.isArray(copy)||Object.keys(copy).length!==2||!['summary_label','cta_label'].every(k=>typeof copy[k]==='string'&&copy[k].trim()&&copy[k].length<=80&&!/[<>]|javascript:|https?:|\bdata:|성과\s*보장|무조건|\d\s*%|api[_-]?key/i.test(copy[k])))fail('Invalid material copy variant');}
  if('scenario_order' in patch){const order=patch.scenario_order;if(!Array.isArray(order)||order.length!==scenarioIds.length||new Set(order).size!==order.length||order.some(id=>!scenarioIds.includes(id)))fail('Material scenario order must be a permutation of approved scenario IDs');}
  return true;
}
function validateMaterial(material,scenarioIds) {
  const design=Object.fromEntries(['accent','copy_variant','scenario_order'].filter(k=>k in material).map(k=>[k,material[k]]));
  if(Object.keys(design).length)validateMaterialPatch(design,scenarioIds);
  if(material.variants!==undefined){if(!Array.isArray(material.variants)||new Set(material.variants.map(v=>v?.id)).size!==material.variants.length)fail('Invalid material variants');for(const variant of material.variants){const field={approved_copy_variant:'copy_variant',layout_token:'accent',scenario_order:'scenario_order'}[variant?.change_type];if(!variant?.id||!field||Object.keys(variant.patch||{}).length!==1||!Object.hasOwn(variant.patch,field))fail('Invalid material variant change type');validateMaterialPatch(variant.patch,scenarioIds);}}
}
function materialCss(material) {
  if(!material.accent)return '';
  const color=material.accent;
  return `a,.eyebrow,.big-quote{color:${color}}button,.button{background:${color};border-color:${color}}button.secondary,.button.secondary{color:${color};border-color:${color}}.topbar{background:${color}}.step{border-top-color:${color}}.fact{border-left-color:${color}}`;
}
function publicUrl(value) { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; } }
export function validatePack({account,release,scenario,plan,packId,token,baseUrl,proposalFormat='legacy-v1'}) {
  if(!['legacy-v1','category-v1'].includes(proposalFormat))fail('Unknown proposal format');
  if (!account?.id || !account.name || account.name.length > 80) fail('Company identity is missing or invalid');
  if (!release?.id || !release.material?.id || !release.approved_at) fail('Approved product and material release required');
  if (!Array.isArray(release.features) || !Array.isArray(release.scenarios)) fail('Release features/scenarios required');
  validateMaterial(release.material,release.scenarios.map(s=>s.id));
  const canonical = release.scenarios.find(item => item.id === scenario?.id);
  if (!canonical || JSON.stringify(canonical) !== JSON.stringify(scenario)) fail('Scenario does not match the approved release');
  const industry = release.industry_packs?.[account.industry_id];
  if (!industry || !industry.scenario_ids?.includes(scenario.id)) fail('Scenario is not approved for this industry');
  try { validateDemoScenario(scenario,{industryPack:industry,release,industryId:account.industry_id}); } catch(error) { fail(error.message); }
  if (!scenario.feature_ids?.length || scenario.feature_ids.length > 6) fail('Scenario must contain 1–6 features');
  for (const id of scenario.feature_ids) {
    const feature = release.features.find(item => item.id === id);
    if (!feature || !industry.feature_ids?.includes(id) || !['released','configurable','custom_build'].includes(feature.status)) fail(`Unapproved feature: ${id}`);
    if (!feature.title || !feature.description || feature.description.length > 350) fail(`Invalid feature description: ${id}`);
  }
  if(proposalFormat==='category-v1') {
    const cards=cardsForIndustry(account.industry_id);
    if(!Array.isArray(cards)||cards.length!==3||new Set(cards.map(card=>card.area)).size!==3||!MESSAGE_AREAS.includes(scenario.pain_area)||!cards.some(card=>card.area===scenario.pain_area))fail('Category proposal requires three industry pain areas and a matching active scenario');
    if(!scenario.feature_ids.some(id=>['released','configurable'].includes(release.features.find(feature=>feature.id===id)?.status)))fail('Category proposal needs a released or configurable feature for its active scenario');
  }
  const allowed = ['headline','context','call_to_action','scenario_id','fact_ids'];
  if (!plan || Object.keys(plan).some(key => !allowed.includes(key))) fail('Unexpected plan field');
  if (plan.scenario_id !== scenario.id) fail('Plan scenario mismatch');
  for (const [key,max] of [['headline',80],['context',320],['call_to_action',80]]) {
    if (typeof plan[key] !== 'string' || !plan[key].trim() || plan[key].length > max) fail(`Invalid plan ${key}`);
  }
  if (!Array.isArray(plan.fact_ids) || !plan.fact_ids.length || plan.fact_ids.length > 4 || new Set(plan.fact_ids).size !== plan.fact_ids.length) fail('Plan requires 1–4 distinct fact IDs');
  for (const id of plan.fact_ids) {
    const fact = account.facts?.find(item => item.id === id);
    if (!fact || !fact.text || fact.text.length > 300 || !fact.as_of_date || !publicUrl(fact.source_url)) fail(`Unverifiable public fact: ${id}`);
  }
  if (/<|>|javascript:|https?:|성과\s*보장|무조건|\d\s*%|\d[\d,.]*\s*(만원|억원|원\/|배 증가)|api[_-]?key|sk-[A-Za-z0-9]/i.test([plan.headline,plan.context,plan.call_to_action].join(' '))) fail('Unsafe plan or unapproved quantified claim');
  if (!packId || !/^[a-zA-Z0-9_-]{8,200}$/.test(token || '')) fail('Opaque safe pack token required');
  if (!publicUrl(baseUrl)) fail('HTTP(S) baseUrl required');
  return true;
}

let cachedFonts;
async function fonts() {
  if (!cachedFonts) cachedFonts = (async () => {
    const root = path.dirname(require.resolve('@fontsource/noto-sans-kr/package.json'));
    let css = await fs.readFile(path.join(root,'400.css'),'utf8');
    const matches = [...css.matchAll(/url\(([^)]+)\)/g)];
    for (const match of matches) {
      const rel = match[1].replace(/['"]/g,'');
      const content = await fs.readFile(path.resolve(root,rel));
      css = css.replace(match[0],`url(data:font/woff2;base64,${content.toString('base64')})`);
    }
    return {css,license:await fs.readFile(path.join(root,'LICENSE'),'utf8')};
  })();
  return cachedFonts;
}
export const baseCss = `*{box-sizing:border-box}html{color-scheme:light;scroll-behavior:smooth}body{margin:0;background:#eceee8;color:#192b26;font-family:'Noto Sans KR',sans-serif;font-size:15px;line-height:1.65}a{color:#175b48;text-underline-offset:4px;overflow-wrap:anywhere}button,.button{font:inherit;cursor:pointer;border:1px solid #175b48;border-radius:6px;padding:11px 18px;background:#175b48;color:white;text-decoration:none;display:inline-block}button:disabled{opacity:.45;cursor:not-allowed}button.secondary,.button.secondary{background:transparent;color:#175b48}button:focus-visible,a:focus-visible,select:focus-visible{outline:3px solid #dc9b45;outline-offset:4px}h1,h2,h3,p{margin:0 0 18px}h1{font-size:42px;line-height:1.3;letter-spacing:-1.6px}h2{font-size:32px;line-height:1.4;letter-spacing:-1px}h3{font-size:19px;line-height:1.5}small,.muted{color:#65756f}.eyebrow{font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#3b6a59}.topbar{padding:18px max(24px,calc((100vw - 1120px)/2));display:flex;align-items:center;justify-content:space-between;gap:18px;background:#183e32;color:white}.topbar a{color:white;font-size:14px}.topbar nav{display:flex;gap:20px;flex-wrap:wrap}.brand{font-size:17px;letter-spacing:2px}.shell{max-width:1120px;margin:auto;padding:48px 24px}.intro{max-width:750px;margin-bottom:32px}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.card{background:white;border:1px solid #dce2d8;border-radius:10px;padding:24px;min-width:0}.tag{display:inline-block;font-size:12px;padding:4px 10px;background:#e5eee7;color:#285e43;border-radius:20px}.notice{padding:14px 18px;border-left:3px solid #bc843b;background:#f6efdf;margin:20px 0;font-size:14px}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}table{width:100%;border-collapse:collapse;text-align:left}th,td{border-bottom:1px solid #dde3dd;padding:13px 10px;vertical-align:top;overflow-wrap:anywhere}th{color:#5b7065;font-size:12px}input,select,textarea{font:inherit;max-width:100%;padding:10px;border:1px solid #b7c7bd;border-radius:5px}label{display:block;margin:12px 0}footer.site-foot{padding:24px;text-align:center;color:#6b7c72;font-size:12px}.scroll{overflow-x:auto}section{scroll-margin-top:18px}@media(max-width:700px){h1{font-size:30px}h2{font-size:26px}.topbar{align-items:flex-start;flex-direction:column;padding:18px 22px}.topbar nav{gap:14px}.cards{grid-template-columns:1fr}.shell{padding:30px 20px}.card{padding:20px}}`;
const deckCss = `.deck{max-width:1120px;margin:30px auto}.sheet{position:relative;background:#fffef9;margin:0 0 26px;min-height:700px;padding:54px 58px 72px;border:1px solid #d9e0d7;overflow-wrap:anywhere}.sheet header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #d6ded5;margin-bottom:34px;padding-bottom:16px}.sheet h1,.sheet h2{max-width:860px}.sheet .lead{font-size:20px;max-width:800px}.sheet .sheet-foot{position:absolute;bottom:22px;left:58px;right:58px;display:flex;justify-content:space-between;color:#64786b;font-size:11px}.fact{border-left:2px solid #9cb99f;padding-left:18px;margin:20px 0}.fact p{margin-bottom:4px}.flow{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:24px 0}.step{border-top:3px solid #6c997b;padding:18px;background:#edf3eb}.number{display:block;font-size:30px;color:#8da88b;line-height:1.2;margin-bottom:12px}.deck-nav{position:sticky;top:0;z-index:5;background:#fffef9eb;padding:12px 20px;display:flex;gap:20px;justify-content:center;flex-wrap:wrap;border-bottom:1px solid #dde3dd}.feature{padding:12px 0;border-bottom:1px solid #dce3da}.feature p{margin:5px 0;font-size:14px}.source{font-size:11px;word-break:break-all}.big-quote{font-size:27px;line-height:1.6;max-width:830px;margin:35px 0;color:#28543d}@media(max-width:700px){.deck{margin:16px}.sheet{padding:28px 22px 70px;min-height:0}.sheet header{font-size:11px;gap:12px}.sheet .sheet-foot{left:22px;right:22px;font-size:10px}.sheet .lead{font-size:17px}.flow{grid-template-columns:1fr}.big-quote{font-size:22px}}@page{size:A4 landscape;margin:0}@media print{html,body{margin:0;background:white}.topbar,.deck-nav,.site-foot{display:none!important}.deck{margin:0;max-width:none}.sheet{width:297mm;height:210mm;min-height:0;margin:0;border:none;padding:14mm 17mm 20mm;break-after:page;break-inside:avoid;overflow:hidden}.sheet:last-child{break-after:auto}.sheet header{margin-bottom:8mm}.sheet h1{font-size:34px}.sheet h2{font-size:28px}.sheet .lead{font-size:17px}.sheet .sheet-foot{left:17mm;right:17mm;bottom:7mm}.card{padding:16px}.notice{margin:14px 0}.fact{margin:14px 0}a{color:#175b48}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
export function htmlDocument(title,body,css='',script='') { return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${e(title)}</title><style>${baseCss}${css}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`; }
function header(links) {return `<header class="topbar"><span class="brand">CLIENT LOOP <small style="color:#bdd5c5">/ WORKFLOW STUDIO</small></span><nav aria-label="자료 메뉴">${links.map(([label,url])=>`<a href="${e(url)}">${e(label)}</a>`).join('')}</nav></header>`;}
const section = (n,total,title,body,release,company='PRODUCT GUIDE') => `<section class="sheet" id="page-${n}" data-page="${n}"><header><span class="eyebrow">${e(company)}</span><span class="tag">${e(release.material.id)}</span></header><h2>${e(title)}</h2>${body}<div class="sheet-foot"><span>CLIENT LOOP · ${e(release.title)}${release.fixture_only ? ' · 가상 제품 예시' : ''}</span><span>${String(n).padStart(2,'0')} / ${total}</span></div></section>`;
const featureCards = features => features.map(f=>`<article class="feature" data-feature-id="${e(f.id)}"><h3>${e(f.title)} <span class="tag">${e(statusNames[f.status])}</span></h3><p>${e(f.description)}</p></article>`).join('');
function catalogue(release,fontCss,baseUrl) {
  const commonRoot = `${baseUrl}/materials/${encodeURIComponent(release.material.id)}`;
  const scenarios=release.material.scenario_order?release.material.scenario_order.map(id=>release.scenarios.find(s=>s.id===id)):release.scenarios;
  const features = release.features.filter(f=>f.status !== 'unavailable');
  const titles = ['고객 요청을 다음 행동으로','누구의 어떤 업무를 연결하나요','업무의 시작부터 확인까지','업무에 사용하는 기능','운영자가 확인하는 기능','역할에 맞는 사용 범위','입력 데이터와 연동 조건','제공 상태와 구축 범위','작게 검증하고 넓혀가는 도입','체험에서 확인할 세 가지'];
  const contents = [
    `<p class="lead">${e(release.title)}</p><div class="big-quote">확정된 제품 범위와 업무 시나리오를 한 권에 담았습니다.</div><p>공통 카탈로그 · 제품 ${e(release.id)} · 자료 ${e(release.material.id)}</p><div class="notice">${release.fixture_only ? '이 자료는 개발 검증용 가상 제품 릴리스입니다. 실제 고객 도입이나 상용 제공을 뜻하지 않습니다.' : '표시된 제공 상태를 기준으로 도입 범위를 협의합니다.'}</div>`,
    `<p class="lead">아래 시나리오는 승인된 제품 릴리스에서 선택합니다.</p>${scenarios.map(s=>`<article class="feature"><h3>${e(s.title)}</h3><p>검토할 업무 가설: ${e(s.pain)}</p></article>`).join('')}`,
    `<div class="flow">${['대상과 조건 확인','담당자의 다음 행동','처리 결과와 후속 확인'].map((s,i)=>`<div class="step"><span class="number">0${i+1}</span><h3>${s}</h3></div>`).join('')}</div><p>실제 처리 규칙은 선택한 시나리오와 설정 범위에 따라 정합니다.</p>`,
    featureCards(features.slice(0,Math.max(1,Math.ceil(features.length/2)))) || '<p>승인된 기능 없음</p>',
    featureCards(features.slice(Math.max(1,Math.ceil(features.length/2)))) || '<p>추가 기능은 현재 릴리스에 포함되어 있지 않습니다.</p>',
    `<div class="cards"><div class="card"><h3>운영 책임자</h3><p>운영 기준과 확인할 결과를 정합니다.</p></div><div class="card"><h3>담당자</h3><p>선택한 시나리오의 업무를 체험합니다.</p></div><div class="card"><h3>도입 담당자</h3><p>권한·대상·운영 책임을 도입 전에 확인합니다.</p></div></div><div class="notice">역할별 권한의 실제 제공 범위는 확정 기능 및 구축 협의로 확인합니다.</div>`,
    `<h3>체험에서는 가상 데이터만 사용합니다</h3><p>고객의 실제 개인정보를 입력하지 마세요. 실제 시스템 연동, 데이터 이관, 자동 메시지 전송은 이 체험에 포함되지 않습니다.</p><div class="flow"><div class="step">입력 항목 확인</div><div class="step">연동 가능 범위 확인</div><div class="step">운영 환경 검증</div></div>`,
    `<table><thead><tr><th>기능</th><th>현재 상태</th></tr></thead><tbody>${features.map(f=>`<tr><td>${e(f.title)}</td><td>${e(statusNames[f.status])}</td></tr>`).join('')}</tbody></table><div class="notice">설정 필요 항목은 설정 후, 별도 구축 항목은 별도 협의·검증 후 사용할 수 있습니다. 가격·성과 수치는 약속하지 않습니다.</div>`,
    `<div class="flow">${['시나리오 합의','가상 데이터 체험','범위·조건 확인'].map((s,i)=>`<div class="step"><span class="number">0${i+1}</span><h3>${s}</h3></div>`).join('')}</div><p>체험 결과를 바탕으로 운영 환경과 실제 제공 범위를 확인한 뒤 도입 여부를 결정합니다.</p>`,
    `<h3>① 다음 행동이 분명한가요?</h3><p>담당자가 무엇을 처리해야 하는지 확인합니다.</p><h3>② 결과를 확인할 수 있나요?</h3><p>체험에서 처리 전후의 상태를 비교합니다.</p><h3>③ 실제 도입에 필요한 조건은 무엇인가요?</h3><p>자료를 받은 고객 페이지에서 맞춤 요약과 해당 시나리오 데모로 이동하세요.</p><div class="actions"><a class="button" href="${e(commonRoot)}/demo">공통 업무 데모 체험</a><a class="button secondary" href="#page-1">카탈로그 처음으로</a></div>`
  ];
  return htmlDocument(`${release.title} · 공통 카탈로그`,header([['목차','#page-1'],['제공 범위','#page-8']])+`<nav class="deck-nav" aria-label="카탈로그 페이지">${titles.map((_,i)=>`<a href="#page-${i+1}">${i+1}</a>`).join('')}</nav><main class="deck">${titles.map((title,i)=>section(i+1,10,title,contents[i],release)).join('')}</main>`,fontCss+deckCss+materialCss(release.material));
}
function summary({account,release,scenario,plan},root,fontCss) {
  const facts = plan.fact_ids.map(id=>account.facts.find(f=>f.id===id));
  const features = scenario.feature_ids.map(id=>release.features.find(f=>f.id===id));
  return htmlDocument(`${account.name} · 맞춤 제안`,header([['자료 홈',root],['카탈로그',`${root}/catalogue`],['체험 데모',`${root}/demo`]])+`<nav class="deck-nav" aria-label="제안서 페이지"><a href="#page-1">01 회사의 맥락</a><a href="#page-2">02 업무 적용</a><a href="#page-3">03 직접 체험</a></nav><main class="deck">`+
    section(1,3,plan.headline,`<p class="lead">${e(release.material.copy_variant?.summary_label || `${account.name}을 위한 업무 제안`)}</p>${facts.map(f=>`<article class="fact" data-fact-id="${e(f.id)}"><p>${e(f.text)}</p><div class="source">기준일 ${e(f.as_of_date)} · <a href="${e(f.source_url)}" rel="noreferrer">공개 출처</a></div></article>`).join('')}<div class="notice"><strong>검토 가설 · 고객 내부 상황의 확인 사실이 아닙니다</strong><br>${e(plan.context)}</div>`,release,account.name)+
    section(2,3,scenario.title,`<p class="lead">검토할 문제 가설: ${e(scenario.pain)}</p>${featureCards(features)}<p class="muted">승인된 기능 설명만 사용했습니다. 별도 구축 항목은 실제 구현 전 협의가 필요합니다.</p>`,release,account.name)+
    section(3,3,'가상 데이터로 다음 행동을 확인하세요',`<div class="flow">${['대상 선택','처리 결과 확인','초기화 후 다시 체험'].map((t,i)=>`<div class="step"><span class="number">0${i+1}</span><h3>${t}</h3></div>`).join('')}</div><p class="lead">${e(plan.call_to_action)}</p><div class="actions"><a class="button" href="${e(root)}/demo">${e(release.material.copy_variant?.cta_label || `${scenario.title} 체험`)}</a><a class="button secondary" href="${e(root)}/catalogue">공통 카탈로그</a></div><div class="notice">개발 검증용 합성 데이터 체험입니다. 실제 고객 구축·메시지 발송·외부 시스템 연결은 수행하지 않습니다.</div>`,release,account.name)+`</main>`,fontCss+deckCss+materialCss(release.material));
}
const areaLabels={revenue_repeat:'매출·재방문',customer_care:'고객관리',operations_economics:'운영·수익성'};
function categoryCss(material) {
  const accent=material.accent || '#59636c';
  return `body:has(.category-deck),body:has(.category-demo){background:#f1f2f2;color:#20272b}body:has(.category-deck) .topbar,body:has(.category-demo) .topbar{background:#303b42}.category-deck .sheet{background:#fff;border-color:#d8dbdd}.category-deck .sheet header{border-color:#d8dbdd}.category-deck .sheet-foot{color:#626a70}.category-deck .fact{border-left-color:${accent}}.category-deck .eyebrow,.category-demo .eyebrow{color:#333b41}.category-deck .tag,.category-demo .tag{background:#eff1f1;color:#333b41}.category-deck .step{background:#f3f5f5;border-top-color:${accent}}.category-deck .notice,.category-demo .notice{background:#f5f5f2;border-left-color:${accent}}.category-deck .big-quote{color:#20272b}.category-area{padding:0}.category-area .question{font-size:25px;line-height:1.45;font-weight:700;max-width:850px}.category-area .area-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:24px}.category-area .area-box{border:1px solid #d8dbdd;padding:18px;background:#fafafa}.category-area .area-box h3{font-size:15px;margin-bottom:7px}.category-area .area-box p{margin-bottom:0}.category-area .area-status{padding:14px 18px;border-left:3px solid ${accent};background:#f5f5f2;margin-top:23px}.category-deck a,.category-demo a{color:#263940}.category-deck a.button,.category-demo a.button,.category-demo button{color:white;background:#303b42;border-color:#303b42}.category-deck a.button.secondary,.category-demo button.secondary{color:#303b42;background:transparent}.category-demo .card{border-color:#d8dbdd}@media(max-width:700px){.category-area .area-grid{grid-template-columns:1fr}.category-area .question{font-size:21px}}`;
}
function categorySummary({account,release,scenario,plan},root,fontCss) {
  const cards=cardsForIndustry(account.industry_id);
  const active=scenario.pain_area;
  const facts=plan.fact_ids.map(id=>account.facts.find(f=>f.id===id));
  const activeFeatures=scenario.feature_ids.map(id=>release.features.find(f=>f.id===id)).filter(f=>['released','configurable'].includes(f.status));
  const links=[['자료 홈',root],['카탈로그',`${root}/catalogue`],['체험 데모',`${root}/demo`]];
  const nav=['사업 맥락','세 가지 질문',...cards.map(card=>areaLabels[card.area]),'적용 범위'];
  const body1=`<p class="lead">${e(account.name)}의 공개 정보에서 확인한 사업 맥락입니다.</p>${facts.map(f=>`<article class="fact" data-fact-id="${e(f.id)}"><p>${e(f.text)}</p><div class="source">기준일 ${e(f.as_of_date)} · <a href="${e(f.source_url)}" rel="noreferrer">공개 출처</a></div></article>`).join('')}<div class="notice"><strong>확인할 맥락 가설</strong><br>${e(plan.context)}<br>아래 세 가지는 업종별 검토 질문이며, 이 회사의 내부 문제나 성과로 확인된 사실은 아닙니다.</div>`;
  const body2=`<p class="lead">기존 고객의 다음 이용, 고객 응대, 운영상 결정을 각각 살펴봅니다.</p><div class="flow">${cards.map((card,i)=>`<article class="step"><span class="number">0${i+1}</span><p class="eyebrow">${e(areaLabels[card.area])} · ${card.area===active?'적용 검증':'확인 질문'}</p><h3>${e(card.title)}</h3><p>${e(card.question)}</p></article>`).join('')}</div><p class="muted">이 자료의 제품 체험은 한 영역에 한정됩니다. 나머지는 고객 상황과 제품 지원 여부를 확인할 질문입니다.</p>`;
  const areaBodies=cards.map(card=>{
    const supported=card.area===active;
    const applicability=supported?`<div class="area-status"><strong>이번 자료에서 검증할 제품 적용 후보</strong><p>${e(scenario.title)} · ${e(scenario.pain)}</p><p>${activeFeatures.slice(0,2).map(f=>`${e(f.title)} (${e(statusNames[f.status])})`).join(' · ')}</p><p>${e(activeFeatures[0].description)}</p><p class="muted">승인된 기능 범위 안에서만 가상 데모를 제공합니다. 실제 고객 데이터·외부 발송·거래 결과는 포함되지 않습니다.</p></div>`:`<div class="area-status"><strong>확인 질문 · 이 자료의 제품 적용·데모 범위 밖</strong><p>고객 상황과 제품 지원 여부를 확인해야 합니다. 이 자료에서는 해당 영역의 제공 여부를 판단하거나 데모하지 않습니다.</p></div>`;
    return `<div class="category-area" data-pain-area="${e(card.area)}" data-support="${supported?'active':'validation-only'}"><p class="eyebrow">${e(areaLabels[card.area])} · ${supported?'적용 검증':'가설 확인'}</p><p class="question">${e(card.question)}</p><p>검토 가설: ${e(card.hypothesis)}</p><div class="area-grid"><div class="area-box"><h3>고객에게 확인할 것</h3><p>${e(card.validation_question)}</p></div><div class="area-box"><h3>가설을 다시 봐야 할 신호</h3><p>${e(card.disconfirming_signal)}</p></div></div>${applicability}</div>`;
  });
  const body6=`<p class="lead">첫 검증은 ${e(scenario.title)} 한 장면으로 제한합니다.</p><div class="flow"><div class="step"><span class="number">01</span><h3>고객 상황 확인</h3><p>${e(cards.find(card=>card.area===active).validation_question)}</p></div><div class="step"><span class="number">02</span><h3>가상 업무 체험</h3><p>대상을 선택하고 초안을 준비한 뒤 처리 상태를 확인합니다.</p></div><div class="step"><span class="number">03</span><h3>도입 조건 판단</h3><p>필요한 데이터, 담당자, 실제 제공 범위를 확인합니다.</p></div></div><p><strong>이번 적용 후보:</strong> ${activeFeatures.map(f=>`${e(f.title)} (${e(statusNames[f.status])})`).join(' · ')}</p><p class="muted">나머지 두 영역은 질문과 검증 과제이며, 재구매·매출 증가 등 결과를 주장하지 않습니다.</p><p><strong>다음 행동:</strong> ${e(plan.call_to_action)}</p><div class="actions"><a class="button" href="${e(root)}/demo">${e(release.material.copy_variant?.cta_label||'가상 업무 체험')}</a><a class="button secondary" href="${e(root)}/catalogue">제품 제공 범위 확인</a></div>`;
  const pages=[section(1,6,plan.headline,body1,release,account.name),section(2,6,'업종별로 확인할 세 가지',body2,release,account.name),...cards.map((card,i)=>section(i+3,6,card.title,areaBodies[i],release,account.name)),section(6,6,'한 건으로 확인하는 적용 범위',body6,release,account.name)];
  return htmlDocument(`${account.name} · 업종별 제안`,header(links)+`<nav class="deck-nav" aria-label="제안서 페이지">${nav.map((label,i)=>`<a href="#page-${i+1}">${String(i+1).padStart(2,'0')} ${e(label)}</a>`).join('')}</nav><main class="deck category-deck">${pages.join('')}</main>`,fontCss+deckCss+categoryCss(release.material));
}
function demo({account,release,scenario},root,fontCss,common=false,proposalFormat='legacy-v1') {
  const data=validateDemoScenario(scenario,common?{}:{industryPack:release.industry_packs[account.industry_id],release,industryId:account.industry_id});
  const demoFeatures=scenario.feature_ids.map(id=>release.features.find(f=>f.id===id)).filter(f=>common||proposalFormat!=='category-v1'||['released','configurable'].includes(f.status));
  const body = header(common ? [['자료 홈',`${root}/catalogue`],['카탈로그',`${root}/catalogue`]] : [['자료 홈',root],['맞춤 요약',`${root}/summary`],['카탈로그',`${root}/catalogue`]])+`<main class="shell" data-scenario-id="${e(scenario.id)}" data-demo-template="${e(scenario.demo_template || 'followup-v1')}"><div class="intro"><p class="eyebrow">SYNTHETIC WORKFLOW DEMO</p><h1>${e(scenario.title)}</h1><p>${e(account.name)} · ${e(release.title)}</p><div class="notice"><strong>가상 데이터 · 고객 구축 사례 아님</strong><br>${e(scenario.title)}의 업무 흐름을 체험합니다. 외부 전송 없이 현재 브라우저 안에서만 동작합니다.</div></div><div class="cards"><article class="card"><p class="eyebrow">01 · SELECT</p><h3>${e(data.role_noun)} 대상</h3><label for="member">${e(data.copy.select)}</label><select id="member">${data.synthetic_records.map((r,i)=>`<option value="${i}">${e(r.label)}</option>`).join('')}</select><p id="member-detail" class="muted"></p></article><article class="card"><p class="eyebrow">02 · PREPARE</p><h3>안내 초안</h3><p id="draft">대상을 선택하고 초안을 준비하세요.</p><button id="prepare">${e(data.copy.prepare)}</button></article><article class="card"><p class="eyebrow">03 · COMPLETE</p><h3>처리 상태</h3><p id="status" role="status" aria-live="polite">${e(data.stages.initial)}</p><button id="complete" disabled>${e(data.copy.complete)}</button><p class="muted" style="margin-top:15px">이 동작은 실제 메시지를 보내지 않습니다.</p></article></div><section class="card" style="margin-top:24px"><h2>체험 활동 기록</h2><ol id="activity"><li>가상 데이터 준비 완료</li></ol><button id="reset" class="secondary">${e(data.copy.reset)}</button></section><section style="margin-top:30px"><h2>이 시나리오의 제품 범위</h2>${featureCards(demoFeatures)}</section></main>`;
  const telemetry = common ? 'function track(){}' : `function track(event){if(!['http:','https:'].includes(location.protocol)||new URLSearchParams(location.search).get('qa')==='1')return;try{fetch(${JSON.stringify(new URL(root).pathname+'/events')},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event,event_id:crypto.randomUUID()}),keepalive:true}).catch(()=>{});}catch{}}`;
  const script = `${telemetry}const data=${JSON.stringify(data).replace(/</g,'\\u003c')};const $=id=>document.getElementById(id);let prepared=false;const selected=()=>data.synthetic_records[Number($('member').value)];function select(){prepared=false;$('member-detail').textContent=selected().detail;$('draft').textContent='대상을 선택하고 초안을 준비하세요.';$('status').textContent=data.stages.initial;$('complete').disabled=true;$('prepare').disabled=false}function log(text){const li=document.createElement('li');li.textContent=text;$('activity').append(li)}$('member').addEventListener('change',select);$('prepare').addEventListener('click',()=>{prepared=true;$('draft').textContent=selected().draft;$('status').textContent=data.stages.prepared;$('complete').disabled=false;log(selected().label+' '+data.copy.prepare)});$('complete').addEventListener('click',()=>{if(!prepared)return;prepared=false;$('status').textContent=data.stages.completed;$('complete').disabled=true;$('prepare').disabled=true;log(selected().label+' '+data.copy.complete);track('demo_completed')});$('reset').addEventListener('click',()=>{$('member').value='0';$('activity').replaceChildren();log('가상 데이터 준비 완료');select();track('demo_reset')});select();track('demo_started');`;

  const categoryContext=!common&&proposalFormat==='category-v1'?`<section class="card" style="margin-bottom:24px" aria-label="업종별 세 영역"><p class="eyebrow">이번 체험의 범위</p><p><strong>${e(areaLabels[scenario.pain_area])}: ${e(scenario.title)}</strong> 한 시나리오만 승인된 범위의 가상 데이터로 체험합니다.</p><div class="cards">${cardsForIndustry(account.industry_id).map(card=>`<div data-pain-area="${e(card.area)}" data-support="${card.area===scenario.pain_area?'active':'validation-only'}"><strong>${e(areaLabels[card.area])}</strong><p>${e(card.area===scenario.pain_area?'가상 데모로 적용 흐름 검증':'고객 확인 질문 · 이 데모의 범위 밖 · 제품 지원 여부 확인 필요')}</p></div>`).join('')}</div></section>`:'';
  const demoBody=categoryContext?body.replace('<main class="shell"','<main class="shell category-demo"').replace('<div class="cards">',categoryContext+'<div class="cards">'):body;
  return htmlDocument(`${account.name} · 가상 업무 체험`,demoBody,fontCss+(categoryContext?categoryCss(release.material):materialCss(release.material)),script);
}
async function browser(executablePath) { const { chromium } = await import('playwright'); return chromium.launch({headless:true,...(executablePath || process.env.CAL_BROWSER_EXECUTABLE ? {executablePath:executablePath || process.env.CAL_BROWSER_EXECUTABLE} : {})}); }
const canonical = value => Array.isArray(value) ? '['+value.map(canonical).join(',')+']' : value && typeof value==='object' ? '{'+Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}' : JSON.stringify(value);
function catalogueFingerprint(release,fontCss,renderPdf,baseUrl) {
  const renderer=[catalogue,section,featureCards,htmlDocument,escapeHtml,materialCss].map(fn=>fn.toString()).join('\n')+baseCss+deckCss+JSON.stringify(statusNames);
  return hash(canonical({release,baseUrl,renderer:hash(renderer),font:hash(fontCss),renderPdf,pdf:{format:'A4 landscape',printBackground:true,preferCSSPageSize:true}}));
}
async function readCatalogueCache(directory,fingerprint,renderPdf) {
  let metadata;
  try {metadata=JSON.parse(await fs.readFile(path.join(directory,'cache.json'),'utf8'));}catch(error) {if(error.code==='ENOENT')return null;throw error;}
  const expected=renderPdf?['catalogue.html','catalogue.pdf']:['catalogue.html'];
  if(metadata.fingerprint!==fingerprint||canonical(Object.keys(metadata.files || {}).sort())!==canonical(expected))throw new Error('Catalogue cache fingerprint or allowlist mismatch');
  const result={reused:true};
  for(const name of expected) {
    const bytes=await fs.readFile(path.join(directory,name));
    if(hash(bytes)!==metadata.files[name])throw new Error(`Catalogue cache digest mismatch: ${name}`);
    result[name==='catalogue.html'?'html':'pdf']=name==='catalogue.html'?bytes.toString('utf8'):bytes;
  }
  return result;
}
async function finalizeCatalogueCache(cacheRoot,directory,fingerprint,renderPdf,result) {
  await fs.mkdir(cacheRoot,{recursive:true});
  const staging=await fs.mkdtemp(path.join(path.resolve(cacheRoot),'.staging-'));
  try {
    const files={'catalogue.html':hash(result.html)};
    await fs.writeFile(path.join(staging,'catalogue.html'),result.html);
    if(renderPdf){files['catalogue.pdf']=hash(result.pdf);await fs.writeFile(path.join(staging,'catalogue.pdf'),result.pdf);}
    await fs.writeFile(path.join(staging,'cache.json'),JSON.stringify({fingerprint,files}));
    try {await fs.rename(staging,directory);return {...result,reused:false};}
    catch(error) {
      // Another writer can atomically finalize first. Its exact bytes win, including PDF metadata.
      if(!['EEXIST','ENOTEMPTY','EPERM'].includes(error.code))throw error;
      const winner=await readCatalogueCache(directory,fingerprint,renderPdf);
      if(!winner)throw new Error('Incomplete catalogue cache entry; refusing mutation');
      return winner;
    }
  } finally {await fs.rm(staging,{recursive:true,force:true});}
}
export async function createPack(input) {
  validatePack(input);
  const {account,release,scenario,packId,token,outputDir,renderPdf=false,catalogueCacheDir,proposalFormat='legacy-v1'}=input;
  const root = `${input.baseUrl.replace(/\/$/,'')}/p/${encodeURIComponent(token)}`;
  const font = await fonts();
  const commonBase=input.baseUrl.replace(/\/$/,'');
  const commonRoot=`${commonBase}/materials/${encodeURIComponent(release.material.id)}`;
  const fingerprint=catalogueFingerprint(release,font.css,renderPdf,commonBase);
  const cacheDirectory=catalogueCacheDir?path.join(path.resolve(catalogueCacheDir),fingerprint):null;
  let shared=cacheDirectory?await readCatalogueCache(cacheDirectory,fingerprint,renderPdf):null;
  const summaryHtml = proposalFormat==='category-v1'?categorySummary(input,root,font.css):summary(input,root,font.css);
  const demoHtml = demo(input,root,font.css,false,proposalFormat);
  const commonScenario=COMMON_DEMO_SCENARIO;
  const commonDemoHtml=demo({account:{name:'공통 업무 체험'},release,scenario:commonScenario},commonRoot,font.css,true);
  if(!shared)shared={html:catalogue(release,font.css,commonBase),reused:false};
  await fs.mkdir(outputDir,{recursive:true});
  const files=[];
  async function write(name,kind,mime,body) { const filename=path.resolve(outputDir,name); await fs.writeFile(filename,body);files.push({name,kind,mime,path:filename,sha256:hash(body)}); }
  await write('summary.html','summary','text/html; charset=utf-8',summaryHtml);
  await write('demo.html','demo','text/html; charset=utf-8',demoHtml);
  await write('common-demo.html','common_demo','text/html; charset=utf-8',commonDemoHtml);
  await write('FONT-LICENSE.txt','license','text/plain; charset=utf-8',font.license);
  if (renderPdf) {
    const b=await browser();
    try {
      const page=await b.newPage();
      async function pdf(html) {await page.setContent(html,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);return page.pdf({preferCSSPageSize:true,printBackground:true});}
      await write('summary.pdf','summary_pdf','application/pdf',await pdf(summaryHtml));
      if(!shared.pdf)shared.pdf=await pdf(shared.html);
    } finally {await b.close();}
  }
  if(cacheDirectory&&!shared.reused)shared=await finalizeCatalogueCache(catalogueCacheDir,cacheDirectory,fingerprint,renderPdf,shared);
  const catalogueHtml=shared.html;
  await write('catalogue.html','catalogue','text/html; charset=utf-8',catalogueHtml);
  if(renderPdf)await write('catalogue.pdf','catalogue_pdf','application/pdf',shared.pdf);
  const orchardFiles=input.orchard?.files??[];
  if(input.orchard){
    if(orchardFiles.length!==2||new Set(orchardFiles.map(f=>f.name)).size!==2||!orchardFiles.some(f=>f.name==='proposal.html')||!orchardFiles.some(f=>f.name==='proposal.pdf')||input.orchard?.qa?.passed!==true)fail('Verified Orchard proposal HTML and PDF are required together');
    for(const file of orchardFiles){
      if(file.name==='proposal.html'&&file.mime!=='text/html; charset=utf-8'||file.name==='proposal.pdf'&&file.mime!=='application/pdf'||!Buffer.isBuffer(file.body))fail('Invalid Orchard artifact');
      if(input.publishLegacyOrchard!==false)await write(file.name,file.kind,file.mime,file.body);
    }
  }
  const publishedOrchard=orchardFiles.length>0&&input.publishLegacyOrchard!==false;
  const order=['summary.html','proposal.html','catalogue.html','demo.html','common-demo.html','FONT-LICENSE.txt','summary.pdf','proposal.pdf','catalogue.pdf'];files.sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name));
  const manifest={version:1,pack_id:packId,account_id:account.id,scenario_id:scenario.id,release_id:release.id,material_id:release.material.id,proposal_format:proposalFormat,summary_pages:proposalFormat==='category-v1'?6:3,catalogue_reused:shared.reused,catalogue_fingerprint:fingerprint,fixture_only:!!release.fixture_only,common_routes:{catalogue:`${commonRoot}/catalogue`,demo:`${commonRoot}/demo`},routes:{landing:root,summary:`${root}/summary`,...(publishedOrchard?{proposal:`${root}/proposal`}:{}),catalogue:`${root}/catalogue`,demo:`${root}/demo`},...(input.orchard?{proposal_harness:{version:'orchard-v1',repository_commit:input.orchard.commit,model_calls:input.orchard.model_calls,qa_passed:true,published:publishedOrchard}}:{}),files:files.map(({path:local,...file})=>file)};
  await fs.writeFile(path.join(outputDir,'manifest.json'),JSON.stringify(manifest,null,2));
  return {manifest,files,summaryHtml,catalogueHtml,demoHtml,commonDemoHtml};
}

export async function qaPack({outputDir,baseUrl,browserExecutable}) {
  const errors=[],checks=[];const manifest=JSON.parse(await fs.readFile(path.join(outputDir,'manifest.json'),'utf8'));let server,b;
  try {
    for(const f of manifest.files) {if(!/^(summary|proposal|catalogue|demo|common-demo)\.html$|^(summary|proposal|catalogue)\.pdf$|^FONT-LICENSE\.txt$/.test(f.name)) throw new Error(`Unsafe manifest file: ${f.name}`);if(hash(await fs.readFile(path.join(outputDir,f.name)))!==f.sha256)throw new Error(`File digest mismatch: ${f.name}`);}
    checks.push('Artifact allowlist and SHA-256 digests verified');
    let origin=baseUrl;
    if(!origin) {server=createServer(async(req,res)=>{try {const pathname=new URL(req.url,'http://localhost').pathname;const tail=pathname.split('/').pop();const name=pathname.startsWith('/materials/')&&tail==='demo'?'common-demo':tail;const f=manifest.files.find(f=>f.name===name || f.name===`${name}.html`);if(!f){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',f.mime);res.end(await fs.readFile(path.join(outputDir,f.name)));}catch{res.writeHead(500);res.end();}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;}
    b=await browser(browserExecutable);const page=await b.newPage();page.on('pageerror',err=>errors.push(err.message));
    const packOrigin=baseUrl ? baseUrl.replace(/\/$/,'') : origin;
    const expectedSummaryPages=manifest.proposal_format==='category-v1'?6:3;
    if(!['category-v1','legacy-v1',undefined].includes(manifest.proposal_format)||manifest.summary_pages!==undefined&&manifest.summary_pages!==expectedSummaryPages)throw new Error('Summary page contract mismatch');
    const hasPublishedOrchard=manifest.files.some(file=>file.name==='proposal.html');
    for(const [name,count] of [['summary',manifest.summary_pages??expectedSummaryPages],...(hasPublishedOrchard?[['proposal',4]]:[]),['catalogue',10],['demo',0],['common-demo',0]]) {
      const response=await page.goto(`${packOrigin}/${name==='common-demo'?'files/common-demo.html':name}?qa=1`,{waitUntil:'load'});if(!response?.ok())throw new Error(`${name}: HTTP ${response?.status()}`);await page.evaluate(()=>document.fonts.ready);
      if(name==='proposal'){
        if(await page.locator('.slide').count()!==4||!manifest.proposal_harness.qa_passed)errors.push('Orchard proposal must pass four-slide visual QA');
        const stored=await fs.readFile(path.join(outputDir,'proposal.pdf'));if((stored.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length!==4)errors.push('Orchard proposal PDF must have four pages');
        checks.push('Original Orchard Harness: four-slide HTML/PDF and visual QA');
        continue;
      }
      const hrefs=await page.locator('a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
      for(const href of hrefs) {
        if(href.startsWith('#')) {if(!await page.locator(href).count())errors.push(`${name}: missing anchor ${href}`);continue;}
        const target=new URL(href,page.url());const original=new URL(manifest.routes.landing);
        if(target.origin===original.origin && target.pathname.startsWith(original.pathname+'/')) {
          const tail=target.pathname.slice(original.pathname.length+1);const localFile=manifest.files.find(f=>f.name===tail+'.html'||tail==='files/'+f.name);
          if(!localFile) {errors.push(`${name}: unlisted link ${tail}`);continue;}
          const check=await page.request.get(`${packOrigin}/${tail}?qa=1`);if(!check.ok())errors.push(`${name}: broken link ${tail}`);
        } else if(Object.values(manifest.common_routes || {}).includes(target.origin+target.pathname)) {
          const check=await page.request.get(`${new URL(packOrigin).origin}${target.pathname}?qa=1`);if(!check.ok())errors.push(`${name}: broken common material link ${target.pathname}`);
        } else if(!['http:','https:'].includes(target.protocol))errors.push(`${name}: unsafe URL protocol`);
      }
      if(count && await page.locator('.sheet').count()!==count)errors.push(`${name}: incorrect page count`);
      if(name==='summary'&&manifest.proposal_format==='category-v1') {
        const areas=await page.locator('.category-area').evaluateAll(nodes=>nodes.map(node=>({area:node.getAttribute('data-pain-area'),support:node.getAttribute('data-support')})));
        if(areas.length!==3||new Set(areas.map(item=>item.area)).size!==3||areas.filter(item=>item.support==='active').length!==1||areas.filter(item=>item.support==='validation-only').length!==2)errors.push('Category summary requires three distinct areas and one active product application');
      }
      for(const width of [1440,390]) {await page.setViewportSize({width,height:900});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))errors.push(`${name}: ${width}px overflow`);await fs.mkdir(path.join(outputDir,'qa'),{recursive:true});await page.screenshot({path:path.join(outputDir,'qa',`${name}-${width}.png`),fullPage:true});}
      if(count) {
        await page.locator(`.deck-nav a[href="#page-${count}"]`).click();if(new URL(page.url()).hash!==`#page-${count}`)errors.push(`${name}: navigation failed`);
        await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({media:'print'});
        const overflow=await page.locator('.sheet').evaluateAll(sheets=>sheets.flatMap(s=>{const foot=s.querySelector('.sheet-foot').getBoundingClientRect();return [...s.children].filter(x=>!x.classList.contains('sheet-foot')).filter(x=>x.getBoundingClientRect().bottom>foot.top).map(x=>x.textContent.slice(0,50))}));if(overflow.length)errors.push(`${name}: print content overlaps footer: ${overflow.join(',')}`);
        const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;if(pages!==count)errors.push(`${name}: PDF ${pages} pages, expected ${count}`);
        if(manifest.files.some(f=>f.name===`${name}.pdf`)) {const stored=await fs.readFile(path.join(outputDir,`${name}.pdf`));const storedPages=(stored.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;if(storedPages!==count)errors.push(`${name}: delivered PDF ${storedPages} pages, expected ${count}`);}
        if(!pdf.toString('latin1').includes('/FontFile'))errors.push(`${name}: no embedded PDF font`);
        if(!pdf.toString('latin1').includes('/Subtype /Link'))errors.push(`${name}: PDF links missing`);
        await fs.writeFile(path.join(outputDir,'qa',`${name}.pdf`),pdf);await page.emulateMedia({media:'screen'});checks.push(`${name}: ${count} pages, navigation, mobile, embedded font and PDF links`);
      } else {
        const initial=await page.textContent('#status');await page.selectOption('#member','1');const selected=await page.locator('#member option:checked').textContent();await page.click('#prepare');if(!(await page.textContent('#draft')).includes(selected))errors.push('Demo selected record mismatch');await page.click('#complete');if(await page.textContent('#status')===initial||!await page.locator('#complete').isDisabled())errors.push('Demo completion failed');await page.click('#reset');if(await page.textContent('#status')!==initial||await page.locator('#activity li').count()!==1)errors.push('Demo reset failed');checks.push('Synthetic demo: select, prepare, complete, reset');
      }
    }
  } catch(error) {errors.push(error.message);} finally {if(b)await b.close();if(server)await new Promise(resolve=>server.close(resolve));}
  const result={passed:errors.length===0,checks,errors};await fs.mkdir(path.join(outputDir,'qa'),{recursive:true});await fs.writeFile(path.join(outputDir,'qa','result.json'),JSON.stringify(result,null,2));return result;
}
