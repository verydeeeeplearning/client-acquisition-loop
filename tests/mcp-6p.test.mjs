import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalMcpServer } from '../packages/mcp/index.mjs';
import { SIX_PAGE_TOOL_NAMES } from '../packages/mcp/tools.mjs';
import { PACK_TOOL_NAMES } from '../packages/mcp/pack-tools.mjs';
import { seedBooklet, connectMcp } from './helpers/booklet-fixture.mjs';
import { master } from './helpers/booklet-fixture.mjs';
import { masterRelease } from '../packages/master/release.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { tempDir } from './helpers/booklet-fixture.mjs';
import { registerRelease } from '../packages/core/store.mjs';
import { hash } from '../packages/core/util.mjs';
import { stringify } from 'yaml';
import { APPROVED_BROCHURE_PIN } from '../packages/booklet/product-brochure/render.mjs';

const repository = new YamlPackRepository({ root: import.meta.dirname + '/..' });
const approved = (await repository.allCards()).filter(card => card.status === 'approved');

async function packCampaign(t) {
  const release = masterRelease(master, { packInputs: (await repository.snapshot(approved.map(card => card.id))).inputs });
  const ctx = await seedBooklet(t, { release, configure: config => {
    config.releases.proposal_format = 'booklet-6p';
    config.audience.industry_ids = ['cafe_restaurant', 'retail'];
    config.releases.industry_pack_release_ids.retail = release.industry_packs.retail.id;
    config.booklet = { product_brochure_version: APPROVED_BROCHURE_PIN.version, product_brochure_sha256: APPROVED_BROCHURE_PIN.sha256, approved_cards: { cafe_restaurant: ['GCAF'], retail: ['CR1'] } };
  } });
  const client = await connectMcp(await createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: ctx.env }));
  return { ...ctx, ...client };
}

test('T03/T04: six-page master cards are the approved campaign/release intersection', async t => {
  const ctx = await packCampaign(t);
  const view = await ctx.tool('get_master', { section: 'cards' });
  assert.deepEqual(view.cards.map(card => card.id).sort(), ['CR1', 'GCAF']);
  for (const card of view.cards) {
    const loaded = await ctx.tool('get_card', { card_id: card.id });
    assert.equal(card.version, loaded.card.version);
    assert.equal(card.perspective, loaded.card.perspective);
    assert.deepEqual(card.features_used, loaded.card.features_used);
    assert.ok(card.card_ref.release_id === ctx.release.id);
  }
  assert.ok(!view.cards.some(card => ['GPRO', 'B3', 'EB1', 'GRET'].includes(card.id)));
});

test('review master keeps existing feature evidence, limits and pilot data agreement', async t => {
  const ctx = await packCampaign(t);
  const before = hash(master);
  const features = (await ctx.tool('get_master', { section: 'features' })).features;
  const stored = master.ledger.features.find(feature => feature.id === 'ONB');
  const shown = features.find(feature => feature.id === 'ONB');
  assert.deepEqual(shown.evidence, stored.evidence);
  assert.deepEqual(shown.screens, stored.screens);
  assert.equal(shown.limits, stored.limits);
  const pilot = (await ctx.tool('get_master', { section: 'pilot' })).pilot;
  assert.deepEqual(pilot.agreement, master.pilot.agreement);
  assert.deepEqual(pilot.report, master.pilot.report);
  assert.equal(hash(master), before);
});

test('T02: changing only the legacy campaign format cannot issue a six-page claim', async t => {
  const ctx = await seedBooklet(t, { configure: config => { config.releases.proposal_format = 'booklet-6p'; } });
  await ctx.service.drain({ send: false });
  const work = await ctx.prep.nextWork({ stage: 'research' });
  assert.deepEqual(work.claims, []);
  assert.ok(work.not_ready.some(issue => issue.includes('PACK_RELEASE')));
  assert.equal((await ctx.db.query("SELECT count(*)::integer n FROM jobs WHERE executor='hermes' AND owner IS NOT NULL")).rows[0].n, 0);
  assert.equal((await ctx.db.query("SELECT count(*)::integer n FROM budget_reservations WHERE id LIKE 'claim:%'")).rows[0].n, 0);
});

test('T05/T06: GCAF and CR1 proposals keep their frozen card context, not draft or foreign cards', async t => {
  const ctx = await packCampaign(t);
  const pointers = (await ctx.db.query('SELECT * FROM material_pointers ORDER BY industry_id')).rows;
  const propose = card_id => ctx.tool('propose_improvement', { source: 'campaign-learn', card_id,
    proposal: { summary: 'Clarify the reviewed scene', change: 'Use a more specific operating observation.', reason: 'The customer lens asked for specificity.' },
    evidence: [{ kind: 'review', ref: 'fixture:review:1' }] });
  for (const id of ['GCAF', 'CR1']) assert.equal((await propose(id)).status, 'open');
  for (const id of ['GPRO', 'EB1', 'GRET', 'ZZ9']) assert.equal((await propose(id)).error.code, 'UNKNOWN_CARD');
  const rows = (await ctx.db.query('SELECT card_id,proposal FROM improvement_proposals ORDER BY card_id')).rows;
  assert.deepEqual(rows.map(row => row.card_id), ['CR1', 'GCAF']);
  assert.ok(rows.every(row => row.proposal.card_ref.release_id === ctx.release.id && row.proposal.card_ref.card_version === ctx.release.master.pack_inputs.find(input => input.card_id === row.card_id).card_version));
  const repeated = await propose('GCAF');
  assert.equal(repeated.reused, true);
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM improvement_proposals')).rows[0].n, 2);
  assert.deepEqual((await ctx.db.query('SELECT * FROM material_pointers ORDER BY industry_id')).rows, pointers);
});

test('T06: frozen historical proposals need no current card file and cannot forge another release or role', async t => {
  const ctx = await packCampaign(t);
  const empty = await tempDir(t, 'absent-current-pack');
  const booklet = createBookletService({ root: empty, dataDir: ctx.dataDir });
  const { tool } = await connectMcp(await createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: ctx.env, booklet }));
  const proposal = { source: 'booklet-review', card_id: 'GCAF', proposal: { summary: 'Historical context', change: 'Clarify the scenario.', reason: 'Review of the frozen version.' }, evidence: [{ kind: 'review', ref: 'fixture:history' }] };
  const saved = await tool('propose_improvement', proposal);
  assert.equal(saved.status, 'open');
  assert.equal(saved.card_ref.release_id, ctx.release.id);
  assert.equal((await tool('propose_improvement', { ...proposal, card_ref: { ...saved.card_ref, release_id: 'another-campaign-release' } })).error.code, 'CARD_REFERENCE_INVALID');
  assert.equal((await tool('propose_improvement', { ...proposal, segment: { industry_id: 'cafe_restaurant', entity_role: 'franchise_headquarters' } })).error.code, 'CARD_REFERENCE_INVALID');
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM improvement_proposals')).rows[0].n, 1);
});

test('T06: multiple frozen card versions require a reference, and a full inbox admits only replay', async t => {
  const ctx = await packCampaign(t);
  const inputs = structuredClone(ctx.release.master.pack_inputs);
  const changed = inputs.find(input => input.card_id === 'GCAF');
  const priorVersion = changed.card_version, nextVersion = priorVersion + 1;
  changed.card.version = changed.card_version = changed.approval.version = nextVersion;
  changed.approval.card_sha256 = changed.card_sha256 = hash(stringify(changed.card));
  changed.approval_sha256 = hash(JSON.stringify(changed.approval));
  const second = masterRelease(master, { packInputs: inputs });
  await registerRelease(ctx.db, second);
  const frozen = structuredClone(ctx.config);
  frozen.releases.product_release_id = second.id;
  await ctx.db.query("INSERT INTO batches(id,campaign_id,period_start,config,release_snapshot,created_at) VALUES('fixture-history',$1,$2,$3,'{}',$2)", [ctx.config.campaign_id, '2026-09-21T00:00:00Z', frozen]);
  const proposal = { source: 'campaign-learn', card_id: 'GCAF', proposal: { summary: 'Version-specific review', change: 'Keep the observed detail.', reason: 'This proposal concerns the frozen version.' }, evidence: [{ kind: 'review', ref: 'fixture:versioned-review' }] };
  assert.equal((await ctx.tool('propose_improvement', proposal)).error.code, 'CARD_REFERENCE_REQUIRED');
  const card_ref = { release_id: second.id, card_version: nextVersion, pack_content_hash: second.master.pack_content_hash };
  const saved = await ctx.tool('propose_improvement', { ...proposal, card_ref });
  assert.equal(saved.status, 'open');
  assert.deepEqual(saved.card_ref, card_ref);
  await ctx.db.query("INSERT INTO improvement_proposals(id,campaign_id,source,proposal,evidence,created_at) SELECT 'fixture-full-'||n,$1,'campaign-learn','{}','[]',$2 FROM generate_series(1,49) n", [ctx.config.campaign_id, '2026-09-28T03:00:00Z']);
  assert.equal((await ctx.tool('propose_improvement', { ...proposal, card_ref })).proposal_id, saved.proposal_id);
  assert.equal((await ctx.tool('propose_improvement', { ...proposal, card_ref, proposal: { ...proposal.proposal, summary: 'A different proposal' } })).error.code, 'PROPOSAL_LIMIT');
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM improvement_proposals')).rows[0].n, 50);
  await ctx.db.query('UPDATE members SET booklet_plan=$1', [{ hero_card_id: 'GCAF' }]);
  const existing = (await ctx.db.query('SELECT account_id,snapshot FROM members LIMIT 1')).rows[0];
  await ctx.db.query("INSERT INTO members(id,batch_id,account_id,snapshot,booklet_plan) VALUES('fixture-history-member','fixture-history',$1,$2,$3)", [existing.account_id, { ...existing.snapshot, product_id: second.id }, { hero_card_id: 'GCAF' }]);
  const metrics = await ctx.service.metrics();
  assert.deepEqual(metrics.by_card_version.map(row => row.card_version).sort((a, b) => a - b), [priorVersion, nextVersion]);
  assert.equal(metrics.by_card_version.reduce((n, row) => n + row.prepared, 0), metrics.totals.prepared);
});

for (const failure of ['schema', 'brochure', 'missing_pin', 'material']) {
  test(`T16/T18/T24: ${failure} readiness errors precede any claim or stage reservation`, async t => {
    const ctx = await packCampaign(t);
    await ctx.service.drain({ send: false });
    if (failure === 'schema') await ctx.db.query('DELETE FROM schema_migrations WHERE version=6');
    else if (failure === 'material') {
      const legacy = masterRelease(master);
      await registerRelease(ctx.db, legacy);
      await ctx.db.query("UPDATE members SET snapshot=jsonb_set(snapshot,'{material_id}',$1::jsonb)", [JSON.stringify(legacy.material.id)]);
    }
    else {
      const config = structuredClone(ctx.config);
      if (failure === 'missing_pin') { delete config.booklet.product_brochure_version; delete config.booklet.product_brochure_sha256; }
      else { config.booklet.product_brochure_version = '2.0'; config.booklet.product_brochure_sha256 = '0'.repeat(64); }
      await ctx.db.query('UPDATE batches SET config=$2 WHERE id=$1', [ctx.batch.id, config]);
    }
    const expected = { schema: 'SCHEMA_UPGRADE_REQUIRED', brochure: 'PRODUCT_BROCHURE_VERSION_CHANGED', missing_pin: 'PRODUCT_BROCHURE_REQUIRED', material: 'MATERIAL_RELEASE_MISMATCH' };
    const budgetBefore = (await ctx.db.query('SELECT * FROM budgets ORDER BY scope')).rows;
    for (let attempt = 0; attempt < 3; attempt++) {
      const work = await ctx.prep.nextWork({ stage: 'research' });
      assert.deepEqual(work.claims, []);
      assert.ok(work.not_ready.some(issue => issue.includes(expected[failure])));
    }
    assert.deepEqual((await ctx.db.query('SELECT * FROM budgets ORDER BY scope')).rows, budgetBefore);
    assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 0);
    const status = await ctx.tool('status');
    assert.equal(status.preparation_readiness.length, 1);
    assert.equal(status.preparation_readiness[0].batch_id, ctx.batch.id);
    assert.ok(status.preparation_readiness[0].not_ready.some(issue => issue.includes(expected[failure])));
    assert.equal((await ctx.db.query("SELECT count(*)::integer n FROM jobs WHERE executor='hermes' AND owner IS NOT NULL")).rows[0].n, 0);
    assert.equal((await ctx.db.query("SELECT count(*)::integer n FROM budget_reservations WHERE id LIKE 'claim:%'")).rows[0].n, 0);
    if (failure === 'brochure' || failure === 'missing_pin') {
      await ctx.db.query('UPDATE batches SET config=$2 WHERE id=$1', [ctx.batch.id, ctx.config]);
      assert.equal((await ctx.prep.nextWork({ stage: 'research' })).claims.length, 1);
      assert.deepEqual((await ctx.tool('status')).preparation_readiness[0].not_ready, [], 'a verified recovery clears the previous observation');
    }
  });
}

test('a six-page campaign exposes profile saving and no tool that stores a supplied IR', async t => {
  const ctx = await seedBooklet(t, { configure: config => { config.releases.proposal_format = 'booklet-6p'; } });
  const { request, tool } = await connectMcp(await createCalMcpServer({ db: ctx.db, config: ctx.config, dataDir: ctx.dataDir, env: ctx.env }));
  const names = (await request('tools/list')).result.tools.map(item => item.name);
  assert.deepEqual(names, [...SIX_PAGE_TOOL_NAMES, ...PACK_TOOL_NAMES]);
  assert.ok(names.includes('save_booklet_profile'));
  assert.ok(!names.includes('save_booklet_ir'));
  assert.ok(!names.some(name => /send|dispatch|approve_pack/.test(name)), 'MCP cannot send mail or approve a pack');
  assert.equal((await tool('save_booklet_profile', { claim_id: 'claim-00000000-0000-0000-0000-000000000000' })).error.code, 'INVALID_ARGUMENTS');
  const review = (await request('tools/list')).result.tools.find(item => item.name === 'record_review');
  assert.deepEqual(review.inputSchema.properties.lenses.required, ['concept']);
});
