// Integration check for v0.7 (plan 6.7): one fictional cafe headquarters goes from enrich
// to a sent booklet. Hermes is replaced by direct MCP tool calls, OpenAI by the fixture
// Orchard plan and the mail provider by a stand-in, so no external call is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../apps/portal/app.mjs';
import { HERMES_STAGES } from '../packages/core/store.mjs';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import { now, researchFacts, passLenses, emailDraft, seedBooklet, fakeProvider, connectMcp } from './helpers/booklet-fixture.mjs';

const rows = async (db, sql, args = []) => (await db.query(sql, args)).rows;
const BROWSER = '/opt/configured-browser/chromium';
// Both renderers must launch the browser the environment names.
function calServer(ctx, browsers) {
  const recorded = render => async args => { browsers.push(args.browserExecutable); return render(args); };
  return createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: { ...ctx.env, CAL_BROWSER_EXECUTABLE: BROWSER }, clock: () => now, prepOptions: { renderer: recorded(ctx.renderer), catalogueRenderer: recorded(ctx.catalogueRenderer) } });
}
async function portal(t, service) {
  const server = createApp({ service, mode: 'fixture' }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('a fictional cafe headquarters goes from enrich to a sent booklet through the MCP tools', async t => {
  const provider = fakeProvider();
  const ctx = await seedBooklet(t, { provider, configure: config => { config.delivery.initial_user_check_sends = 1; } });

  // The worker runs enrich and leaves the Hermes stages to MCP claims.
  await ctx.service.drain();
  assert.deepEqual(await rows(ctx.db, "SELECT stage,executor,status FROM jobs WHERE status<>'succeeded'"), [{ stage: 'research', executor: 'hermes', status: 'queued' }]);

  const browsers = [];
  const { tool } = await connectMcp(await calServer(ctx, browsers));
  const { claims: [research] } = await tool('next_work', { stage: 'research' });
  assert.equal(research.account.name, '소담커피');
  const researched = await tool('record_facts', { claim_id: research.claim_id, facts: researchFacts, final: true });
  const classified = await tool('classify', { claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  assert.deepEqual([classified.segment.entity_role, classified.segment.size_band], ['franchise_headquarters', 'S2']);

  // A paused campaign stops every tool until it resumes.
  await ctx.service.command('pause', { scope: ctx.config.campaign_id });
  assert.equal((await tool('run_orchard', { claim_id: classified.next_claim.claim_id })).error.code, 'PAUSED');
  await ctx.service.command('resume', { scope: ctx.config.campaign_id });
  const analyzed = await tool('run_orchard', { claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, 'B3');

  // Master content is locked: rewording a FAQ question is refused, the draft is saved as it is.
  const writeClaim = analyzed.next_claim.claim_id;
  const edited = structuredClone(analyzed.draft.ir);
  edited.pages[5].faq[0].q += ' 비용도 드나요?';
  const locked = await tool('save_booklet_ir', { claim_id: writeClaim, ir: edited });
  assert.equal(locked.error.code, 'BOOKLET_IR_INVALID');
  assert.ok(locked.error.details.some(item => item.code === 'IR_FIELD_LOCKED'));
  const saved = await tool('save_booklet_ir', { claim_id: writeClaim, ir: analyzed.draft.ir });
  const rendered = await tool('render_booklet', { claim_id: saved.next_claim.claim_id });
  assert.deepEqual([saved.booklet_version, rendered.layout.passed, rendered.pages.length], [1, true, 6]);
  assert.deepEqual(browsers, [BROWSER, BROWSER], 'the booklet and the catalogue use the configured browser');

  const reviewClaim = rendered.next_claim.claim_id;
  assert.deepEqual((await tool('get_account', { claim_id: reviewClaim })).booklet.review_criteria, { passed: true, problems: [] });
  assert.equal((await tool('record_review', { claim_id: reviewClaim, booklet_version: 2, verdict: 'pass', lenses: passLenses })).error.code, 'VERSION_CONFLICT');
  const reviewed = await tool('record_review', { claim_id: reviewClaim, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  assert.equal(reviewed.next_stage, 'outreach');

  const outreachClaim = reviewed.next_claim.claim_id;
  assert.equal((await tool('mark_ready', { claim_id: outreachClaim })).error.code, 'STAGE_ORDER');
  assert.equal((await tool('save_email_draft', { claim_id: outreachClaim, draft: { ...emailDraft, pilot_line: '자세한 내용은 https://sodam.example.com 에서 확인하세요.' } })).error.code, 'EMAIL_DRAFT_INVALID');
  await tool('save_email_draft', { claim_id: outreachClaim, draft: emailDraft });
  const ready = await tool('mark_ready', { claim_id: outreachClaim });
  assert.deepEqual([ready.next_stage, ready.next_claim], ['publish', null]);
  // Each Hermes stage reserved its claim budget once.
  assert.equal((await rows(ctx.db, "SELECT count(DISTINCT id)::integer n FROM budget_reservations WHERE id LIKE 'claim:%'"))[0].n, HERMES_STAGES.length);

  // The worker publishes the pack and queues the first message for the user check.
  await ctx.service.drain();
  const [message] = await rows(ctx.db, 'SELECT * FROM outbound_messages');
  assert.equal(message.status, 'awaiting_user_check');
  assert.equal(provider.sent.length, 0);
  const { messages: [waiting] } = await ctx.service.command('calibration-list');
  assert.equal(waiting.message_id, message.id);
  await ctx.service.command('calibration-approve', { message_id: message.id, note: '책자와 메일 확인' });
  await ctx.service.drain();
  assert.equal(provider.sent.length, 1);

  // Greeting, the plan's email hook, three summary lines, the pilot line, the call to
  // action, the pack link and the unsubscribe line.
  const lines = provider.sent[0].text.split('\n');
  assert.equal(provider.sent[0].subject, emailDraft.subject);
  assert.deepEqual(lines.slice(0, 7), ['소담커피 담당자님,', analyzed.booklet_plan.email_hook.text, ...emailDraft.summary, emailDraft.pilot_line, emailDraft.call_to_action]);
  assert.match(lines[7], /^http:\/\/127\.0\.0\.1:4318\/p\/[a-f0-9]{40}$/);
  assert.match(lines[8], /^수신거부: http:\/\/127\.0\.0\.1:4318\/u\//);
  assert.equal((await rows(ctx.db, 'SELECT status FROM members'))[0].status, 'sent');

  // The customer opens the pack and the demo, then replies; the user records the pilot.
  const base = await portal(t, ctx.service);
  const token = lines[7].split('/p/')[1];
  const landing = await (await fetch(`${base}/p/${token}`)).text();
  for (const link of ['/demo', '/files/booklet.pdf', '/catalogue']) assert.ok(landing.includes(link), link);
  assert.equal((await fetch(`${base}/p/${token}/demo`)).status, 200);
  const visit = await fetch(`${base}/p/${token}/events`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ event: 'demo_started', event_id: 'flow-demo-0001' }) });
  assert.equal(visit.status, 202);
  await ctx.service.ingestEvent({ provider_event_id: 'flow-reply-0001', type: 'email.received', data: { email_id: 'received-flow-0001', to: [`reply+${message.reply_token}@reply.example.invalid`], text: '관심 있습니다. 시연 일정을 알려 주세요.' } }, { provider: 'fixture' });
  await ctx.service.drain();
  assert.deepEqual((await rows(ctx.db, "SELECT touch,status FROM outbound_messages WHERE touch=2")).map(row => row.status), ['cancelled'], 'the reply stops the follow-up');
  await ctx.service.command('outcome', { account_id: message.account_id, batch_id: message.batch_id, status: 'pilot_agreed', event_id: 'flow-outcome-0001' });

  // campaign-learn reads the results through the status tool and files a proposal.
  const status = await tool('status');
  assert.deepEqual(status.metrics.by_card, [{ card_id: 'B3', prepared: 1, sent: 1, demo_visits: 1, replies: 1, demo_requests: 0, pilot_agreed: 1, interested: 1 }]);
  assert.ok(status.metrics.planned_features.length > 0 && status.metrics.planned_features.every(item => item.proposed === 1 && item.interested_replies === 1));
  assert.deepEqual(status.user_check, { limit: 1, waiting: 0, approved: 1, rejected: 0 });
  assert.equal(status.recent_replies[0].classification, 'interested');
  const proposal = await tool('propose_improvement', { source: 'campaign-learn', card_id: 'B3', proposal: { summary: 'B3 관찰 기록', change: '변경 없이 발송 20건까지 관찰한다.', reason: '발송 1건이라 판단하기 이르다.' }, evidence: [{ kind: 'metric', ref: 'metrics.by_card B3' }] });
  assert.equal(proposal.status, 'open');
});

test('a franchisee booklet passes review once Hermes grounds a page 2 scene in a fact', async t => {
  const ctx = await seedBooklet(t, { account: { id: 'fictional-sodam-yeonnam', name: '소담커피 연남점' } });
  await ctx.service.drain({ send: false });
  const { tool } = await connectMcp(await calServer(ctx, []));
  const { claims: [research] } = await tool('next_work', { stage: 'research' });
  const franchisee = { id: 'F1', kind: 'franchisee_of', value: '소담커피', text: '소담커피 가맹점이다.', source_url: 'https://sodam.example.com/stores', quote: '소담커피 연남점', collected_at: '2026-09-27T09:00:00+09:00' };
  const researched = await tool('record_facts', { claim_id: research.claim_id, facts: [franchisee], final: true });
  const classified = await tool('classify', { claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const analyzed = await tool('run_orchard', { claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, 'C1');
  // The C1 scene has no fact slot, so the draft misses the page 2 criterion.
  assert.deepEqual(analyzed.draft.review_criteria.problems.map(problem => problem.code), ['PAGE2_FACT']);

  // Hermes sends only the allowed changes; the app composes and checks the IR.
  const claim = analyzed.next_claim.claim_id;
  const scene = { target: 'pain.timeline.1.what', text: '소담커피 본사 멤버십에서 볼 수 있는 자료가 월간 매출 합계뿐이라 단골 감소를 확인하지 못합니다.', evidence_ids: ['F1'] };
  const unknown = await tool('save_booklet_ir', { claim_id: claim, changes: { scene_adjustments: [{ ...scene, evidence_ids: ['F9'] }] } });
  assert.equal(unknown.error.code, 'BOOKLET_IR_INVALID');
  assert.ok(unknown.error.details.some(item => item.code === 'ADJUSTMENT_EVIDENCE'));
  assert.equal((await tool('save_booklet_ir', { claim_id: claim, changes: { scene_adjustments: [{ ...scene, target: 'pain.cause' }] } })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tool('save_booklet_ir', { claim_id: claim, ir: analyzed.draft.ir, changes: {} })).error.code, 'INVALID_INPUT');
  const saved = await tool('save_booklet_ir', { claim_id: claim, changes: { scene_adjustments: [scene] } });
  assert.equal(saved.booklet_version, 1);
  const rendered = await tool('render_booklet', { claim_id: saved.next_claim.claim_id });
  const review = await tool('get_account', { claim_id: rendered.next_claim.claim_id });
  assert.equal(review.booklet.ir.pages[1].timeline[1].what, scene.text);
  assert.deepEqual(review.booklet.ir.facts.map(fact => fact.id), ['F1']);
  assert.deepEqual(review.booklet.review_criteria, { passed: true, problems: [] });
  const reviewed = await tool('record_review', { claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  assert.equal(reviewed.next_stage, 'outreach');
});

test('the fixture executor runs the whole flow in the worker with the real renderers', async t => {
  const provider = fakeProvider();
  const ctx = await seedBooklet(t, { executor: 'fixture', provider, realRender: true });
  await ctx.service.drain();
  assert.equal(provider.sent.length, 1);
  const [member] = await rows(ctx.db, 'SELECT status FROM members');
  assert.equal(member.status, 'sent');
  const [pack] = await rows(ctx.db, 'SELECT * FROM packs');
  assert.equal(pack.status, 'published');
  assert.deepEqual(pack.manifest.files.map(file => file.name).sort(), ['booklet-page-01.png', 'booklet-page-02.png', 'booklet-page-03.png', 'booklet-page-04.png', 'booklet-page-05.png', 'booklet-page-06.png', 'booklet.pdf', 'catalogue.html', 'catalogue.pdf', 'demo.html']);
  assert.deepEqual([pack.manifest.qa.layout_passed, pack.manifest.qa.pdf_pages, pack.manifest.hero_card_id], [true, 6, 'B3']);
  const pdf = await ctx.service.getArtifact(pack.token, 'booklet.pdf');
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  const [version] = await rows(ctx.db, 'SELECT render FROM booklet_versions');
  assert.equal(version.render.passed, true);
  assert.match(version.render.font.family, /Pretendard/);
});
