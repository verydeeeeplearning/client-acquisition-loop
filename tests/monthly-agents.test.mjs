import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureRoleRunner, HermesRoleRunner, validateAgentOutput } from '../packages/agents/index.mjs';
import seeds from '../config/pain-hypotheses.default.json' with {type:'json'};

const keys = ['service_fit','workflow_burden','digital_gap','operational_complexity','business_scale','change_trigger'];
function input(value = 5) {
  return { taxonomy: {id:'test',version:'v1',categories:[{id:'retail',label:'Retail',aliases:[],source_codes:[]},{id:'education',label:'Education',aliases:[],source_codes:[]}]}, account: {industry_id:'retail',facts: keys.map(criterion => ({id:criterion,text:'Explicit synthetic observation',criterion,value,synthetic:true,feature_ids:criterion==='service_fit'?['draft']:[]}))}, release:{features:[{id:'draft',status:'released'},{id:'future',status:'custom_build'}],scenarios:[{id:'s',title:'Follow-up',pain:'Repeated follow-up may need review.',feature_ids:['draft']}],industry_packs:{retail:{scenario_ids:['s']}}}, industry:{industry_id:'retail'}, observations:[{industry_id:'retail',facts:[{id:'same'}]},{industry_id:'education',facts:[{id:'other'}]}] };
}
const run = async (role, data) => (await new FixtureRoleRunner().run({role,input:data})).output;
test('monthly fixtures reflect strong, weak, missing and ambiguous observations without fabricated scores', async () => {
  const strong = await run('lead_assessment', input());
  const weak = await run('lead_assessment', input(0));
  assert.equal(strong.classification.industry_id,'retail');
  assert.equal(strong.signals.service_fit.value,5); assert.equal(weak.signals.service_fit.value,0);
  const partial=input(); partial.account.facts=partial.account.facts.slice(0,1);
  assert.equal((await run('lead_assessment',partial)).signals.business_scale.value,null);
  partial.account.source_category_name='Education';
  assert.equal((await run('lead_assessment',partial)).classification.industry_id,'unclassified');
  partial.account.facts=[];
  const empty=await run('lead_assessment',partial); assert.ok(Object.values(empty.signals).every(s=>s.value===null));
  assert.equal(empty.classification.industry_id,'unclassified');
  const conflicting=input(); conflicting.account.facts.push({...conflicting.account.facts[0],id:'conflict',value:0});
  assert.equal((await run('lead_assessment',conflicting)).signals.service_fit.value,null);
});
test('monthly validation rejects extra totals, invented evidence, custom features and invalid values',async()=>{
  const data=input();
  for(const mutate of [o=>o.total=100,o=>o.classification.industry_id='invented',o=>o.signals.service_fit.feature_ids=['future'],o=>o.signals.service_fit.fact_ids=['invented'],o=>o.signals.business_scale.value=2.5,o=>o.signals.change_trigger.fact_ids=[]]) {
    const output=await run('lead_assessment',data); mutate(output); assert.throws(()=>validateAgentOutput('lead_assessment',output,data),{code:'INVALID_AGENT_OUTPUT'});
  }
});
test('category priors remain hypotheses and cross-category observations cannot substantiate them',async()=>{
  const data=input(), output=await run('category_brainstorm',data);
  assert.equal(output.pain_points[0].evidence_level,'hypothesis'); assert.deepEqual(output.pain_points[0].supporting_fact_ids,[]);
  output.pain_points[0].evidence_level='observed'; assert.throws(()=>validateAgentOutput('category_brainstorm',output,data));
  output.pain_points[0].supporting_fact_ids=['other']; assert.throws(()=>validateAgentOutput('category_brainstorm',output,data));
  output.pain_points[0].supporting_fact_ids=['same']; validateAgentOutput('category_brainstorm',output,data);
  data.observations=[]; data.release.scenarios=[];
  assert.deepEqual((await run('category_brainstorm',data)).pain_points,[]);
});
test('Hermes passes whitelisted monthly context with secrets removed',async()=>{
  const data=input(); Object.assign(data,{scoring_rubric:{rule:'Observed only'},category_research:{summary:'Hypothesis'},source_classification:{industry_id:'retail'},product:{secret:'DO_NOT_SEND'},arbitrary:'DO_NOT_SEND'});
  const output=await run('lead_assessment',data);
  const runner=new HermesRoleRunner({runner:async(_cmd,_args,{input:body})=>{
    const sent=JSON.parse(body).context;
    for(const key of ['taxonomy','scoring_rubric','category_research','source_classification','observations']) assert.deepEqual(sent[key],data[key]);
    assert.doesNotMatch(body,/DO_NOT_SEND/);
    return {code:0,stdout:JSON.stringify({type:'result',exit_code:0,text:JSON.stringify(output)})};
  }});
  await runner.run({role:'lead_assessment',input:data});
});

test('proposal caps citations while monthly classification and individual research retain all facts',async()=>{
  const data=input(); data.scenario=data.release.scenarios[0];
  data.account.facts.push(...Array.from({length:18},(_,i)=>({id:`additional-${i}`,text:'Additional synthetic observation',synthetic:true})));
  const proposal=await run('proposal',data);
  assert.deepEqual(proposal.fact_ids,data.account.facts.slice(0,4).map(f=>f.id));
  assert.throws(()=>validateAgentOutput('proposal',{...proposal,fact_ids:data.account.facts.slice(0,5).map(f=>f.id)},data));
  assert.equal((await run('lead_assessment',data)).classification.fact_ids.length,24);
  assert.equal((await run('research',data)).pain_points[0].fact_ids.length,24);
  data.research=await run('research',data);
  assert.equal((await run('strategy',data)).fact_ids.length,24);
});

test('seven category seed sets produce distinct cautious pain hypotheses even without a product pack',async()=>{
  assert.equal(seeds.version,'draft-v1'); assert.equal(Object.keys(seeds.categories).length,7);
  for (const [industry_id, seed_hypotheses] of Object.entries(seeds.categories)) {
    assert.equal(seed_hypotheses.length,3);
    const data=input(); data.industry={industry_id}; data.observations=[]; data.category_research={seed_hypotheses};
    data.release.industry_packs={};
    const output=await run('category_brainstorm',data);
    assert.equal(output.pain_points.length,3);
    assert.equal(new Set(output.pain_points.map(p=>p.workflow)).size,3);
    for(const p of output.pain_points) {
      assert.match(p.id,/\d+$/); // Numeric IDs are identifiers, not quantified prose claims.
      assert.equal(p.evidence_level,'hypothesis'); assert.equal(p.confidence,'low');
      assert.deepEqual(p.feature_ids,[]); assert.deepEqual(p.scenario_ids,[]); assert.deepEqual(p.supporting_fact_ids,[]);
      assert.ok(p.validation_questions.length && p.disconfirming_signals.length);
    }
  }
});
