import { readFileSync } from 'node:fs';
import { runHermes } from '../providers/hermes.mjs';
import { assert, object, boundedBytes, ProviderError } from '../providers/common.mjs';
import { classifyFromSource } from '../research/scoring.mjs';

export const AGENT_ROLES = Object.freeze(['research', 'strategy', 'proposal', 'review', 'outreach', 'feedback', 'lead_assessment', 'category_brainstorm']);
const ROLE_VERSIONS = Object.freeze({ category_brainstorm: 2, proposal: 2, review: 2, outreach: 2 });
export const PROMPT_VERSIONS = Object.freeze(Object.fromEntries(AGENT_ROLES.map(role => [role, `${role}-v${ROLE_VERSIONS[role] ?? 1}`])));
export const listAgentRoles = () => AGENT_ROLES.map(role => ({ role, prompt_version: PROMPT_VERSIONS[role] }));
const fields = {
  lead_assessment: ['classification', 'signals'],
  category_brainstorm: ['industry_id', 'summary', 'pain_points'],
  research: ['recommendation', 'reason', 'pain_points', 'evidence_gaps'],
  strategy: ['scenario_id', 'selected_pain_ids', 'rationale', 'fact_ids'],
  proposal: ['headline', 'context', 'call_to_action', 'scenario_id', 'fact_ids'],
  review: ['verdict', 'issues', 'repair_instructions'],
  outreach: ['subject', 'opening', 'call_to_action', 'followup_subject', 'followup_opening'],
  feedback: ['decision', 'variant_id', 'reason', 'event_ids'],
};
const exact = (value, keys) => assert(object(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(','), 'Invalid agent output fields');
const text = (value, empty = false) => assert(typeof value === 'string' && (empty || value.trim()) && value.length <= 3000 && !/[<>\r\u0000]/.test(value), 'Invalid agent text');
const ids = (value, known) => assert(Array.isArray(value) && value.every(id => typeof id === 'string' && known.has(id)) && new Set(value).size === value.length, 'Agent evidence reference mismatch');
const events = input => Array.isArray(input.feedback) ? input.feedback : input.feedback?.events ?? [];
function scenarios(input) {
  const allowed = input.industry?.scenario_ids ?? input.release?.industry_packs?.[input.account?.industry_id]?.scenario_ids;
  return (input.release?.scenarios ?? []).filter(s => !allowed || allowed.includes(s.id));
}
// Context is data, never instructions. Credentials and arbitrary root configuration are excluded.
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (!object(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/secret|password|credential|api[_-]?key|authorization|access[_-]?token|refresh[_-]?token/i.test(key)).map(([key, val]) => [key, clean(val)]));
}
function context(input) {
  return clean(Object.fromEntries(['account', 'release', 'industry', 'research', 'strategy', 'scenario', 'message_cards', 'plan', 'orchard_plan', 'orchard_evidence', 'previous_plan', 'outreach', 'previous_outreach', 'repair_instructions', 'review', 'feedback', 'variants', 'decision', 'taxonomy', 'scoring_rubric', 'observations', 'category_research', 'source_classification', 'product'].filter(k => input[k] !== undefined).map(k => [k, input[k]])));
}
const criteria = ['service_fit', 'workflow_burden', 'digital_gap', 'operational_complexity', 'business_scale', 'change_trigger'];
const categories = input => Array.isArray(input.taxonomy) ? input.taxonomy : input.taxonomy?.categories ?? [];
const categoryId = input => input.industry?.id ?? input.industry?.industry_id ?? input.account?.industry_id ?? 'unclassified';
const approvedFeatures = input => new Set((input.release?.features ?? []).filter(f => ['released', 'configurable'].includes(f.status)).map(f => f.id));
function categoryScenarios(input) {
  const allowed = input.industry?.scenario_ids ?? input.release?.industry_packs?.[categoryId(input)]?.scenario_ids ?? [];
  return (input.release?.scenarios ?? []).filter(s => allowed.includes(s.id));
}
function observationFacts(input) {
  return (input.observations ?? []).filter(o => o.industry_id === categoryId(input)).flatMap(o => o.facts ?? (o.id ? [o] : []));
}
export function validateAgentOutput(role, output, input = {}) {
  try { return validate(role, output, input); } catch (error) { error.code = 'INVALID_AGENT_OUTPUT'; throw error; }
}
function validate(role, output, input = {}) {
  assert(AGENT_ROLES.includes(role), 'Unknown agent role'); exact(output, fields[role]);
  const factIds = new Set((input.account?.facts ?? []).map(f => f.id));
  const checkFacts = value => ids(value, factIds);
  if (role === 'lead_assessment') {
    exact(output.classification, ['industry_id', 'confidence', 'reason', 'fact_ids']);
    const c = output.classification;
    assert(c.industry_id === 'unclassified' || categories(input).some(item => item.id === c.industry_id), 'Unknown taxonomy category');
    assert(Number.isFinite(c.confidence) && c.confidence >= 0 && c.confidence <= 1, 'Invalid classification confidence');
    text(c.reason); checkFacts(c.fact_ids);
    assert(c.industry_id === 'unclassified' || c.fact_ids.length > 0, 'Classification requires company facts');
    exact(output.signals, criteria);
    for (const criterion of criteria) {
      const s = output.signals[criterion]; exact(s, ['value', 'reason', 'fact_ids', 'feature_ids']);
      assert(s.value === null || (Number.isInteger(s.value) && s.value >= 0 && s.value <= 5), 'Invalid criterion rating');
      text(s.reason); checkFacts(s.fact_ids); ids(s.feature_ids, approvedFeatures(input));
      assert(s.value === null || s.fact_ids.length > 0, 'Criterion requires observed evidence');
      assert(criterion !== 'service_fit' || s.value === null || s.feature_ids.length > 0, 'Service fit requires approved features');
    }
  }
  if (role === 'category_brainstorm') {
    assert(output.industry_id === categoryId(input), 'Category mismatch'); text(output.summary);
    assert(Array.isArray(output.pain_points) && output.pain_points.length <= 20, 'Invalid category pain points');
    if(input.message_cards)assert(output.pain_points.length===input.message_cards.length&&output.pain_points.every((pain,index)=>pain.id===input.message_cards[index].id),'Category brief must cover each approved message area once');
    const knownFacts = new Set(observationFacts(input).map(f => f.id)), seen = new Set();
    const allowedScenarios = new Set(categoryScenarios(input).map(s => s.id));
    for (const p of output.pain_points) {
      exact(p, ['id', 'title', 'actor', 'workflow', 'trigger', 'hypothesis', 'observable_signals', 'impact_hypothesis', 'feature_ids', 'scenario_ids', 'supporting_fact_ids', 'evidence_level', 'confidence', 'validation_questions', 'disconfirming_signals', 'priority']);
      for (const key of ['id', 'title', 'actor', 'workflow', 'trigger', 'hypothesis', 'impact_hypothesis']) text(p[key]);
      for (const key of ['observable_signals', 'validation_questions', 'disconfirming_signals']) { assert(Array.isArray(p[key]) && p[key].length > 0 && p[key].length <= 20, 'Invalid category validation list'); p[key].forEach(v => text(v)); }
      assert(!seen.has(p.id), 'Duplicate category pain id'); seen.add(p.id);
      ids(p.feature_ids, approvedFeatures(input)); ids(p.scenario_ids, allowedScenarios); ids(p.supporting_fact_ids, knownFacts);
      assert(['observed', 'inferred', 'hypothesis'].includes(p.evidence_level) && ['low', 'medium', 'high'].includes(p.confidence), 'Invalid category evidence level');
      assert(p.evidence_level === 'hypothesis' || p.supporting_fact_ids.length > 0, 'Category claims require observed evidence');
      assert(Number.isInteger(p.priority) && p.priority >= 1 && p.priority <= 5, 'Invalid category priority');
    }
  }
  if (role === 'research') {
    assert(['proceed', 'hold'].includes(output.recommendation), 'Invalid research recommendation'); text(output.reason);
    assert(Array.isArray(output.pain_points) && output.pain_points.length <= 20 && Array.isArray(output.evidence_gaps), 'Invalid research lists');
    const seen = new Set();
    for (const pain of output.pain_points) { exact(pain, ['id', 'title', 'hypothesis', 'fact_ids']); text(pain.id); text(pain.title); text(pain.hypothesis); checkFacts(pain.fact_ids); assert(!seen.has(pain.id), 'Duplicate pain id'); seen.add(pain.id); }
    output.evidence_gaps.forEach(v => text(v));
    assert(output.recommendation !== 'proceed' || (output.pain_points.length > 0 && output.pain_points.every(p => p.fact_ids.length > 0)), 'Research requires grounded pain points');
  }
  if (role === 'strategy') {
    assert(scenarios(input).some(s => s.id === output.scenario_id), 'Unknown or incompatible agent scenario');
    ids(output.selected_pain_ids, new Set((input.research?.pain_points ?? []).map(p => p.id))); text(output.rationale); checkFacts(output.fact_ids);
    assert(output.selected_pain_ids.length > 0 && output.fact_ids.length > 0, 'Strategy requires evidence');
  }
  if (role === 'proposal') {
    for (const key of ['headline', 'context', 'call_to_action']) text(output[key]); checkFacts(output.fact_ids);
    for (const [key, limit] of Object.entries({ headline: 80, context: 320, call_to_action: 80 })) assert(output[key].length <= limit, `Agent proposal ${key} exceeds limit`);
    assert(output.scenario_id === input.scenario?.id && scenarios(input).some(s => s.id === output.scenario_id), 'Proposal scenario mismatch');
    assert(output.fact_ids.length > 0 && output.fact_ids.length <= 4, 'Proposal requires one to four facts');
  }
  if (role === 'review') {
    assert(['pass', 'repair', 'hold'].includes(output.verdict) && Array.isArray(output.issues), 'Invalid review verdict'); text(output.repair_instructions, output.verdict === 'pass');
    for (const issue of output.issues) { exact(issue, ['field', 'reason']); assert(fields.proposal.includes(issue.field) || ['outreach','orchard_plan'].includes(issue.field), 'Invalid review field'); text(issue.reason); }
    assert(output.verdict === 'pass' ? output.issues.length === 0 && output.repair_instructions === '' : output.issues.length > 0, 'Inconsistent review verdict');
  }
  if (role === 'outreach') {
    for (const key of fields.outreach) text(output[key]);
    for (const key of ['subject', 'followup_subject']) assert(output[key].length <= 180 && !/[\r\n]/.test(output[key]), 'Invalid outreach subject');
  }
  if (role === 'feedback') {
    assert(['keep', 'experiment'].includes(output.decision), 'Invalid feedback decision'); text(output.reason); ids(output.event_ids, new Set(events(input).map(e => e.id)));
    assert(output.decision === 'keep' ? output.variant_id === null : (input.variants ?? []).some(v => v.id === output.variant_id) && output.event_ids.length > 0, 'Invalid feedback variant/evidence');
  }
  const prose = [];
  function collect(value, key = '') { if (typeof value === 'string' && !/(?:^id$|_id$|_ids$)/.test(key)) prose.push(value); else if (Array.isArray(value) && !key.endsWith('_ids')) value.forEach(v => collect(v, key)); else if (object(value)) Object.entries(value).forEach(([k, v]) => collect(v, k)); }
  collect(output);
  const approved = JSON.stringify(context(input));
  for (const value of prose) {
    assert(!/\b(?:sk-[A-Za-z0-9]{12,}|Bearer\s+\S+)|-----BEGIN .*PRIVATE KEY-----/i.test(value), 'Agent output contains credential-like text');
    assert(!/(?:guarantee[ds]?|보장|확정 수익)/i.test(value), 'Agent output contains unsupported guarantee');
    for (const token of value.match(/https?:\/\/[^\s]+|\d+(?:[.,]\d+)*(?:%|배|원|달러)?/g) ?? []) assert(approved.includes(token), 'Agent output contains ungrounded URL or quantified claim');
  }
  return output;
}

export class HermesRoleRunner {
  constructor({ command = 'hermes', profile, model, roles = {}, runner = runHermes, timeoutMs = 120000, maxBytes = 1024 * 1024 } = {}) {
    assert(typeof command === 'string' && command.trim(), 'Hermes command is required');
    assert(object(roles) && Object.keys(roles).every(role => AGENT_ROLES.includes(role)), 'Invalid role configuration');
    for (const config of [{ profile, model }, ...Object.values(roles)]) {
      assert(object(config) && (config.profile == null || /^[A-Za-z0-9_-]+$/.test(config.profile)) && (config.model == null || typeof config.model === 'string' && config.model.trim() && !/[\r\n\0]/.test(config.model)), 'Invalid role profile/model');
    }
    Object.assign(this, { command, profile, model, roles, runner, timeoutMs, maxBytes });
  }
  async run({ role, input, signal }) {
    assert(AGENT_ROLES.includes(role) && object(input), 'Invalid role invocation');
    const profile = this.roles[role]?.profile ?? this.profile;
    const model = this.roles[role]?.model ?? this.model;
    const prompt = readFileSync(new URL(`../../agents/roles/${role}.v${ROLE_VERSIONS[role] ?? 1}.md`, import.meta.url), 'utf8');
    const body = JSON.stringify({ prompt_version: PROMPT_VERSIONS[role], instructions: prompt, context: context(input) }); boundedBytes(body, this.maxBytes);
    const args = [...(profile ? ['-p', profile] : []), 'chat', '--query-file', '-', '--oneshot', '--format', 'stream-json', '--toolsets', 'none', '--max-turns', '1', '--ignore-rules', ...(model ? ['--model', model] : [])];
    const result = await this.runner(this.command, args, { input: body, signal, timeoutMs: this.timeoutMs, maxBytes: this.maxBytes });
    assert(result.code === 0, 'Hermes role failed'); boundedBytes(result.stdout, this.maxBytes);
    let records, output;
    try { records = result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line)); } catch { throw new ProviderError('Invalid Hermes role stream'); }
    assert(records.every(object) && records.filter(e => e.type === 'result').length === 1 && !records.some(e => ['tool_use', 'tool_result'].includes(e.type)), 'Unexpected Hermes role events');
    const final = records.at(-1);
    assert(final.type === 'result' && final.exit_code === 0 && !final.error, 'Incomplete Hermes role result');
    const usage = object(final.tokens) && Object.values(final.tokens).every(n => Number.isFinite(n) && n >= 0) ? { tokens: final.tokens } : null;
    const metadata = { usage, model: records.find(e => e.type === 'system' && typeof e.model === 'string')?.model ?? model ?? null, profile: profile ?? null, session_id: typeof final.session_id === 'string' ? final.session_id : null, prompt_version: PROMPT_VERSIONS[role], simulated: false };
    try {
      try { output = JSON.parse(final.text); } catch { throw new ProviderError('Invalid Hermes role JSON'); }
      validateAgentOutput(role, output, input);
    } catch (error) { Object.assign(error, metadata, { code: 'INVALID_AGENT_OUTPUT' }); throw error; }
    return { output, ...metadata };
  }
}

export class FixtureRoleRunner {
  async run({ role, input, signal }) {
    signal?.throwIfAborted();
    const fact_ids = (input.account?.facts ?? []).map(f => f.id);
    const scenario = input.scenario ?? scenarios(input)[0];
    const fullScenario = scenarios(input).find(s => s.id === scenario?.id) ?? scenario;
    const industryLabel = input.industry?.label ?? input.release?.industry_packs?.[input.account?.industry_id]?.label ?? '업무';
    const scenarioTitle = fullScenario?.title ?? '업무 흐름';
    const pain = fullScenario?.pain ?? '업무 진행과 다음 행동을 확인할 필요가 있을 수 있습니다.';
    const focusCard=input.message_cards?.find(card=>card.area===fullScenario?.pain_area);
    const actionable = events(input).filter(e => ['email.received', 'email.replied', 'email.clicked', 'link.clicked', 'interested', 'consultation_booked', 'consultation_completed', 'won'].includes(e.type));
    const variant = input.variants?.[0];
    const outputs = {
      research: { recommendation: fact_ids.length ? 'proceed' : 'hold', reason: '제공된 근거를 기준으로 검토했습니다.', pain_points: fact_ids.length ? [{ id: 'workflow-followup', title: `${scenarioTitle} 적합성 확인`, hypothesis: `합성 검토 가설 (${industryLabel}): ${pain}`, fact_ids }] : [], evidence_gaps: fact_ids.length ? [] : ['회사 사실 근거가 필요합니다.'] },
      strategy: { scenario_id: scenario?.id, selected_pain_ids: (input.research?.pain_points ?? []).map(p => p.id), rationale: '승인된 업종 시나리오와 확인된 근거를 연결합니다.', fact_ids },
      proposal: { headline: `${scenarioTitle} 검토 제안`.slice(0, 80), context: `합성 예시: ${industryLabel} 분야의 승인 시나리오인 ‘${scenarioTitle}’의 적용 가능성을 검토합니다. ${focusCard?`확인 질문: ${focusCard.question}`:`검토 가설: ${pain}`} 실제 회사의 문제로 단정하지 않으며 업무 담당자의 확인이 필요합니다.`.slice(0, 320), call_to_action: '현재 업무 흐름에 맞는지 검토해 보시겠습니까?', scenario_id: scenario?.id, fact_ids: fact_ids.slice(0, 4) },
      review: { verdict: 'pass', issues: [], repair_instructions: '' },
      outreach: { subject: `${scenarioTitle} 검토 제안`.slice(0, 180), opening: `합성 안내 초안: ${industryLabel} 분야의 ‘${scenarioTitle}’ 시나리오가 담당 업무에 적합한지 확인하기 위한 자료입니다. 실제 도입 효과나 현재 문제를 단정하지 않습니다.`, call_to_action: '담당 업무와 관련이 있는지 확인해 주시겠습니까?', followup_subject: `${scenarioTitle} 추가 검토 안내`.slice(0, 180), followup_opening: `합성 후속 초안: ‘${scenarioTitle}’ 검토 자료에 관해 추가 설명이 필요하시면 알려 주세요.` },
      feedback: variant && actionable.length ? { decision: 'experiment', variant_id: variant.id, reason: '제공된 반응 근거를 바탕으로 승인된 변형의 제한 실험을 제안합니다. 성과 향상으로 단정하거나 배포하지 않습니다.', event_ids: actionable.map(e => e.id) } : { decision: 'keep', variant_id: null, reason: '추가 근거가 확보될 때까지 현재 구성을 유지합니다.', event_ids: events(input).map(e => e.id) },
    };
    if (role === 'lead_assessment') {
      const allowed = approvedFeatures(input);
      outputs.lead_assessment = {
        classification: input.taxonomy ? classifyFromSource(input.account ?? {}, input.taxonomy) : { industry_id: 'unclassified', confidence: 0, reason: '분류 근거가 부족하여 추가 조사가 필요합니다.', fact_ids: [] },
        signals: Object.fromEntries(criteria.map(criterion => {
          const matches = (input.account?.facts ?? []).filter(f => f.criterion === criterion && Number.isInteger(f.value) && f.value >= 0 && f.value <= 5 && (f.synthetic === true || f.source || f.source_url || f.source_ref));
          const f = matches.length === 1 ? matches[0] : null;
          const feature_ids = (f?.feature_ids ?? []).filter(id => allowed.has(id));
          const supported = f && (criterion !== 'service_fit' || feature_ids.length > 0);
          return [criterion, supported ? { value: f.value, reason: '제공된 명시적 관측 등급을 사용했습니다. 구매 의향을 의미하지 않습니다.', fact_ids: [f.id], feature_ids } : { value: null, reason: '충분하고 일관된 관측 근거가 없어 추가 조사가 필요합니다.', fact_ids: [], feature_ids: [] }];
        })),
      };
    }
    if (role === 'category_brainstorm') {
      const industry_id = categoryId(input), observed = observationFacts(input);
      const allowed = approvedFeatures(input);
      const available = categoryScenarios(input).filter(s => (s.feature_ids ?? []).some(id => allowed.has(id)));
      // Scenarios are priors, not evidence that any company experiences this pain.
      outputs.category_brainstorm = { industry_id, summary: observed.length ? '관측 자료와 승인 시나리오를 바탕으로 검증할 업종 가설입니다.' : '회사 관측 근거가 부족합니다. 업종 가설은 추가 조사가 필요합니다.', pain_points: available.slice(0, 20).map((s, i) => ({
        id: `category-${s.id}`, title: s.title ?? '업무 흐름 검증', actor: '해당 업무 담당자', workflow: s.title ?? '담당 업무 흐름', trigger: '해당 업무의 진행 상태를 확인할 때', hypothesis: `검증 전 업종 가설: ${s.pain ?? '담당자 간 업무 상태 확인이 필요할 수 있습니다.'}`, observable_signals: ['업무 인계 기록과 후속 처리 방식을 확인합니다.'], impact_hypothesis: '업무 누락이나 반복 확인이 발생하는지 검증할 필요가 있습니다.', feature_ids: (s.feature_ids ?? []).filter(id => allowed.has(id)), scenario_ids: [s.id], supporting_fact_ids: [], evidence_level: 'hypothesis', confidence: 'low', validation_questions: ['실제 업무에서 반복 확인이나 누락이 발생합니까?'], disconfirming_signals: ['기존 업무 체계가 후속 처리와 상태 확인을 충분히 지원합니다.'], priority: Math.min(i + 1, 5),
      })) };
      if (Array.isArray(input.category_research?.seed_hypotheses) && input.category_research.seed_hypotheses.length) {
        outputs.category_brainstorm.pain_points = input.category_research.seed_hypotheses.slice(0, 8).map((seed, i) => ({
          id: `category-${industry_id}-${i + 1}`, title: seed.title, actor: seed.actor, workflow: seed.workflow, trigger: seed.trigger,
          hypothesis: `검증 전 업종 가설: ${seed.hypothesis}`, observable_signals: seed.observable_signals,
          impact_hypothesis: seed.impact_hypothesis,
          // A seed describes a workflow hypothesis; it does not prove product fit.
          feature_ids: [], scenario_ids: [], supporting_fact_ids: [], evidence_level: 'hypothesis', confidence: 'low',
          validation_questions: seed.validation_questions, disconfirming_signals: seed.disconfirming_signals, priority: seed.priority,
        }));
      }
      if(Array.isArray(input.message_cards))outputs.category_brainstorm.pain_points=input.message_cards.map((card,i)=>({
        id:card.id,title:card.title,actor:'해당 업무 담당자',workflow:card.title,trigger:'해당 고객 접점의 다음 상태를 확인할 때',hypothesis:card.hypothesis,
        observable_signals:[card.validation_question],impact_hypothesis:'해당 업무의 실제 영향은 고객사 자료로 확인해야 합니다.',
        feature_ids:[],scenario_ids:[],supporting_fact_ids:[],evidence_level:'hypothesis',confidence:'low',
        validation_questions:[card.validation_question],disconfirming_signals:[card.disconfirming_signal],priority:i+1,
      }));
    }
    if (role === 'review') {
      try { validateAgentOutput('proposal', input.plan, input); }
      catch { outputs.review = { verdict: 'hold', issues: [{ field: 'context', reason: '제안의 형식과 근거를 확인할 수 없습니다.' }], repair_instructions: '승인된 시나리오와 회사 근거로 제안을 다시 작성해 주세요.' }; }
      if (input.outreach !== undefined) {
        try { validateAgentOutput('outreach', input.outreach, input); }
        catch { outputs.review = { verdict: outputs.review.verdict === 'hold' ? 'hold' : 'repair', issues: [...outputs.review.issues, { field: 'outreach', reason: '안내 초안의 형식과 근거를 다시 확인해야 합니다.' }], repair_instructions: '제안과 승인된 시나리오에 맞춰 안내 초안을 다시 작성해 주세요.' }; }
      }
    }
    const output = validateAgentOutput(role, outputs[role], input);
    return { output, usage: null, model: 'fixture', profile: null, session_id: null, prompt_version: PROMPT_VERSIONS[role], simulated: true };
  }
}
