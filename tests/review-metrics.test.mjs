import test from 'node:test';
import assert from 'node:assert/strict';
import { researchFacts, passLenses, seedBooklet, now } from './helpers/booklet-fixture.mjs';

const rows = async (db, sql, args = []) => (await db.query(sql, args)).rows;
const franchiseeFacts = [{ id: 'F1', kind: 'franchisee_of', value: '소담커피', text: '소담커피 가맹점이다.', source_url: 'https://sodam.example.com/stores', quote: '소담커피 연남점', collected_at: '2026-09-27T09:00:00+09:00' }];

// Runs one company through the Hermes stages up to its review claim.
async function toReview(ctx, facts, subsegment = 'coffee_beverage') {
  await ctx.service.drain({ send: false });
  const { claims: [research] } = await ctx.prep.nextWork({ stage: 'research' });
  const researched = await ctx.prep.recordFacts({ claim_id: research.claim_id, facts, final: true });
  const classified = await ctx.prep.classify({ claim_id: researched.next_claim.claim_id, subsegment_id: subsegment });
  const analyzed = await ctx.prep.runOrchard({ claim_id: classified.next_claim.claim_id });
  const draft = await ctx.prep.draftIr({ claim_id: analyzed.next_claim.claim_id });
  const saved = await ctx.prep.saveBookletIr({ claim_id: analyzed.next_claim.claim_id, ir: draft.ir });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  return { analyzed, rendered };
}

test('a passing review needs a customer fact on page 2; the app checks it', async t => {
  const franchisee = await seedBooklet(t, { account: { id: 'fictional-sodam-yeonnam', name: '소담커피 연남점' } });
  const { analyzed, rendered } = await toReview(franchisee, franchiseeFacts);
  assert.equal(analyzed.booklet_plan.hero_card_id, 'C1');
  const claim = rendered.next_claim.claim_id;
  await assert.rejects(franchisee.prep.recordReview({ claim_id: claim, booklet_version: 1, verdict: 'pass', lenses: passLenses }), error => error.code === 'REVIEW_CRITERIA' && error.details.some(item => item.code === 'PAGE2_FACT'));
  const repaired = await franchisee.prep.recordReview({ claim_id: claim, booklet_version: 1, verdict: 'repair', lenses: { ...passLenses, customer: { verdict: 'repair', notes: ['2쪽에 고객사 사실이 없습니다.'] } }, instructions: ['2쪽 첫 장면에 가맹 브랜드 사실로 장면 조정을 더해 주세요.'] });
  assert.equal(repaired.next_stage, 'booklet_write');

  const headquarters = await seedBooklet(t);
  const hq = await toReview(headquarters, researchFacts);
  const passed = await headquarters.prep.recordReview({ claim_id: hq.rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  assert.equal(passed.next_stage, 'outreach');
});

test('the first user-check sends wait for the user and the next one queues normally', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture', count: 11, configure: config => { config.delivery.initial_user_check_sends = 10; } });
  await ctx.service.drain({ send: false, maxJobs: 1000 });
  const messages = await rows(ctx.db, 'SELECT id,status,account_id,batch_id FROM outbound_messages ORDER BY created_at,id');
  assert.equal(messages.length, 11);
  assert.equal(messages.filter(message => message.status === 'awaiting_user_check').length, 10);
  assert.equal(messages.filter(message => message.status === 'pending').length, 1);
  assert.equal((await rows(ctx.db, "SELECT count(*)::integer n FROM members WHERE status='awaiting_user_check'"))[0].n, 10);

  const list = await ctx.service.command('calibration-list');
  assert.deepEqual([list.limit, list.waiting, list.approved, list.rejected, list.messages.length], [10, 10, 0, 0, 10]);
  const [first, second] = list.messages;
  assert.match(first.pack_url, /^http:\/\/127\.0\.0\.1:4318\/p\/[a-f0-9]{40}$/);
  assert.ok(first.text.includes('담당자님'));
  assert.equal(first.hero_card_id, 'B3');

  const approved = await ctx.service.command('calibration-approve', { message_id: first.message_id, note: '책자와 메일 확인' });
  assert.equal(approved.decision, 'approved');
  assert.equal((await rows(ctx.db, 'SELECT status FROM outbound_messages WHERE id=$1', [first.message_id]))[0].status, 'pending');
  await assert.rejects(ctx.service.command('calibration-approve', { message_id: first.message_id }), { code: 'CALIBRATION_DECIDED' });
  await assert.rejects(ctx.service.command('calibration-reject', { message_id: second.message_id }), { code: 'INVALID_INPUT' });
  const rejected = await ctx.service.command('calibration-reject', { message_id: second.message_id, reason: '2쪽 장면이 매장 규모와 맞지 않음' });
  assert.equal(rejected.decision, 'rejected');
  const cancelled = (await rows(ctx.db, 'SELECT m.status,m.last_error,mb.status member_status,mb.reason FROM outbound_messages m JOIN members mb ON mb.batch_id=m.batch_id AND mb.account_id=m.account_id WHERE m.id=$1', [second.message_id]))[0];
  assert.deepEqual([cancelled.status, cancelled.member_status], ['cancelled', 'cancelled']);
  assert.match(cancelled.reason, /^USER_REJECTED/);
  await assert.rejects(ctx.service.command('calibration-approve', { message_id: 'msg-unknown' }), { code: 'NOT_FOUND' });
  const after = await ctx.service.command('calibration-list');
  assert.deepEqual([after.waiting, after.approved, after.rejected], [8, 1, 1]);
  // A positive outcome cancels a waiting message; its place is freed, not used.
  const third = after.messages[0];
  await ctx.service.command('outcome', { account_id: third.account_id, status: 'interested', event_id: 'outcome-0100' });
  assert.equal((await rows(ctx.db, 'SELECT status FROM outbound_messages WHERE id=$1', [third.message_id]))[0].status, 'cancelled');
  assert.deepEqual((await rows(ctx.db, 'SELECT status,reason FROM members WHERE account_id=$1', [third.account_id]))[0], { status: 'cancelled', reason: 'Account outcome' });
  const freed = await ctx.service.command('calibration-list');
  assert.deepEqual([freed.waiting, freed.approved, freed.rejected, freed.messages.length], [7, 1, 1, 7]);
  await assert.rejects(ctx.service.command('calibration-approve', { message_id: third.message_id }), { code: 'CALIBRATION_DECIDED' });
});

test('the fixture reviewer holds a booklet that misses an app criterion', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture', account: { id: 'fictional-sodam-yeonnam', name: '소담커피 연남점', fixture_facts: [{ kind: 'franchisee_of', value: '소담커피', text: '소담커피 가맹점이다.' }] } });
  await ctx.service.drain({ send: false });
  const [member] = await rows(ctx.db, 'SELECT status,reason,booklet_plan FROM members');
  assert.equal(member.booklet_plan.hero_card_id, 'C1');
  assert.equal(member.status, 'held');
  assert.match(member.reason, /^REVIEW_HELD: .*customer: PAGE2_FACT/);
  assert.deepEqual((await rows(ctx.db, 'SELECT verdict FROM booklet_reviews')).map(row => row.verdict), ['hold']);
  assert.equal((await rows(ctx.db, 'SELECT count(*)::integer n FROM packs'))[0].n, 0);
});

test('metrics count sends, demo visits, replies and pilots by card, segment and planned feature', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture', count: 2 });
  await ctx.service.drain({ send: false });
  const members = await rows(ctx.db, 'SELECT m.*,p.token FROM members m JOIN packs p ON p.member_id=m.id ORDER BY m.account_id');
  assert.equal(members.length, 2);
  await ctx.db.query("UPDATE outbound_messages SET status='accepted',accepted_at=$1", [now]);
  await ctx.service.trackDemo(members[0].token, { event: 'demo_started', event_id: 'demo-event-0001' });
  await ctx.service.trackDemo(members[0].token, { event: 'demo_started', event_id: 'demo-event-0002' });
  await ctx.db.query("INSERT INTO inbound_events(id,provider,provider_event_id,type,account_id,data,occurred_at,received_at) VALUES('reply-1','resend','reply-1','email.received',$1,'{}',$2,$2)", [members[0].account_id, now]);
  await ctx.service.command('outcome', { account_id: members[0].account_id, batch_id: members[0].batch_id, status: 'interested', event_id: 'outcome-0001' });
  await ctx.service.command('outcome', { account_id: members[0].account_id, batch_id: members[0].batch_id, status: 'pilot_agreed', event_id: 'outcome-0002' });
  await assert.rejects(ctx.service.command('outcome', { account_id: members[1].account_id, status: 'pilot_maybe', event_id: 'outcome-0003' }), /Invalid outcome status/);

  const metrics = await ctx.service.metrics();
  const counts = { prepared: 2, sent: 2, demo_visits: 1, replies: 1, demo_requests: 0, pilot_agreed: 1, interested: 1 };
  assert.deepEqual(metrics.by_card, [{ card_id: 'B3', ...counts }]);
  assert.deepEqual(metrics.by_segment, [{ entity_role: 'franchise_headquarters', size_band: 'S2', subsegment_id: 'coffee_beverage', ...counts }]);
  const planned = new Map(metrics.planned_features.map(item => [item.feature_id, item]));
  assert.deepEqual(planned.get('N09'), { feature_id: 'N09', proposed: 2, interested_replies: 1 });
  assert.ok(metrics.planned_features.every(item => item.feature_id.startsWith('N')));
  assert.deepEqual(metrics.totals, counts);
  const status = await ctx.service.command('metrics');
  assert.deepEqual(status.by_card, metrics.by_card);
});

test('T09: historical six-page planned misclassification is filtered through the frozen product', async t => {
  const ctx = await seedBooklet(t, { executor: 'fixture' });
  await ctx.service.drain({ send: false });
  const pack = (await rows(ctx.db, 'SELECT id,manifest FROM packs'))[0];
  const original = { ...pack.manifest, format: 'booklet-6p', features_used: ['F01', 'N09'], planned_feature_ids: ['F01', 'N09', 'UNKNOWN'] };
  await ctx.db.query('UPDATE packs SET manifest=$2 WHERE id=$1', [pack.id, original]);
  await ctx.db.query("UPDATE outbound_messages SET status='accepted',accepted_at=$1", [now]);
  const metrics = await ctx.service.metrics();
  assert.deepEqual(metrics.planned_features.map(feature => feature.feature_id), ['N09']);
  assert.deepEqual((await rows(ctx.db, 'SELECT manifest FROM packs WHERE id=$1', [pack.id]))[0].manifest, original, 'published history is not rewritten');
});
