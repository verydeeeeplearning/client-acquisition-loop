import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../config/scoring.default.json' with {type:'json'};
import taxonomy from '../config/taxonomy.default.json' with {type:'json'};
import {CRITERIA,validateScoringPolicy,validateTaxonomy,classifyFromSource,scoreLead,rankScoredLeads} from '../packages/research/scoring.mjs';
const account={id:'sample',industry_id:'fitness',store_count:5,facts:[{id:'f1',text:'Reported business workflow',source_url:'https://example.org/profile'}]};
const release={id:'r1',approved_at:'2026-09-01',features:[{id:'ready',status:'released'},{id:'later',status:'custom_build'}],scenarios:[{id:'scenario'}],industry_packs:{}};
const make=(value=5)=>({classification:{industry_id:'fitness',confidence:1,reason:'Observed source label',fact_ids:['f1']},signals:Object.fromEntries(CRITERIA.map(k=>[k,{value,reason:'Observed workflow',fact_ids:value===null?[]:['f1'],feature_ids:k==='service_fit'&&value!==null?['ready']:[]}]))});
const score=(assessment=make(),overrides={})=>scoreLead({account,assessment,release,policy,...overrides});

test('policy has six weights summing to 100 and ordered thresholds',()=>{
 assert.equal(validateScoringPolicy(policy),true);
 for(const mutate of [p=>p.weights.service_fit++,p=>p.weights.extra=0,p=>p.thresholds.grades.B=80,p=>p.thresholds.min_coverage=2,p=>p.weights.digital_gap=NaN]){
  const p=structuredClone(policy);mutate(p);assert.throws(()=>validateScoringPolicy(p));
 }
});
test('unknown is not observed zero: contribution same, range and coverage differ',()=>{
 const unknown=score(make(null)),zero=score(make(0));
 assert.equal(unknown.total,0);assert.equal(zero.total,0);
 assert.deepEqual(unknown.score_range,{min:0,max:100});assert.deepEqual(zero.score_range,{min:0,max:0});
 assert.equal(unknown.coverage,0);assert.equal(zero.coverage,1);assert.equal(unknown.needs_research,true);assert.equal(zero.needs_research,false);
});
test('weighted dominance and grade boundary are deterministic',()=>{
 const a=make(0);a.signals.service_fit.value=5;assert.equal(score(a).total,35);
 const b=make(0);b.signals.change_trigger.value=5;assert.equal(score(b).total,5);
 for(const [value,grade] of [[3.75,'A'],[3,'B'],[2,'C'],[1.99,'D']])assert.equal(score(make(value)).grade,grade);
 assert.deepEqual(score(),score());
});
test('coverage and classification hold thresholds include equality',()=>{
 const a=make(null);a.signals.service_fit=make().signals.service_fit;a.signals.workflow_burden=make().signals.workflow_burden;
 a.classification.confidence=.7;assert.equal(score(a).candidate,true);assert.equal(score(a).coverage,.6);
 a.classification.confidence=.699;assert.equal(score(a).needs_research,true);
 a.classification.industry_id='unclassified';assert.equal(score(a).candidate,false);
});
test('fact and feature references are validated before scoring',()=>{
 const a=make();a.signals.service_fit.fact_ids=['invented'];assert.throws(()=>score(a),/evidence/);
 a.signals.service_fit.fact_ids=['f1'];a.signals.service_fit.feature_ids=['later'];assert.throws(()=>score(a),/Feature/);
 a.signals.service_fit.feature_ids=[];assert.throws(()=>score(a),/Service fit/);
 assert.throws(()=>score(make(),{account:{...account,facts:[{id:'f1',text:'No provenance'}]}}),/evidence/);
 assert.throws(()=>score(make(),{release:{...release,approved_at:null}}),/Feature/);
});
test('suppression and contact availability do not change service fit; missing pack only changes readiness',()=>{
 const baseline=score();assert.equal(baseline.candidate,true);assert.equal(baseline.production_ready,false);
 assert.deepEqual(score(make(),{account:{...account,suppressed:true,email:null,eligibility:{allowed:false}}}),baseline);
 const ready=score(make(),{release:{...release,industry_packs:{fitness:{approved_at:'2026-09-01',feature_ids:['ready'],scenario_ids:['scenario']}}}});
 assert.equal(ready.total,baseline.total);assert.equal(ready.production_ready,true);
});
test('reweight uses stored assessment only and remains reproducible',()=>{
 const a=make(0);a.signals.service_fit.value=5;
 const p=structuredClone(policy);p.version='draft-v2';p.weights.service_fit=40;p.weights.change_trigger=0;
 assert.equal(score(a).total,35);assert.equal(score(a,{policy:p}).total,40);assert.equal(a.signals.service_fit.value,5);
});
test('source classification uses exact mapping, rejects conflicting labels and unsupported IDs',()=>{
 assert.equal(classifyFromSource(account,taxonomy).industry_id,'fitness');
 assert.equal(classifyFromSource({...account,industry_id:'fitness-like'},taxonomy).industry_id,'unclassified');
 assert.equal(classifyFromSource({...account,source_category_name:'카페'},taxonomy).industry_id,'unclassified');
 assert.equal(classifyFromSource({...account,facts:[]},taxonomy).industry_id,'unclassified');
 const t=structuredClone(taxonomy);t.categories.push(t.categories[0]);assert.throws(()=>validateTaxonomy(t));
 const a=make();a.classification.industry_id='invented';assert.throws(()=>score(a),/taxonomy/);
});
test('laundry source labels map to home services; self-laundry stays unmapped until its segment decision',()=>{
 const laundry={...account,industry_id:undefined};
 for(const name of ['세탁','세탁소','세탁편의점'])assert.equal(classifyFromSource({...laundry,source_category_name:name},taxonomy).industry_id,'home_services');
 assert.equal(classifyFromSource({...laundry,source_category_name:'빨래방'},taxonomy).industry_id,'unclassified');
});
test('numeric bands require explicit reported field provenance; absence cannot imply a low score',()=>{
 const p=structuredClone(policy);p.numeric_bands.business_scale={field:'store_count',bands:[{min:0,value:0},{min:2,value:2},{min:5,value:4}]};
 assert.equal(score(make(),{policy:p}).criteria.business_scale.value,null);
 const reported={...account,facts:[...account.facts,{id:'count',text:'5 stores reported',source_url:'https://example.org/profile',field:'store_count',value:5}]};
 const s=score(make(),{policy:p,account:reported});assert.equal(s.criteria.business_scale.value,4);assert.deepEqual(s.criteria.business_scale.fact_ids,['count']);
});
test('ranking ties resolve by identity without mutating input',()=>{
 const items=[{id:'z',fit_score:60},{id:'a',fit_score:60},{id:'b',fit_score:80}];
 assert.deepEqual(rankScoredLeads(items).map(i=>i.id),['b','a','z']);assert.equal(items[0].id,'z');
});

test('known poor service fit excludes otherwise B-grade accounts without marking uncertainty',()=>{
 const a=make();a.signals.service_fit.value=0;
 const s=score(a);assert.equal(s.total,65);assert.equal(s.grade,'B');assert.equal(s.candidate,false);assert.equal(s.needs_research,false);
 assert.deepEqual(s.exclusion_reasons,['service_fit_below_minimum']);assert.ok(s.hold_reasons.includes('service_fit_below_minimum'));
 const p=structuredClone(policy);p.thresholds.min_service_fit=0;assert.equal(score(a,{policy:p}).candidate,true);
 p.thresholds.min_service_fit=6;assert.throws(()=>validateScoringPolicy(p));
});
test('unknown service fit needs research even when other evidence passes coverage',()=>{
 const a=make();a.signals.service_fit={value:null,reason:'Unknown',fact_ids:[],feature_ids:[]};
 const s=score(a);assert.equal(s.coverage,.65);assert.equal(s.needs_research,true);assert.equal(s.candidate,false);assert.ok(s.hold_reasons.includes('unknown_service_fit'));
});
test('explicit inactive or closed business excludes candidate without changing fit',()=>{
 for(const status of ['closed','inactive',' CLOSED ']){
  const s=score(make(),{account:{...account,business_status:status}});assert.equal(s.total,100);assert.equal(s.candidate,false);assert.equal(s.needs_research,false);assert.ok(s.exclusion_reasons.includes('business_inactive'));
 }
});
test('production pack may describe custom builds but needs available feature and valid scenarios',()=>{
 const r={...release,industry_packs:{fitness:{approved_at:'2026-09-01',feature_ids:['ready','later'],scenario_ids:['scenario']}}};
 assert.equal(score(make(),{release:r}).production_ready,true);
 for(const pack of [{feature_ids:['later'],scenario_ids:['scenario']},{feature_ids:['ready','invented'],scenario_ids:['scenario']},{feature_ids:['ready'],scenario_ids:['missing']}]){
  assert.equal(score(make(),{release:{...r,industry_packs:{fitness:{approved_at:'2026-09-01',...pack}}}}).production_ready,false);
 }
});
