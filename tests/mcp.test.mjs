import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import { parse as parseYaml } from 'yaml';
import { reconcileJobs } from '../packages/core/store.mjs';
import { loadMaster } from '../packages/master/index.mjs';
import { createMcpServer, PROTOCOL_VERSIONS } from '../packages/mcp/protocol.mjs';
import { TOOL_NAMES, hermesToolName } from '../packages/mcp/tools.mjs';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import { HermesSync, BOOKLET_SKILLS, agentSchedules, mcpServerConfig, mcpServerBlock } from '../integrations/hermes/sync.mjs';
import { now, researchFacts, passLenses, emailDraft, seedBooklet } from './helpers/booklet-fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const rows = async (db, sql, args = []) => (await db.query(sql, args)).rows;
// A minimal MCP client over handle(): initialize once, then call tools by name.
async function connect(server) {
  let id = 0;
  const request = (method, params) => server.handle({ jsonrpc: '2.0', id: ++id, method, params });
  const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const tool = async (name, args = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    assert.ok(response.result, JSON.stringify(response.error));
    const value = JSON.parse(response.result.content[0].text);
    assert.equal(Boolean(response.result.isError), Boolean(value.error));
    return value;
  };
  return { init, request, tool };
}
async function calServer(ctx, { clock = () => now, env = ctx.env } = {}) {
  return createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env, clock, prepOptions: { renderer: ctx.renderer, catalogueRenderer: ctx.catalogueRenderer } });
}

test('initialize negotiates the protocol version and declares tools only', async () => {
  const server = createMcpServer({ name: 'test-server', version: '1.0.0', tools: [{ name: 'echo', title: 'Echo', description: 'echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, additionalProperties: false }, handler: async ({ text }) => ({ text }) }] });
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).error.code, -32002);
  const init = await server.handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  assert.deepEqual(init.result.serverInfo, { name: 'test-server', version: '1.0.0' });
  const future = await server.handle({ jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2099-01-01', capabilities: {} } });
  assert.equal(future.result.protocolVersion, PROTOCOL_VERSIONS[0]);
  assert.deepEqual((await server.handle({ jsonrpc: '2.0', id: 4, method: 'ping' })).result, {});
  for (const method of ['resources/list', 'prompts/list', 'sampling/createMessage', 'completion/complete']) assert.equal((await server.handle({ jsonrpc: '2.0', id: 5, method })).error.code, -32601, method);
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'missing', arguments: {} } })).error.code, -32602);
  const invalid = await server.handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'echo', arguments: { text: 1, other: true } } });
  assert.equal(invalid.result.isError, true);
  assert.equal(JSON.parse(invalid.result.content[0].text).error.code, 'INVALID_ARGUMENTS');

  // Over stdio: one JSON message per line; a broken line gets a parse error.
  const input = new PassThrough(), output = new PassThrough();
  const served = server.serve({ input, output });
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {} } })}\n`);
  input.write('{not json}\n');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'echo', arguments: { text: '안녕하세요' } } })}\n`);
  input.end();
  await served;
  const responses = output.read().toString().trim().split('\n').map(line => JSON.parse(line));
  assert.equal(responses.find(item => item.id === 10).result.protocolVersion, '2024-11-05');
  assert.equal(responses.find(item => item.id === null).error.code, -32700);
  assert.deepEqual(JSON.parse(responses.find(item => item.id === 11).result.content[0].text), { text: '안녕하세요' });
});

test('the CAL server lists thirteen tools and none that send or change policy', async t => {
  const ctx = await seedBooklet(t);
  const { init, request } = await connect(await calServer(ctx));
  assert.match(init.result.instructions, /처리권/);
  const { tools } = (await request('tools/list')).result;
  assert.deepEqual(tools.map(tool => tool.name), [...TOOL_NAMES]);
  assert.equal(tools.length, 13);
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
    assert.ok(tool.description.length > 20, tool.name);
  }
  assert.deepEqual(tools.filter(tool => tool.annotations.readOnlyHint).map(tool => tool.name), ['get_account', 'get_master', 'status']);
  assert.ok(!tools.some(tool => /send|dispatch|deliver|limit|unsuppress|suppress|resume|pause|approve|delete|master_(?:write|update|edit)/.test(tool.name)));
  assert.equal(hermesToolName('next_work'), 'mcp_cal_next_work');
  // Outside fixture mode the server needs the production role and an enabled campaign.
  const production = { ...structuredClone(ctx.config), mode: 'dry_run', enabled: true, budgets: { ...ctx.config.budgets, hermes_stage_reservation: 0.02 } };
  await assert.rejects(createCalMcpServer({ db: ctx.db, config: production, dataDir: ctx.dataDir, env: {} }), { code: 'WORKER_ROLE_REQUIRED' });
});

test('tools reject schema violations, forged claims, expired leases and replaced claims', async t => {
  const ctx = await seedBooklet(t);
  await ctx.service.drain({ send: false });
  const { tool } = await connect(await calServer(ctx));
  const work = await tool('next_work', { stage: 'research' });
  const claim = work.claims[0].claim_id;
  assert.equal((await tool('record_facts', { facts: researchFacts })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tool('record_facts', { claim_id: claim, facts: [{ ...researchFacts[0], synthetic: true }] })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tool('next_work', { stage: 'publish' })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tool('record_facts', { claim_id: 'claim-00000000-0000-4000-8000-000000000000', facts: researchFacts })).error.code, 'CLAIM_INVALID');
  assert.equal((await tool('classify', { claim_id: claim })).error.code, 'CLAIM_STAGE_MISMATCH');
  const invalid = await tool('record_facts', { claim_id: claim, facts: [{ ...researchFacts[1], value: '서른두 곳' }] });
  assert.equal(invalid.error.code, 'INVALID_FACTS');
  assert.ok(invalid.error.details.some(item => item.path.endsWith('.value')));

  const later = new Date(now.getTime() + 3 * 3600000);
  const expired = await connect(await calServer(ctx, { clock: () => later }));
  assert.equal((await expired.tool('record_facts', { claim_id: claim, facts: researchFacts })).error.code, 'CLAIM_INVALID');
  await reconcileJobs(ctx.db, later);
  const replacement = await expired.tool('next_work', { stage: 'research' });
  assert.notEqual(replacement.claims[0].claim_id, claim);
  assert.equal((await expired.tool('record_facts', { claim_id: claim, facts: researchFacts })).error.code, 'CLAIM_INVALID', 'a replaced claim no longer writes');
  assert.equal((await expired.tool('record_facts', { claim_id: replacement.claims[0].claim_id, facts: researchFacts, final: true })).next_stage, 'classify');
});

test('next_work refuses a claim when the stage budget is exhausted', async t => {
  const ctx = await seedBooklet(t, { reservation: 0.3 });
  await ctx.service.drain({ send: false });
  const { tool } = await connect(await calServer(ctx));
  const { claims: [claim] } = await tool('next_work', { stage: 'research' });
  const done = await tool('record_facts', { claim_id: claim.claim_id, facts: researchFacts, final: true });
  assert.deepEqual([done.next_claim, done.budget_exhausted], [null, true]);
  const refused = await tool('next_work', { stage: 'classify' });
  assert.equal(refused.error.code, 'BUDGET_EXHAUSTED');
  assert.equal((await rows(ctx.db, "SELECT status FROM jobs WHERE stage='classify'"))[0].status, 'queued');
});

test('tool calls alone take a company from research to mark_ready', async t => {
  const ctx = await seedBooklet(t);
  await ctx.service.drain({ send: false });
  const { tool } = await connect(await calServer(ctx));
  const master = await tool('get_master', { section: 'cards' });
  assert.equal(master.cards.length, 9);
  assert.match(master.content_hash, /^[a-f0-9]{64}$/);

  const { claims: [research] } = await tool('next_work', { stage: 'research', limit: 2 });
  const account = await tool('get_account', { claim_id: research.claim_id });
  assert.deepEqual([account.stage, account.account.name, account.facts], ['research', '소담커피', []]);
  await tool('record_facts', { claim_id: research.claim_id, facts: researchFacts.slice(0, 1) });
  const researched = await tool('record_facts', { claim_id: research.claim_id, facts: researchFacts.slice(1), final: true });
  assert.equal(researched.next_claim.stage, 'classify');
  // A research run hands classification over without taking the Orchard stage.
  const classified = await tool('classify', { claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage', claim_next: false });
  assert.deepEqual([classified.segment.size_band, classified.next_stage, classified.next_claim], ['S2', 'orchard_analysis', null]);

  const { claims: [orchard] } = await tool('next_work', { stage: 'orchard_analysis' });
  const planned = await tool('run_orchard', { claim_id: orchard.claim_id });
  assert.equal(planned.booklet_plan.hero_card_id, 'B3');
  assert.equal(planned.draft.ir.cards.hero, 'B3');
  const rebroken = structuredClone(planned.draft.ir);
  rebroken.pages[0].headline = ['신메뉴 기준은 한 번 배포하고, 연락은', '미적용 매장에만 합니다.'];
  const locked = structuredClone(planned.draft.ir);
  locked.pages[2].roles[0].change = '본사가 모든 매장에 전화합니다.';
  const refused = await tool('save_booklet_ir', { claim_id: planned.next_claim.claim_id, ir: locked });
  assert.equal(refused.error.code, 'BOOKLET_IR_INVALID');
  assert.ok(refused.error.details.some(item => item.code === 'IR_FIELD_LOCKED'));
  const saved = await tool('save_booklet_ir', { claim_id: planned.next_claim.claim_id, ir: rebroken });
  assert.equal(saved.booklet_version, 1);
  const rendered = await tool('render_booklet', { claim_id: saved.next_claim.claim_id, claim_next: false });
  assert.deepEqual([rendered.layout.passed, rendered.pages.length, rendered.next_claim], [true, 6, null]);

  const { claims: [review] } = await tool('next_work', { stage: 'review' });
  const reviewed = await tool('record_review', { claim_id: review.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  const outreach = reviewed.next_claim.claim_id;
  const email = await tool('save_email_draft', { claim_id: outreach, draft: emailDraft });
  assert.equal(email.email_draft.opening, planned.booklet_plan.email_hook.text);
  const ready = await tool('mark_ready', { claim_id: outreach });
  assert.deepEqual([ready.next_stage, ready.next_claim], ['publish', null]);

  const status = await tool('status');
  assert.deepEqual(status.hero_cards, [{ card_id: 'B3', status: 'queued', count: 1 }]);
  assert.ok(status.stages.some(item => item.stage === 'publish' && item.executor === 'worker' && item.status === 'queued'));
  const drained = await ctx.service.drain({ send: false });
  assert.deepEqual(drained.calls.slice(-drained.completed).map(call => call.stage), ['publish', 'outbox']);
  assert.equal((await rows(ctx.db, 'SELECT * FROM outbound_messages')).length, 1);
  assert.equal((await rows(ctx.db, 'SELECT * FROM booklet_versions')).length, 1);
});

test('improvement proposals only reach the inbox', async t => {
  const ctx = await seedBooklet(t);
  const before = (await loadMaster()).content_hash;
  const { tool } = await connect(await calServer(ctx));
  const proposal = { source: 'campaign-learn', card_id: 'B3', segment: { industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters', size_band: 'S2' }, proposal: { summary: 'B3 장면의 SV 인원 표현을 규모별로 나눈다', change: '20~49개점 본사의 장면에서 SV 인원을 2명으로 둔다.', reason: '검토에서 인원이 과하다는 지적이 두 번 나왔다.' }, evidence: [{ kind: 'review', ref: 'booklet_reviews:member-1:1', note: '고객 관점 수정 지시' }] };
  const recorded = await tool('propose_improvement', proposal);
  assert.equal(recorded.status, 'open');
  assert.equal((await tool('propose_improvement', { ...proposal, card_id: 'Z9' })).error.code, 'UNKNOWN_CARD');
  assert.equal((await tool('propose_improvement', { ...proposal, evidence: [] })).error.code, 'INVALID_ARGUMENTS');
  const stored = await rows(ctx.db, 'SELECT * FROM improvement_proposals');
  assert.deepEqual(stored.map(item => [item.source, item.card_id, item.status]), [['campaign-learn', 'B3', 'open']]);
  assert.equal((await tool('status')).open_proposals, 1);
  assert.equal((await loadMaster()).content_hash, before, 'master content is unchanged');
});

test('Skills declare frontmatter, name only CAL tools and avoid forbidden tools', async () => {
  const required = {
    'prospect-research': ['next_work', 'get_account', 'record_facts'],
    'opportunity-match': ['get_account', 'get_master', 'classify'],
    'brand-kit': ['get_account', 'record_facts'],
    'booklet-build': ['next_work', 'get_account', 'run_orchard', 'save_booklet_ir', 'render_booklet'],
    'booklet-review': ['next_work', 'get_account', 'record_review'],
    'outreach-plan': ['next_work', 'get_account', 'save_email_draft', 'mark_ready'],
    'reply-triage': ['status'],
    'campaign-learn': ['status', 'propose_improvement'],
  };
  assert.deepEqual([...BOOKLET_SKILLS].sort(), Object.keys(required).sort());
  const allowed = new Set(TOOL_NAMES.map(hermesToolName));
  for (const name of BOOKLET_SKILLS) {
    const text = await fs.readFile(path.join(root, 'integrations/hermes/skills', name, 'SKILL.md'), 'utf8');
    const [, front, body] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
    assert.ok(front, `${name} has frontmatter`);
    const meta = parseYaml(front);
    assert.equal(meta.name, name);
    assert.match(meta.name, /^[a-z][a-z0-9_-]*$/);
    assert.ok(meta.description.length <= 60, `${name} description is short`);
    assert.match(String(meta.version), /^0\.7\.\d+$/);
    assert.ok(meta.metadata.hermes.tags.includes('client-acquisition'), name);
    assert.match(body, /cal-owned:client-acquisition-loop/);
    for (const heading of ['목적', '입력', '사용하는 도구', '순서', '출력', '근거 규칙', '보류와 오류', '비용과 작업 한도', '검토 기준', '예시']) assert.match(body, new RegExp(`^## ${heading}`, 'm'), `${name} ${heading}`);
    const mentioned = new Set(body.match(/mcp_cal_[a-z_]+/g) ?? []);
    for (const tool of mentioned) assert.ok(allowed.has(tool), `${name} names unknown tool ${tool}`);
    for (const tool of required[name]) assert.ok(mentioned.has(hermesToolName(tool)), `${name} uses ${tool}`);
    assert.doesNotMatch(body, /\b(?:terminal|execute_code|write_file|patch|send_message|cronjob|delegate_task\s*\(\s*[^)]*terminal)\b/, name);
    assert.doesNotMatch(body, /master\/[\w/-]+\.ya?ml/, `${name} does not point at master files`);
  }
});

test('Hermes sync installs the Skills, checks the MCP block and registers agent crons', async t => {
  const campaign = JSON.parse(await fs.readFile(path.join(root, 'config/campaign.example.json'), 'utf8'));
  campaign.monthly_research = { ...campaign.monthly_research, enabled: false };
  assert.deepEqual(agentSchedules(campaign), [], 'category-v1 campaigns keep the no-agent schedules only');
  Object.assign(campaign.releases, { proposal_format: 'booklet-v1', summary_total_pages: 6 });
  campaign.agents = { ...campaign.agents, executor: 'hermes_mcp', companies_per_run: 2 };
  campaign.budgets.hermes_stage_reservation = 0.02;
  const agents = agentSchedules(campaign);
  assert.deepEqual(agents.map(spec => spec.key), ['booklet-research', 'booklet-build', 'booklet-review', 'booklet-outreach', 'reply-triage', 'campaign-learn']);
  assert.deepEqual(agents[0].skills, ['prospect-research', 'brand-kit', 'opportunity-match']);
  assert.ok(agents.every(spec => spec.prompt.includes('mcp_cal_')));
  assert.match(agents[0].prompt, /2곳/);
  assert.equal(agents.at(-1).schedule, '30 18 * * 5');

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hermes booklet ')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'profile');
  await fs.mkdir(path.join(home, 'cron'), { recursive: true });
  await fs.writeFile(path.join(dir, 'campaign.json'), JSON.stringify(campaign));
  await fs.writeFile(path.join(home, 'config.yaml'), 'model: user-existing-model');
  const jobs = [], calls = [];
  const store = () => fs.writeFile(path.join(home, 'cron', 'jobs.json'), JSON.stringify({ jobs }));
  await store();
  const config = { deployment_role: 'mac_mini_production_worker', hermes: { binary: path.resolve('hermes'), required_version: 'Hermes fixture', profile_name: 'client-acquisition' }, dependencies: { node_binary: '/node' }, paths: { campaign_config: 'campaign.json' } };
  const desired = mcpServerConfig({ node: '/node', root: dir, config: path.join(dir, 'campaign.json'), secrets: path.join(dir, 'secrets', 'runtime.env') });
  let mcpServers = { cal: { ...desired, args: ['old-server.mjs'] } };
  const runner = async (_binary, args) => {
    calls.push(args);
    if (args[0] === '--version') return 'Hermes fixture';
    if (args[0] === 'profile') return `Profile: client-acquisition\nPath: ${home}`;
    if (args[2] === 'config' && args[4] === 'timezone') return JSON.stringify('Asia/Seoul');
    if (args[2] === 'config' && args[4] === 'mcp_servers') return JSON.stringify(mcpServers);
    if (args[3] === 'create' && args.includes('--help')) return '--name NAME --deliver TARGET --skill SKILL --script FILE --no-agent --paused';
    if (args[3] === 'create') { jobs.push({ id: `job${jobs.length}`, name: args[args.indexOf('--name') + 1], script: args.includes('--script') ? args[args.indexOf('--script') + 1] : null, enabled: false }); await store(); }
    return '';
  };
  const sync = new HermesSync({ root: dir, hostConfig: '/host config.json', platform: 'darwin', arch: 'arm64', runner, config });
  const mismatch = await sync.sync().then(() => null, error => error);
  assert.match(mismatch.message, /mcp_servers:/);
  assert.match(mismatch.message, /mcp-server\.mjs/);
  assert.match(mismatch.message, /enabled: false/);
  assert.equal(jobs.length, 0, 'nothing is scheduled before the MCP block matches');
  assert.equal(await fs.readFile(path.join(home, 'config.yaml'), 'utf8'), 'model: user-existing-model', 'the Hermes config is never edited');

  mcpServers = { other: { command: '/usr/bin/other' }, cal: desired };
  const first = await sync.sync();
  const second = await sync.sync();
  assert.deepEqual(first, second);
  assert.equal(jobs.length, 12, 'six script schedules and six agent schedules, created once');
  const agentCreates = calls.filter(args => args[3] === 'create' && !args.includes('--help') && args.includes('--skill'));
  assert.equal(agentCreates.length, 6);
  const research = agentCreates.find(args => args.includes('client-acquisition:booklet-research'));
  assert.deepEqual(research.slice(0, 6), ['-p', 'client-acquisition', 'cron', 'create', agents[0].schedule, agents[0].prompt]);
  assert.deepEqual(research.filter((arg, index) => research[index - 1] === '--skill'), ['prospect-research', 'brand-kit', 'opportunity-match']);
  for (const flag of ['--paused', '--deliver', '--name']) assert.ok(research.includes(flag), flag);
  assert.ok(!agentCreates.some(args => args.includes('--no-agent') || args.includes('--script')));
  for (const name of BOOKLET_SKILLS) assert.match(await fs.readFile(path.join(home, 'skills', name, 'SKILL.md'), 'utf8'), /cal-owned:client-acquisition-loop/);
  assert.match(mcpServerBlock(desired), /tools:\n\s+include:/);

  // A changed agent schedule is not rewritten silently.
  campaign.agents.companies_per_run = 3;
  await fs.writeFile(path.join(dir, 'campaign.json'), JSON.stringify(campaign));
  await assert.rejects(sync.sync(), /booklet-research.*cron remove/);
  assert.ok(!calls.some(args => args.includes('remove') || args.includes('resume')));
});
