import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { validateDemoScenario,loadIndustryPacks } from '../packages/industries/index.mjs';
import { loadMultiIndustryFixture } from '../packages/industries/fixtures.mjs';
import { createPack,validatePack,validateMaterialPatch } from '../packages/artifacts/index.mjs';
export function packInput(account,release,outputDir){const scenario=release.scenarios.find(s=>release.industry_packs[account.industry_id].scenario_ids.includes(s.id));return {account,release,scenario,plan:{headline:scenario.title,context:scenario.pain,call_to_action:'가상 데이터로 업무 흐름을 확인하세요.',scenario_id:scenario.id,fact_ids:[account.facts[0].id]},packId:account.id,token:'synthetic-'+account.id,baseUrl:'http://127.0.0.1:4100',outputDir};}
test('four data-driven SMB categories validate, render, and reject executable or incompatible data',async()=>{
 const {config,release,accounts}=await loadMultiIndustryFixture({now:new Date('2026-09-22')});
 assert.equal(config.agents.enabled,true);assert.equal(config.audience.industry_ids.length,4);
 const loaded=await loadIndustryPacks(config.audience.industry_ids.map(id=>new URL(`../industry-packs/${id}.json`,import.meta.url)));assert.deepEqual(loaded,release.industry_packs);
 const dir=await mkdtemp(path.join(os.tmpdir(),'cal-industries-'));
 try {let common;
 for(const account of accounts.slice(0,4)) {
 const input=packInput(account,release,path.join(dir,account.id));assert.equal(validatePack(input),true);
 const pack=await createPack(input);assert.doesNotMatch(pack.demoHtml.slice(pack.demoHtml.indexOf('<body>')),/PT|피트니스|가상 회원/);assert.match(pack.demoHtml,new RegExp(input.scenario.demo_data.role_noun));
 if(common)assert.equal(common,pack.commonDemoHtml);common=pack.commonDemoHtml;
 assert.doesNotMatch(common.slice(common.indexOf('<body>')),/예약 고객|단체 문의|수강 상담|방문 요청|synthetic-smb-/);
 for(const mutate of [s=>s.demo_template='custom-js',s=>s.demo_data.script='alert(1)',s=>s.demo_data.synthetic_records[0].draft='<script>alert(1)</script>',s=>s.demo_data.synthetic_records[0].email='real@example.com']){const bad=structuredClone(input.scenario);mutate(bad);assert.throws(()=>validateDemoScenario(bad,{industryPack:release.industry_packs[account.industry_id],industryId:account.industry_id,release}));}
 const live=structuredClone(input);live.release.fixture_only=false;assert.equal(validatePack(live),true);
 }
 assert.equal(accounts.find(a=>a.suppressed).eligibility.allowed,false);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('approved material patches visibly change output and reject arbitrary design code',async()=>{
 const {release,accounts}=await loadMultiIndustryFixture();const ids=release.scenarios.map(s=>s.id);
 for(const patch of [{accent:'red'},{accent:'#254d79;display:none'},{css:'body{display:none}'},{copy_variant:{summary_label:'<img>',cta_label:'확인'}},{copy_variant:{summary_label:'x'.repeat(81),cta_label:'확인'}},{copy_variant:{summary_label:'확인',cta_label:'확인',script:'alert(1)'}},{scenario_order:[ids[0]]},{scenario_order:ids.map(()=>ids[0])},{scenario_order:[...ids.slice(1),'invented']}])assert.throws(()=>validateMaterialPatch(patch,ids),{code:'INVALID_PACK'});
 const dir=await mkdtemp(path.join(os.tmpdir(),'cal-variant-'));
 try {
 const baseline=await createPack(packInput(accounts[0],release,path.join(dir,'base')));
 for(const variant of [...release.material.variants,{id:'reverse',patch:{scenario_order:[...ids].reverse()}}]){
 const updated=structuredClone(release);Object.assign(updated.material,variant.patch);
 const pack=await createPack(packInput(accounts[0],updated,path.join(dir,variant.id)));
 const filename=variant.patch.scenario_order?'catalogue.html':'summary.html';
 assert.notEqual(pack.manifest.files.find(f=>f.name===filename).sha256,baseline.manifest.files.find(f=>f.name===filename).sha256);
 assert.notEqual(pack.manifest.catalogue_fingerprint,baseline.manifest.catalogue_fingerprint);
 if(variant.patch.copy_variant){assert.match(pack.summaryHtml,/다음 행동을 명확하게/);assert.match(pack.summaryHtml,/업무 흐름 직접 확인/);}
 if(variant.patch.accent)assert.match(pack.summaryHtml,/\.topbar\{background:#254d79\}/);
 if(variant.patch.scenario_order){const html=pack.catalogueHtml.slice(pack.catalogueHtml.indexOf('<body>'));assert.ok(html.indexOf(release.scenarios.at(-1).title)<html.indexOf(release.scenarios[0].title));}
 }
 }finally{await rm(dir,{recursive:true,force:true});}
});
