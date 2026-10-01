import test from 'node:test';
import assert from 'node:assert/strict';
import { claimJob, reconcileJobs, setPause } from '../packages/core/store.mjs';
import { classifySegment } from '../packages/prep/classify.mjs';
import { createPrepService } from '../packages/prep/service.mjs';
import { analyzeCustomer } from '../packages/orchard/index.mjs';
import { agentSchedules } from '../integrations/hermes/sync.mjs';
import { now, master, researchFacts, passLenses, emailDraft, seedBooklet, fakeRenderer } from './helpers/booklet-fixture.mjs';

const rows = async (db, sql, args = []) => (await db.query(sql, args)).rows;
const row = async (db, sql, args = []) => (await rows(db, sql, args))[0];
const fact = (id, kind, value, extra = {}) => ({ id, kind, ...(value === undefined ? {} : { value }), text: `${kind} ${value ?? ''}`.trim(), source_url: 'https://sodam.example.com/', quote: String(value ?? kind), collected_at: '2026-09-27T00:00:00Z', ...extra });
const classify = (facts, subsegmentId = null) => classifySegment({ master, industryId: 'cafe_restaurant', facts, subsegmentId });

test('T35: classify is independently recovered after research relinquishes its next claim', async t => {
  const ctx = await seedBooklet(t);
  const schedule = agentSchedules(ctx.config).find(item => item.key === 'booklet-research');
  assert.match(schedule.prompt, /classify 단계/);
  assert.match(schedule.prompt, /서로 다른 account\.id/);
  await ctx.service.drain({ send: false });
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
  const finished = await ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: researchFacts, final: true, claim_next: false });
  assert.equal(finished.next_stage, 'classify'); assert.equal(finished.next_claim, null);
  const { claims: [resumed] } = await ctx.prep.nextWork({ stage: 'classify' });
  assert.equal(resumed.member_id, claim.member_id);
  assert.equal((await ctx.prep.view({ claim_id: resumed.claim_id })).research_final, true);
  const classified = await ctx.prep.classify({ claim_id: resumed.claim_id, subsegment_id: 'coffee_beverage', claim_next: false });
  assert.equal(classified.next_stage, 'orchard_analysis'); assert.equal(classified.next_claim, null);
  assert.equal((await ctx.prep.nextWork({ stage: 'orchard_analysis' })).claims.length, 1);
});

test('T19/T20: a valid foreign campaign, mode or format claim cannot even renew a lease', async t => {
  const ctx = await seedBooklet(t);
  await ctx.service.drain({ send: false });
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
  const before = await row(ctx.db, 'SELECT owner,fence,lease_until FROM jobs WHERE owner=$1', [claim.claim_id]);
  for (const scope of [{ campaignId: 'another-campaign' }, { mode: 'live' }, { proposalFormat: 'booklet-6p' }]) {
    const server = createPrepService({ db: ctx.db, dataDir: ctx.dataDir, env: ctx.env, clock: () => now, ...scope });
    await assert.rejects(server.view({ claim_id: claim.claim_id }), { code: 'CLAIM_SCOPE_MISMATCH' });
    await assert.rejects(server.recordFacts({ claim_id: claim.claim_id, facts: researchFacts, final: true }), { code: 'CLAIM_SCOPE_MISMATCH' });
    assert.deepEqual(await row(ctx.db, 'SELECT owner,fence,lease_until FROM jobs WHERE owner=$1', [claim.claim_id]), before);
  }
  assert.equal((await row(ctx.db, 'SELECT research FROM members')).research, null);
});

for (const outcome of ['success', 'fence', 'error', 'pause']) {
  test(`T22/T23: a long renderer keeps and clears its lease timer (${outcome})`, async t => {
    const ctx = await seedBooklet(t);
    await ctx.service.drain({ send: false });
    const { claims: [research] } = await ctx.prep.nextWork({ stage: 'research' });
    const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts, final: true });
    const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
    const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
    const draft = await ctx.prep.draftIr({ claim_id: analyzed.next_claim.claim_id });
    const saved = await ctx.prep.saveBookletIr({ claim_id: analyzed.next_claim.claim_id, ir: draft.ir });
    const started = Date.now();
    const clock = () => new Date(now.getTime() + Date.now() - started);
    const config = structuredClone(ctx.config);
    config.runtime.hermes_claim_lease_seconds = 1;
    await ctx.db.query('UPDATE batches SET config=$2 WHERE id=$1', [ctx.batch.id, config]);
    const renders = [];
    const intervals = [], cleared = [];
    const set = globalThis.setInterval, clear = globalThis.clearInterval;
    t.mock.method(globalThis, 'setInterval', (callback, ms, ...args) => { const handle = set(callback, ms, ...args); intervals.push({ handle, ms }); return handle; });
    t.mock.method(globalThis, 'clearInterval', handle => { cleared.push(handle); return clear(handle); });
    const renderer = async args => {
      if (outcome === 'fence') await ctx.db.query('UPDATE jobs SET fence=fence+1 WHERE owner=$1', [saved.next_claim.claim_id]);
      if (outcome === 'pause') await setPause(ctx.db, ctx.config.campaign_id, true, 'fixture cancellation', clock());
      await new Promise(resolve => setTimeout(resolve, 1500));
      if (outcome === 'error') throw Object.assign(new Error('Fixture render failure'), { code: 'RENDER_TEST_FAILURE' });
      return fakeRenderer(renders)(args);
    };
    const prep = createPrepService({ db: ctx.db, dataDir: ctx.dataDir, env: ctx.env, clock, renderer, catalogueRenderer: ctx.catalogueRenderer });
    if (outcome !== 'success') {
      await assert.rejects(prep.renderBooklet({ claim_id: saved.next_claim.claim_id }), { code: { fence: 'CLAIM_INVALID', error: 'RENDER_TEST_FAILURE', pause: 'PAUSED' }[outcome] });
      assert.equal((await row(ctx.db, 'SELECT render FROM booklet_versions')).render, null);
      assert.equal((await row(ctx.db, "SELECT count(*)::integer n FROM jobs WHERE stage='review'")).n, 0);
    } else {
      const result = await prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
      assert.equal(result.layout.passed, true);
      assert.equal(result.next_claim.stage, 'review');
    }
    const owned = intervals.filter(item => item.ms <= 334);
    assert.equal(owned.length, 1);
    assert.ok(owned.every(item => cleared.includes(item.handle)), 'the tool owns and clears its heartbeat on every exit');
  });
}

test('T43: uncertain Orchard work is held, keeps reservations and cannot be blindly called again', async t => {
  let calls = 0;
  const ctx = await seedBooklet(t, { configure: config => { config.budgets.max_harness_customer_reservation = 0.02; }, orchard: { analyze: async ({ reserve }) => {
    calls++;
    await reserve();
    throw Object.assign(new Error('The paid request outcome is unknown'), { code: 'ORCHARD_CALL_UNRESOLVED' });
  } } });
  await ctx.service.drain({ send: false });
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
  const researched = await ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: researchFacts, final: true });
  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const result = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  assert.equal(result.held, true);
  assert.equal(result.code, 'ORCHARD_CALL_UNRESOLVED');
  await assert.rejects(ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id }), { code: 'CLAIM_INVALID' });
  assert.deepEqual((await ctx.prep.nextWork({ stage: 'orchard_analysis' })).claims, []);
  assert.equal(calls, 1);
  const reservations = await rows(ctx.db, "SELECT status FROM budget_reservations WHERE id LIKE 'orchard:%'");
  assert.equal(reservations.length, 3);
  assert.ok(reservations.every(item => item.status === 'reserved'));
  assert.equal((await row(ctx.db, 'SELECT count(*)::integer n FROM booklet_versions')).n, 0);
});

// Runs the Hermes stages through the preparation service up to the review claim.
async function toReview(ctx) {
  await ctx.service.drain({ send: false });
  const { claims: [research] } = await ctx.prep.nextWork({ stage: 'research' });
  const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts, final: true });
  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  const draft = await ctx.prep.draftIr({ claim_id: analyzed.next_claim.claim_id });
  const saved = await ctx.prep.saveBookletIr({ claim_id: analyzed.next_claim.claim_id, ir: draft.ir });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  return { analyzed, draft, saved, rendered };
}

test('roles come from disclosure and franchise facts', () => {
  const hq = classify([fact('F1', 'franchise_disclosure', '등록'), fact('F2', 'store_count', 32)]);
  assert.deepEqual(hq.segment, { industry_id: 'cafe_restaurant', subsegment_id: null, entity_role: 'franchise_headquarters', size_band: 'S2', store_count: 32 });
  assert.deepEqual(hq.evidence_ids, ['F1', 'F2']);
  assert.equal(hq.hold, null);
  const owner = classify([fact('F1', 'franchise_disclosure_absent', '미등록'), fact('F2', 'store_count', 2)]);
  assert.deepEqual([owner.segment.entity_role, owner.segment.size_band, owner.hold], ['independent_business', 'L1', null]);
  const franchisee = classify([fact('F1', 'franchisee_of', '소담커피'), fact('F2', 'franchise_disclosure_absent', '미등록'), fact('F3', 'store_count', 1)]);
  assert.deepEqual([franchisee.segment.entity_role, franchisee.segment.size_band], ['franchisee', 'L1']);
  assert.equal(classify([fact('F1', 'franchise_disclosure', '등록'), fact('F2', 'franchise_disclosure_absent', '미등록')]).hold.code, 'ROLE_CONFLICT');
  assert.equal(classify([fact('F1', 'store_count', 3)]).hold.code, 'ROLE_UNDETERMINED');
});

test('size bands follow the segment model boundaries', () => {
  const band = (count, role = 'franchise_disclosure') => classify([fact('F1', role, '확인'), fact('F2', 'store_count', count)]);
  const expected = { 4: null, 5: 'S1', 19: 'S1', 20: 'S2', 49: 'S2', 50: 'S3', 149: 'S3', 150: 'S4', 299: 'S4', 300: null };
  for (const [count, id] of Object.entries(expected)) {
    const result = band(Number(count));
    if (id) assert.deepEqual([result.segment.size_band, result.hold], [id, null], count);
    else assert.equal(result.hold?.code, 'SIZE_OUT_OF_RANGE', count);
  }
  assert.equal(band(3, 'franchise_disclosure_absent').segment.size_band, 'L1');
  assert.equal(band(4, 'franchise_disclosure_absent').hold.code, 'SIZE_OUT_OF_RANGE');
  // No store count, or two different counts on the same date, leave the band unknown.
  assert.deepEqual([classify([fact('F1', 'franchise_disclosure', '등록')]).segment.size_band, classify([fact('F1', 'franchise_disclosure', '등록')]).hold], ['U', null]);
  const conflicting = classify([fact('F1', 'franchise_disclosure', '등록'), fact('F2', 'store_count', 20, { as_of_date: '2026-09-01' }), fact('F3', 'store_count', 60, { as_of_date: '2026-09-01' })]);
  assert.equal(conflicting.segment.size_band, 'U');
  const latest = classify([fact('F1', 'franchise_disclosure', '등록'), fact('F2', 'store_count', 18, { as_of_date: '2026-01-01' }), fact('F3', 'store_count', 25, { as_of_date: '2026-09-01' })]);
  assert.deepEqual([latest.segment.size_band, latest.segment.store_count, latest.evidence_ids], ['S2', 25, ['F1', 'F3']]);
});

test('subsegments are checked against the allowlist', () => {
  const base = [fact('F1', 'franchise_disclosure', '등록'), fact('F2', 'store_count', 32)];
  assert.equal(classify(base, 'korean_food').segment.subsegment_id, 'general_restaurant');
  assert.equal(classify([...base, fact('F3', 'ftc_category', '커피')]).segment.subsegment_id, 'coffee_beverage');
  assert.equal(classify([...base, fact('F3', 'ftc_category', '기타 외식')]).segment.subsegment_id, null);
  assert.throws(() => classify(base, 'sushi_bar'), { code: 'INVALID_SUBSEGMENT' });
  assert.throws(() => classify([...base, fact('F3', 'ftc_category', '커피')], 'bakery_dessert'), { code: 'SUBSEGMENT_CONFLICT' });
  assert.throws(() => classifySegment({ master, industryId: 'unregistered_industry', facts: base }), { code: 'UNKNOWN_INDUSTRY' });
});

test('work contract 3 runs Hermes stages only through claims', async t => {
  const ctx = await seedBooklet(t);
  const first = await ctx.service.drain({ send: false });
  assert.deepEqual(first.calls.map(call => [call.stage, call.status]), [['enrich', 'succeeded']]);
  assert.deepEqual((await rows(ctx.db, 'SELECT stage,executor,status,contract_version FROM jobs ORDER BY created_at,id')).map(job => [job.stage, job.executor, job.status, job.contract_version]), [['enrich', 'worker', 'succeeded', '3'], ['research', 'hermes', 'queued', '3']]);
  assert.equal(await claimJob(ctx.db, 'another-worker', now), null, 'the worker never takes a Hermes stage');

  const work = await ctx.prep.nextWork({ stage: 'research' });
  assert.equal(work.claims.length, 1);
  const [research] = work.claims;
  assert.deepEqual([research.stage, research.account.name], ['research', '소담커피']);
  assert.match(research.claim_id, /^claim-/);
  const partial = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts.slice(0, 2) });
  assert.deepEqual([partial.completed, partial.total], [false, 2]);
  const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts.slice(2), final: true });
  assert.deepEqual([researched.completed, researched.next_stage, researched.next_claim.stage], [true, 'classify', 'classify']);

  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  assert.deepEqual(classified.segment, { industry_id: 'cafe_restaurant', subsegment_id: 'coffee_beverage', entity_role: 'franchise_headquarters', size_band: 'S2', store_count: 32 });
  const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, 'B3');
  assert.deepEqual(analyzed.booklet_plan.email_hook.evidence_ids, ['F3']);

  const writeClaim = analyzed.next_claim.claim_id;
  const draft = await ctx.prep.draftIr({ claim_id: writeClaim });
  assert.equal(draft.ir.cards.hero, 'B3');
  const edited = structuredClone(draft.ir);
  edited.pages[1].cause = '본사가 모든 매장을 매일 점검해야 합니다.';
  await assert.rejects(ctx.prep.saveBookletIr({ claim_id: writeClaim, ir: edited }), error => error.code === 'BOOKLET_IR_INVALID' && error.details.some(item => item.code === 'IR_FIELD_LOCKED'));
  const saved = await ctx.prep.saveBookletIr({ claim_id: writeClaim, ir: draft.ir });
  assert.equal(saved.booklet_version, 1);

  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  assert.deepEqual([rendered.booklet_version, rendered.layout.passed, rendered.pages.length, rendered.next_stage], [1, true, 6, 'review']);
  const reviewClaim = rendered.next_claim.claim_id;
  await assert.rejects(ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: 2, verdict: 'pass', lenses: passLenses }), { code: 'VERSION_CONFLICT' });
  await assert.rejects(ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: 1, verdict: 'pass', lenses: { ...passLenses, image: { verdict: 'repair', notes: ['3쪽 표가 작습니다.'] } } }), { code: 'INVALID_REVIEW' });
  const reviewed = await ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  assert.deepEqual([reviewed.iteration, reviewed.next_stage], [1, 'outreach']);

  const outreachClaim = reviewed.next_claim.claim_id;
  await assert.rejects(ctx.prep.markReady({ claim_id: outreachClaim }), { code: 'STAGE_ORDER' });
  await assert.rejects(ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: { ...emailDraft, pilot_line: '성과 보장 조건으로 시작합니다.' } }), error => error.code === 'EMAIL_DRAFT_INVALID' && error.details.some(item => item.code === 'GUARANTEE_CLAIM'));
  await assert.rejects(ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: { ...emailDraft, call_to_action: 'https://example.com 보기' } }), { code: 'EMAIL_DRAFT_INVALID' });
  const email = await ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: emailDraft });
  assert.equal(email.email_draft.opening, analyzed.booklet_plan.email_hook.text);
  assert.equal(email.email_draft.booklet_version, 1);
  const ready = await ctx.prep.markReady({ claim_id: outreachClaim });
  assert.deepEqual([ready.next_stage, ready.next_claim], ['publish', null]);
  assert.match(ready.pack_id, /^pack-/);

  const rest = await ctx.service.drain({ send: false });
  // drain() returns the service's recent call history; this run completed the last two.
  assert.deepEqual(rest.calls.slice(-rest.completed).map(call => [call.stage, call.status]), [['publish', 'succeeded'], ['outbox', 'succeeded']]);
  assert.deepEqual((await rows(ctx.db, 'SELECT stage FROM jobs ORDER BY created_at,id')).map(job => job.stage), ['enrich', 'research', 'classify', 'orchard_analysis', 'booklet_write', 'render', 'review', 'outreach', 'publish', 'outbox']);
  const message = await row(ctx.db, 'SELECT * FROM outbound_messages');
  assert.ok(message.payload.text.includes(analyzed.booklet_plan.email_hook.text), 'the email opens with the booklet plan hook');
  assert.ok(message.payload.text.includes(emailDraft.summary[0]));
  assert.equal(message.payload.subject, emailDraft.subject);
  const pack = await row(ctx.db, 'SELECT * FROM packs');
  assert.deepEqual([pack.scenario_id, pack.manifest.format, pack.manifest.booklet_version, pack.status], ['B3', 'booklet-v1', 1, 'published']);
  assert.deepEqual((await rows(ctx.db, 'SELECT name FROM artifacts ORDER BY name')).map(file => file.name), ['booklet-page-01.png', 'booklet-page-02.png', 'booklet-page-03.png', 'booklet-page-04.png', 'booklet-page-05.png', 'booklet-page-06.png', 'booklet.pdf', 'catalogue.html', 'catalogue.pdf', 'demo.html']);
  const member = await row(ctx.db, 'SELECT * FROM members');
  assert.deepEqual([member.status, member.booklet_plan.hero_card_id, member.segment.size_band, member.email_draft.booklet_version], ['ready', 'B3', 'S2', 1]);
});

test('claims reject forged, expired, replaced and wrong-stage use', async t => {
  const ctx = await seedBooklet(t);
  await ctx.service.drain({ send: false });
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
  await assert.rejects(ctx.prep.recordFacts({ claim_id: 'claim-00000000-0000-4000-8000-000000000000', facts: researchFacts }), { code: 'CLAIM_INVALID' });
  await assert.rejects(ctx.prep.classify({ claim_id: claim.claim_id }), { code: 'CLAIM_STAGE_MISMATCH' });
  await assert.rejects(ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: [{ ...researchFacts[0], source_url: 'not a url' }] }), error => error.code === 'INVALID_FACTS' && error.details.length > 0);
  await assert.rejects(ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: [{ ...researchFacts[0], id: 'W1' }] }), { code: 'INVALID_FACTS' });
  await assert.rejects(ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: [{ ...researchFacts[1], value: '서른두 곳' }] }), { code: 'INVALID_FACTS' });
  await assert.rejects(ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: [], final: true }), { code: 'INVALID_FACTS' });

  const later = new Date(now.getTime() + 3 * 3600000);
  const afterLease = createPrepService({ db: ctx.db, dataDir: ctx.dataDir, env: ctx.env, clock: () => later, renderer: ctx.renderer });
  await assert.rejects(afterLease.recordFacts({ claim_id: claim.claim_id, facts: researchFacts }), { code: 'CLAIM_INVALID' });
  await reconcileJobs(ctx.db, later);
  const replacement = await afterLease.nextWork({ stage: 'research' });
  assert.equal(replacement.claims.length, 1);
  assert.notEqual(replacement.claims[0].claim_id, claim.claim_id);
  await assert.rejects(afterLease.recordFacts({ claim_id: claim.claim_id, facts: researchFacts }), { code: 'CLAIM_INVALID' });

  await setPause(ctx.db, 'fixture-booklet', true, 'test', later);
  await assert.rejects(afterLease.recordFacts({ claim_id: replacement.claims[0].claim_id, facts: researchFacts }), { code: 'PAUSED' });
  await setPause(ctx.db, 'fixture-booklet', false, 'test', later);
  const done = await afterLease.recordFacts({ claim_id: replacement.claims[0].claim_id, facts: researchFacts, final: true });
  assert.equal(done.next_stage, 'classify');
});

test('Hermes claims reserve the stage budget and stop at the account limit', async t => {
  const ctx = await seedBooklet(t, { reservation: 0.3 });
  await ctx.service.drain({ send: false });
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'research' });
  const done = await ctx.prep.recordFacts({ claim_id: claim.claim_id, facts: researchFacts, final: true });
  assert.deepEqual([done.completed, done.next_claim, done.budget_exhausted], [true, null, true]);
  const retry = await ctx.prep.nextWork({ stage: 'classify' });
  assert.deepEqual([retry.claims, retry.budget_exhausted], [[], true]);
  const budgets = await rows(ctx.db, "SELECT scope,reserved_usd FROM budgets WHERE scope LIKE 'account:%'");
  assert.deepEqual(budgets.map(item => Number(item.reserved_usd)), [0.3]);
  assert.equal((await row(ctx.db, "SELECT status FROM jobs WHERE stage='classify'")).status, 'queued');
});

test('unclear segments, plan mismatches and review limits wait for user review', async t => {
  const unclear = await seedBooklet(t);
  await unclear.service.drain({ send: false });
  const { claims: [research] } = await unclear.prep.nextWork({ stage: 'research' });
  const researched = await unclear.prep.recordFacts({ claim_id: research.claim_id, facts: researchFacts.slice(1), final: true });
  const held = await unclear.prep.classify({ claim_id: researched.next_claim.claim_id });
  assert.deepEqual([held.held, held.code], [true, 'ROLE_UNDETERMINED']);
  assert.match((await row(unclear.db, 'SELECT status,reason FROM members')).reason, /^ROLE_UNDETERMINED/);
  assert.equal((await row(unclear.db, "SELECT status FROM jobs WHERE stage='classify'")).status, 'held');

  const mismatch = await seedBooklet(t, { orchard: { analyze: async args => { const result = await analyzeCustomer(args); return { ...result, plan: { ...result.plan, segment: { ...result.plan.segment, size_band: 'S3' } }, hold: { code: 'SEGMENT_MISMATCH', message: 'Orchard judged S3' } }; } } });
  await mismatch.service.drain({ send: false });
  const { claims: [first] } = await mismatch.prep.nextWork({ stage: 'research' });
  const facts = await mismatch.prep.recordFacts({ claim_id: first.claim_id, facts: researchFacts, final: true });
  const segment = await mismatch.prep.classify({ claim_id: facts.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
  const orchard = await mismatch.prep.runOrchard({ claim_id: segment.next_claim.claim_id });
  assert.deepEqual([orchard.held, orchard.code], [true, 'SEGMENT_MISMATCH']);
  assert.equal((await row(mismatch.db, 'SELECT booklet_plan FROM members')).booklet_plan.segment.size_band, 'S3', 'the plan is kept for the reviewer');

  const repairs = await seedBooklet(t);
  const { rendered } = await toReview(repairs);
  const repair = { verdict: 'repair', lenses: { ...passLenses, customer: { verdict: 'repair', notes: ['2쪽 장면의 인원이 많습니다.'] } }, instructions: ['2쪽 장면의 SV 인원을 사실에 맞게 조정해 주세요.'] };
  const firstReview = await repairs.prep.recordReview({ claim_id: rendered.next_claim.claim_id, booklet_version: 1, ...repair });
  assert.deepEqual([firstReview.iteration, firstReview.next_stage], [1, 'booklet_write']);
  const redraft = await repairs.prep.draftIr({ claim_id: firstReview.next_claim.claim_id });
  assert.deepEqual(redraft.repair.review_instructions, repair.instructions);
  const second = await repairs.prep.saveBookletIr({ claim_id: firstReview.next_claim.claim_id, ir: redraft.ir });
  assert.equal(second.booklet_version, 2);
  const rerendered = await repairs.prep.renderBooklet({ claim_id: second.next_claim.claim_id });
  const limit = await repairs.prep.recordReview({ claim_id: rerendered.next_claim.claim_id, booklet_version: 2, ...repair });
  assert.deepEqual([limit.held, limit.code], [true, 'REVIEW_LIMIT']);
  assert.equal((await rows(repairs.db, 'SELECT * FROM booklet_reviews')).length, 2);
});

test('layout problems send the booklet back to writing with repair instructions', async t => {
  const ctx = await seedBooklet(t, { passes: count => count > 1 });
  const { rendered } = await toReview(ctx);
  assert.deepEqual([rendered.layout.passed, rendered.next_stage], [false, 'booklet_write']);
  assert.deepEqual(rendered.layout.instructions, ['1쪽 제목의 줄바꿈 위치를 바꿔 주세요.']);
  const redraft = await ctx.prep.draftIr({ claim_id: rendered.next_claim.claim_id });
  assert.deepEqual(redraft.repair.layout_instructions, rendered.layout.instructions);
  const saved = await ctx.prep.saveBookletIr({ claim_id: rendered.next_claim.claim_id, ir: redraft.ir });
  const again = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  assert.deepEqual([again.booklet_version, again.layout.passed, again.next_stage], [2, true, 'review']);
});

test('the fixture executor runs contract 3 in the worker through the same stage functions', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture' });
  const result = await ctx.service.drain({ send: false });
  assert.deepEqual(result.calls.map(call => [call.stage, call.status]), ['enrich', 'research', 'classify', 'orchard_analysis', 'booklet_write', 'render', 'review', 'outreach', 'publish', 'outbox'].map(stage => [stage, 'succeeded']));
  assert.deepEqual([...new Set((await rows(ctx.db, 'SELECT executor FROM jobs')).map(job => job.executor))], ['worker']);
  const member = await row(ctx.db, 'SELECT * FROM members');
  assert.deepEqual([member.status, member.segment.size_band, member.booklet_plan.hero_card_id, member.email_draft.opening], ['ready', 'S2', 'B3', member.booklet_plan.email_hook.text]);
  assert.equal(ctx.renders.length, 1);
  assert.equal(ctx.renders[0].company.fictional_label, '가상 고객사 예시');
  const message = await row(ctx.db, 'SELECT payload FROM outbound_messages');
  assert.ok(message.payload.text.startsWith('소담커피 담당자님,\n' + member.booklet_plan.email_hook.text));
});
