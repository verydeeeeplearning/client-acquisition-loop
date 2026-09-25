import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_ROLES, PROMPT_VERSIONS, HermesRoleRunner, FixtureRoleRunner, validateAgentOutput } from '../packages/agents/index.mjs';
import {cardsForIndustry} from '../packages/industries/messaging.mjs';

function context() { return { account: { id: 'a', name: '테스트 기업', industry_id: 'retail', facts: [{ id: 'f', value: '업무 현황을 공개하고 있습니다.' }] }, release: { features: [{ id: 'draft', status: 'released' }], scenarios: [{ id: 's', title: '업무 확인', feature_ids: ['draft'] }], industry_packs: { retail: { scenario_ids: ['s'] } } }, scenario: { id: 's' }, feedback: { events: [{ id: 'event' }] }, variants: [{ id: 'variant' }] }; }
test('all versioned fixture roles emit valid typed outputs without live calls', async () => {
  const runner = new FixtureRoleRunner(), input = context();
  for (const role of AGENT_ROLES) { const result = await runner.run({ role, input }); assert.equal(result.simulated, true); assert.equal(result.prompt_version, PROMPT_VERSIONS[role]); assert.deepEqual(validateAgentOutput(role, result.output, input), result.output); input[role === 'proposal' ? 'plan' : role] = result.output; }
});
test('Hermes runner uses stdin/no tools, role overrides and preserves usage', async () => {
  const input = context(); input.api_key = 'DO_NOT_SEND'; input.account.password = 'DO_NOT_SEND';
  const output = (await new FixtureRoleRunner().run({ role: 'outreach', input })).output;
  let called = false;
  const runner = new HermesRoleRunner({ command: '/path with spaces/hermes', profile: 'base', model: 'base-model', roles: { outreach: { profile: 'writer', model: 'writer-model' } }, runner: async (command, args, options) => {
    called = true; assert.equal(command, '/path with spaces/hermes');
    assert.deepEqual(args, ['-p', 'writer', 'chat', '--query-file', '-', '--oneshot', '--format', 'stream-json', '--toolsets', 'none', '--max-turns', '1', '--ignore-rules', '--model', 'writer-model']);
    assert.doesNotMatch(options.input, /DO_NOT_SEND/); assert.equal(JSON.parse(options.input).prompt_version, PROMPT_VERSIONS.outreach);
    return { code: 0, stdout: [ { type: 'system', model: 'actual-model' }, { type: 'result', exit_code: 0, text: JSON.stringify(output), tokens: { input: 10, output: 5, total: 15 }, session_id: 'session' } ].map(JSON.stringify).join('\n') };
  } });
  const result = await runner.run({ role: 'outreach', input }); assert.ok(called); assert.equal(result.model, 'actual-model'); assert.equal(result.profile, 'writer'); assert.equal(result.session_id, 'session'); assert.equal(result.usage.tokens.total, 15); assert.equal(result.simulated, false);
});
test('category questions reach the proposal role as hypotheses without provider secrets',async()=>{
  const input=context();input.scenario.pain_area='customer_care';input.message_cards=cardsForIndustry('retail');input.account.api_key='DO_NOT_SEND';
  const expected=(await new FixtureRoleRunner().run({role:'proposal',input})).output;
  const runner=new HermesRoleRunner({runner:async(_command,_args,{input:body})=>{
    const sent=JSON.parse(body);assert.equal(sent.prompt_version,'proposal-v2');assert.deepEqual(sent.context.message_cards,input.message_cards);
    assert.doesNotMatch(body,/DO_NOT_SEND/);
    return {code:0,stdout:JSON.stringify({type:'result',exit_code:0,text:JSON.stringify(expected)})};
  }});
  assert.deepEqual((await runner.run({role:'proposal',input})).output,expected);
});
test('monthly category brainstorming preserves one hypothesis per message area',async()=>{
  const input=context();input.industry={industry_id:'retail',label:'소매',scenario_ids:['s']};input.message_cards=cardsForIndustry('retail');
  const output=(await new FixtureRoleRunner().run({role:'category_brainstorm',input})).output;
  assert.deepEqual(output.pain_points.map(point=>point.id),input.message_cards.map(card=>card.id));
  assert.ok(output.pain_points.every(point=>point.evidence_level==='hypothesis'&&point.feature_ids.length===0));
  const missing=structuredClone(output);missing.pain_points.pop();
  assert.throws(()=>validateAgentOutput('category_brainstorm',missing,input),{code:'INVALID_AGENT_OUTPUT'});
});
test('invalid evidence/scenarios/reviews/outreach/feedback fail closed', async () => {
  const input = context(); input.research = (await new FixtureRoleRunner().run({ role: 'research', input })).output;
  const fixture = new FixtureRoleRunner();
  input.plan = (await fixture.run({ role: 'proposal', input })).output;
  for (const [role, mutation] of [
    ['research', o => { o.pain_points[0].fact_ids = ['invented']; }],
    ['strategy', o => { o.scenario_id = 'invented'; }],
    ['proposal', o => { o.fact_ids = ['invented']; }],
    ['review', o => { o.verdict = 'repair'; }],
    ['outreach', o => { o.subject = 'hello\nBcc: other'; }],
    ['outreach', o => { o.opening = '매출 999% 보장'; }],
    ['feedback', o => { o.decision = 'experiment'; o.variant_id = 'invented'; }],
    ['feedback', o => { o.event_ids = ['invented']; }],
  ]) { const { output } = await fixture.run({ role, input }); mutation(output); assert.throws(() => validateAgentOutput(role, output, input), { code: 'INVALID_AGENT_OUTPUT' }); }
});
test('Hermes rejects malformed JSON while retaining usage for budget accounting', async () => {
  const runner = new HermesRoleRunner({ model: 'model', runner: async () => ({ code: 0, stdout: JSON.stringify({ type: 'result', exit_code: 0, text: '{bad', tokens: { total: 8 } }) }) });
  await assert.rejects(runner.run({ role: 'outreach', input: context() }), error => error.code === 'INVALID_AGENT_OUTPUT' && error.usage.tokens.total === 8 && error.model === 'model');
});
test('Hermes rejects tools, missing final, nonzero exit and aborts fixture work', async () => {
  for (const result of [{ code: 1, stdout: '' }, { code: 0, stdout: '{}' }, { code: 0, stdout: '{bad' }, { code: 0, stdout: '{"type":"tool_use"}\n{"type":"result","exit_code":0,"text":"{}"}' }]) {
    await assert.rejects(new HermesRoleRunner({ runner: async () => result }).run({ role: 'outreach', input: context() }));
  }
  await assert.rejects(new FixtureRoleRunner().run({ role: 'outreach', input: context(), signal: AbortSignal.abort() }));
});
test('fixture feedback proposes only supplied variants with actionable event evidence', async () => {
  const input = context(), runner = new FixtureRoleRunner();
  assert.equal((await runner.run({ role: 'feedback', input })).output.decision, 'keep');
  input.feedback.events[0].type = 'email.received';
  const result = (await runner.run({ role: 'feedback', input })).output;
  assert.equal(result.decision, 'experiment'); assert.equal(result.variant_id, 'variant'); assert.deepEqual(result.event_ids, ['event']);
  input.variants = []; assert.equal((await runner.run({ role: 'feedback', input })).output.decision, 'keep');
});
test('fixture review checks outreach and strict proposal character limits', async () => {
  const input = context(), runner = new FixtureRoleRunner();
  input.plan = (await runner.run({ role: 'proposal', input })).output;
  input.outreach = (await runner.run({ role: 'outreach', input })).output;
  assert.equal((await runner.run({ role: 'review', input })).output.verdict, 'pass');
  input.outreach.subject = 'bad\nBcc: inject';
  const review = (await runner.run({ role: 'review', input })).output;
  assert.equal(review.verdict, 'repair'); assert.equal(review.issues[0].field, 'outreach');
  for (const [key, size] of [['headline', 81], ['context', 321], ['call_to_action', 81]]) assert.throws(() => validateAgentOutput('proposal', { ...input.plan, [key]: '가'.repeat(size) }, input), { code: 'INVALID_AGENT_OUTPUT' });
});
test('industry scenario fixtures differ and Hermes carries outreach repair context', async () => {
  const input = context(), runner = new FixtureRoleRunner();
  const baseline = (await runner.run({ role: 'outreach', input })).output;
  input.industry = { label: '제조업' }; input.release.scenarios[0].title = '설비 문의 후속'; input.release.scenarios[0].pain = '담당자 간 문의 현황 확인이 필요할 수 있습니다.';
  const changed = (await runner.run({ role: 'outreach', input })).output;
  assert.notEqual(baseline.subject, changed.subject); assert.match(changed.opening, /제조업/);
  input.outreach = changed; input.previous_outreach = baseline; input.repair_instructions = '제목 수정';
  const hermes = new HermesRoleRunner({ runner: async (_command, _args, { input: body }) => {
    const sent = JSON.parse(body).context; assert.deepEqual(sent.outreach, changed); assert.deepEqual(sent.previous_outreach, baseline); assert.equal(sent.repair_instructions, '제목 수정');
    return { code: 0, stdout: JSON.stringify({ type: 'result', exit_code: 0, text: JSON.stringify(changed) }) };
  } });
  await hermes.run({ role: 'outreach', input });
});
