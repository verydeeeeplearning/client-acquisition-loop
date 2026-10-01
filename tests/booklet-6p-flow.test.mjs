import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';
import { draftProfile } from '../packages/booklet/application/draft-profile.mjs';
import { composeRecordedProfile } from '../packages/booklet/application/compose-recorded-profile.mjs';
import { researchFacts, passLenses, emailDraft, seedBooklet } from './helpers/booklet-fixture.mjs';
import { enqueueMessage } from '../packages/core/delivery.mjs';
import { hash } from '../packages/core/util.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = new YamlPackRepository({ root });
const packs = { loadCard: async id => {
  const loaded = await repository.loadCard(id);
  return { ...loaded, card: { ...loaded.card, status: 'approved' } };
} };
const assets = { shared: new AssetResolver({ root }).shared };

function sixPage(renderPasses = () => true) {
  let renders = 0;
  return {
    // A component-test port: these B3 golden IR tests do not certify a production pack release.
    verifyFrozen: async () => undefined,
    draftProfile: input => draftProfile(input, { packs }),
    composeRecordedProfile: input => composeRecordedProfile(input, { packs, assets }),
    async renderAndCheck({ ir, outDir }) {
      renders++;
      await fs.mkdir(outDir, { recursive: true });
      const pages = [];
      for (let n = 1; n <= 6; n++) {
        const file = path.join(outDir, `page-0${n}.png`);
        await fs.writeFile(file, `page ${n}`);
        pages.push(file);
      }
      const pdf = path.join(outDir, 'booklet.pdf');
      await fs.writeFile(pdf, '%PDF fake');
      const ok = renderPasses(renders);
      return {
        rendered: { title: '검증 책자', metrics: [], theme: null, files: { pages, pdf } },
        check: { ok, errors: ok ? [] : [{ rule: '레이아웃', where: 'page 1', msg: 'headline_too_wide' }], warnings: [], notes: [] },
      };
    },
  };
}

async function readyAtWrite(t, renderPasses, sender, prepOptions = {}, brochure = null) {
  const service = sixPage(renderPasses);
  const ctx = await seedBooklet(t, {
    prepOptions: { sixPage: service, ...prepOptions },
    configure: config => { config.releases.proposal_format = 'booklet-6p'; if (sender || brochure) config.booklet = { ...(sender ? { sender } : {}), ...brochure }; if (sender) config.delivery.initial_user_check_sends = 10; },
  });
  await ctx.service.drain({ send: false });
  const member = (await ctx.db.query('SELECT id FROM members')).rows[0];
  const facts = [...researchFacts, { id: 'F4', kind: 'brand_color', value: '#1F4E9C', text: '공식 사이트 주 색', source_url: 'https://sodam.example.com/', quote: 'brand color', collected_at: '2026-09-27T09:00:00+09:00' }];
  const segment = { industry_id: 'cafe_restaurant', subsegment_id: 'coffee_beverage', entity_role: 'franchise_headquarters', size_band: 'S2' };
  const plan = { hero_card_id: 'B3', slots: [], email_hook: { text: '안내드립니다.', evidence_ids: ['F1'] } };
  await ctx.db.query("UPDATE members SET research=$2,segment=$3,booklet_plan=$4,stage='booklet_write' WHERE id=$1", [member.id, { facts, final: true }, segment, plan]);
  await ctx.db.query("UPDATE jobs SET stage='booklet_write' WHERE member_id=$1 AND status='queued'", [member.id]);
  const { claims: [claim] } = await ctx.prep.nextWork({ stage: 'booklet_write' });
  assert.ok(claim);
  const draft = await ctx.prep.draftProfile({ claim_id: claim.claim_id });
  draft.profile.values.count_basis = { value: '2026년 9월', fact_ids: ['F2'] };
  draft.profile.values.count_source = { value: '공식 사이트', fact_ids: ['F2'] };
  return { ctx, claim, draft };
}

test('6-page profile saves require a valid write claim and recorded evidence', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t);
  await assert.rejects(ctx.prep.saveBookletProfile({ profile: draft.profile }), { code: 'CLAIM_INVALID' });
  const forged = structuredClone(draft.profile);
  forged.values.brand.fact_ids = ['F99'];
  await assert.rejects(ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: forged }), { code: 'PROFILE_INVALID' });
  const badColor = structuredClone(draft.profile);
  badColor.brand_design.colors[0].hex = '#ffffff';
  await assert.rejects(ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: badColor }), { code: 'PROFILE_COLOR_UNRECORDED' });
  const saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  assert.equal(saved.booklet_version, 1);
  assert.equal(saved.next_stage, 'render');
  await assert.rejects(ctx.prep.saveBookletProfile({ claim_id: saved.next_claim.claim_id, profile: draft.profile }), { code: 'CLAIM_STAGE_MISMATCH' });
  const [version] = (await ctx.db.query('SELECT format,profile,card_id,ir FROM booklet_versions')).rows;
  assert.equal(version.format, 'booklet-6p');
  assert.equal(version.card_id, 'B3');
  assert.equal(version.ir.cards.hero, 'B3');
  assert.deepEqual(version.profile.facts.map(fact => fact.id), ['F1', 'F2', 'F3', 'F4']);
});

test('a failed deterministic render returns to writing and the next save creates a new version', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t, count => count > 1);
  const first = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const failed = await ctx.prep.renderBooklet({ claim_id: first.next_claim.claim_id });
  assert.equal(failed.layout.passed, false);
  assert.equal(failed.next_stage, 'booklet_write');
  assert.ok(failed.layout.instructions.some(item => item.includes('headline_too_wide')));
  const second = await ctx.prep.saveBookletProfile({ claim_id: failed.next_claim.claim_id, profile: draft.profile });
  assert.equal(second.booklet_version, 2);
  const passed = await ctx.prep.renderBooklet({ claim_id: second.next_claim.claim_id });
  assert.equal(passed.layout.passed, true);
  assert.equal(passed.next_stage, 'review');
  assert.equal(passed.pages.length, 6);
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 2);
});

test('an expired six-page write claim cannot save a profile', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t);
  await ctx.db.query('UPDATE jobs SET lease_until=$2 WHERE owner=$1', [claim.claim_id, '2020-01-01T00:00:00Z']);
  await assert.rejects(ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile }), { code: 'CLAIM_INVALID' });
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 0);
});

test('configured sender versions receive an account-specific QR and clickable material URL', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t, undefined, { company: '테스트 회사', contact: 'ops@example.test' });
  await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const ir = (await ctx.db.query('SELECT ir FROM booklet_versions')).rows[0].ir;
  assert.equal(ir.sender.company, '테스트 회사');
  assert.match(ir.pages[5].qr.url, /^http:\/\/127\.0\.0\.1:4318\/p\/[a-f0-9]{40}$/);
  assert.equal(ir.pages[5].link.url, ir.pages[5].qr.url);
  assert.equal(ir.pages[5].link.text, '자료 열기');
  assert.equal(ir.pages[5].qr.placeholder, undefined);
  assert.equal(ir.pages[5].link.placeholder, undefined);
});

test('six-page review uses the pain and reassure roles and refuses stale rendered versions', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t);
  const saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const reviewClaim = rendered.next_claim.claim_id;
  assert.deepEqual((await ctx.prep.view({ claim_id: reviewClaim })).booklet.review_criteria, { passed: true, problems: [] });
  await assert.rejects(ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: 2, verdict: 'pass', lenses: passLenses }), { code: 'VERSION_CONFLICT' });
  const passed = await ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  assert.equal(passed.next_stage, 'outreach');
});

test('after two six-page repairs only changed profile values receive a concept recheck', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t);
  const repair = async reviewClaim => ctx.prep.recordReview({ claim_id: reviewClaim, booklet_version: (await ctx.prep.view({ claim_id: reviewClaim })).booklet.version, verdict: 'repair', lenses: { ...passLenses, concept: { verdict: 'repair', notes: ['고객 정보 수정'] } }, instructions: ['근거 있는 고객 정보 값을 수정한다.'] });
  let saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  let rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const first = await repair(rendered.next_claim.claim_id);
  assert.equal(first.next_stage, 'booklet_write');
  const revised = structuredClone(draft.profile);
  revised.values.site = { value: '매장', fact_ids: ['F1'] };
  saved = await ctx.prep.saveBookletProfile({ claim_id: first.next_claim.claim_id, profile: revised });
  rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const second = await repair(rendered.next_claim.claim_id);
  assert.equal(second.next_stage, 'booklet_write');
  const finalProfile = structuredClone(revised);
  finalProfile.values.count_basis = { value: '2026년 9월 기준', fact_ids: ['F2'] };
  saved = await ctx.prep.saveBookletProfile({ claim_id: second.next_claim.claim_id, profile: finalProfile });
  rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const view = await ctx.prep.view({ claim_id: rendered.next_claim.claim_id });
  assert.equal(view.review_mode, 'concept_diff');
  assert.deepEqual(view.profile_diff.map(item => item.path), ['values.count_basis']);
  const passed = await ctx.prep.recordReview({ claim_id: rendered.next_claim.claim_id, booklet_version: 3, verdict: 'pass', lenses: { concept: { verdict: 'pass', notes: ['변경된 기준 시점만 재확인했다.'] } } });
  assert.equal(passed.next_stage, 'outreach');
});

test('six-page outreach blocks sender placeholders even after a passing review', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t);
  const saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const reviewed = await ctx.prep.recordReview({ claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  const outreachClaim = reviewed.next_claim.claim_id;
  await ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: emailDraft });
  await assert.rejects(ctx.prep.markReady({ claim_id: outreachClaim }), { code: 'SENDER_REQUIRED' });
  assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM packs')).rows[0].n, 0);
});

test('six-page outreach packages one checked version and queues the clickable link for user check', async t => {
  const { ctx, claim, draft } = await readyAtWrite(t, undefined, { company: '테스트 회사', contact: 'ops@example.test' });
  const saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const reviewed = await ctx.prep.recordReview({ claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  const outreachClaim = reviewed.next_claim.claim_id;
  await assert.rejects(ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: { ...emailDraft, call_to_action: 'https://example.test' } }), { code: 'EMAIL_DRAFT_INVALID' });
  const email = await ctx.prep.saveEmailDraft({ claim_id: outreachClaim, draft: emailDraft });
  assert.equal(email.email_draft.booklet_version, 1);
  const ready = await ctx.prep.markReady({ claim_id: outreachClaim });
  assert.equal(ready.next_stage, 'publish');
  const pack = (await ctx.db.query('SELECT * FROM packs')).rows[0];
  assert.equal(pack.manifest.format, 'booklet-6p');
  assert.equal(pack.manifest.booklet_version, 1);
  const used = (await ctx.db.query('SELECT ir FROM booklet_versions')).rows[0].ir.features_used;
  assert.deepEqual(pack.manifest.features_used, [...new Set(used)]);
  assert.deepEqual(pack.manifest.planned_feature_ids, [...new Set(used)].filter(id => ctx.release.features.some(feature => feature.id === id && feature.status === 'planned')));
  assert.equal(pack.manifest.files.filter(file => file.kind === 'booklet_page').length, 6);
  assert.equal(pack.manifest.files.filter(file => file.kind === 'booklet_pdf').length, 1);
  await ctx.service.drain({ send: false });
  const message = (await ctx.db.query('SELECT * FROM outbound_messages')).rows[0];
  assert.equal(message.status, 'awaiting_user_check');
  assert.match(message.payload.html, new RegExp(`<a href="http://127\\.0\\.0\\.1:4318/p/${pack.token}">`));
  assert.match(message.payload.text, new RegExp(`http://127\\.0\\.0\\.1:4318/p/${pack.token}`));
  assert.equal((message.payload.html.match(/<img /g) ?? []).length, 6);
});

test('an opted-in six-page pack includes the common product guide without personalization', async t => {
  const calls = [];
  const productDetailRenderer = async options => {
    calls.push(options);
    await fs.mkdir(options.cacheDir, { recursive: true });
    const files = [];
    for (const [name, kind, mime] of [['product-detail.pdf','catalogue_pdf','application/pdf'],['product-detail.html','catalogue_html','text/html']]) {
      const target = path.join(options.cacheDir, name);
      await fs.writeFile(target, 'common guide fixture');
      const { createHash } = await import('node:crypto');
      files.push({name,kind,mime,path:target,sha256:createHash('sha256').update('common guide fixture').digest('hex')});
    }
    return {role:'common',version:'1.0',fingerprint:'a'.repeat(64),reused:true,layout:{passed:true,pdf_pages:10},files};
  };
  const {ctx,claim,draft} = await readyAtWrite(t, undefined, {company:'테스트 회사',contact:'ops@example.test'}, {productDetailRenderer});
  const saved = await ctx.prep.saveBookletProfile({claim_id:claim.claim_id,profile:draft.profile});
  const rendered = await ctx.prep.renderBooklet({claim_id:saved.next_claim.claim_id});
  assert.equal(rendered.layout.passed,true);
  assert.equal(calls.length,1);
  assert.equal(calls[0].company,undefined);
  assert.equal(calls[0].role,undefined);
  const reviewed = await ctx.prep.recordReview({claim_id:rendered.next_claim.claim_id,booklet_version:1,verdict:'pass',lenses:passLenses});
  await ctx.prep.saveEmailDraft({claim_id:reviewed.next_claim.claim_id,draft:emailDraft});
  await ctx.prep.markReady({claim_id:reviewed.next_claim.claim_id});
  const pack=(await ctx.db.query('SELECT * FROM packs')).rows[0];
  assert.equal(pack.manifest.catalogue.role,'common');
  assert.equal(pack.manifest.catalogue.format,'product-detail-10p');
  assert.equal(pack.manifest.files.filter(f=>f.kind==='booklet_page').length,6);
  assert.equal(pack.manifest.files.filter(f=>f.kind==='catalogue_pdf').length,1);
  assert.equal(pack.manifest.files.filter(f=>f.kind==='catalogue_html').length,1);
});

test('an invalid common guide cannot produce a passing six-page render', async t => {
  const {ctx,claim,draft} = await readyAtWrite(t, undefined, undefined, {productDetailRenderer:async()=>({role:'common',layout:{passed:false,pdf_pages:9},files:[]})});
  const saved=await ctx.prep.saveBookletProfile({claim_id:claim.claim_id,profile:draft.profile});
  const rendered=await ctx.prep.renderBooklet({claim_id:saved.next_claim.claim_id});
  assert.equal(rendered.held,true);
  assert.equal(rendered.code,'PRODUCT_DETAIL_INVALID');
  assert.equal(rendered.next_claim,undefined);
  assert.match((await ctx.db.query('SELECT reason FROM members')).rows[0].reason,/^PRODUCT_DETAIL_INVALID/);
});

test('coldcall pins the product PDF, sends six ordered images once and keeps both links on follow-up', async t => {
  const pdf = Buffer.from('pinned brochure fixture');
  const version = '2.0';
  const productDetailRenderer = async ({ cacheDir, pdfSha256 }) => {
    assert.equal(pdfSha256, hash(pdf));
    await fs.mkdir(cacheDir, { recursive: true });
    const files = [];
    for (const [name, kind, mime, body] of [['catalogue.pdf', 'catalogue_pdf', 'application/pdf', pdf], ['catalogue.html', 'catalogue_html', 'text/html', Buffer.from('guide link')]]) {
      const file = path.join(cacheDir, name);
      await fs.writeFile(file, body);
      files.push({ name, kind, mime, path: file, sha256: hash(body) });
    }
    return { role: 'common', format: 'product-brochure-10p', version, fingerprint: hash(pdf), reused: true, layout: { passed: true, pdf_pages: 10 }, files };
  };
  const { ctx, claim, draft } = await readyAtWrite(t, undefined, { company: '테스트 회사', contact: 'ops@example.test' }, { productDetailRenderer }, { product_brochure_version: version, product_brochure_sha256: hash(pdf) });
  const saved = await ctx.prep.saveBookletProfile({ claim_id: claim.claim_id, profile: draft.profile });
  const rendered = await ctx.prep.renderBooklet({ claim_id: saved.next_claim.claim_id });
  const reviewed = await ctx.prep.recordReview({ claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: passLenses });
  await ctx.prep.saveEmailDraft({ claim_id: reviewed.next_claim.claim_id, draft: emailDraft });
  await ctx.prep.markReady({ claim_id: reviewed.next_claim.claim_id });
  await ctx.service.drain({ send: false });
  const pack = (await ctx.db.query('SELECT * FROM packs')).rows[0];
  const member = (await ctx.db.query('SELECT * FROM members')).rows[0];
  const first = (await ctx.db.query('SELECT * FROM outbound_messages')).rows[0];
  const images = [...first.payload.html.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(images, Array.from({ length: 6 }, (_, index) => `${ctx.env.CAL_PUBLIC_BASE_URL}/p/${pack.token}/files/page-0${index + 1}.png`));
  assert.ok(first.payload.text.includes(`/p/${pack.token}/files/catalogue.pdf`));
  const next = await enqueueMessage(ctx.db, { member, pack, config: ctx.config, baseUrl: ctx.env.CAL_PUBLIC_BASE_URL, env: ctx.env, touch: 2 });
  assert.equal((next.payload.html.match(/<img /g) ?? []).length, 0);
  assert.ok(next.payload.html.includes(`/p/${pack.token}/files/catalogue.pdf`));
  assert.ok(next.payload.text.includes(`/p/${pack.token}`));
  const tampered = structuredClone(pack);
  tampered.manifest.files.find(file => file.kind === 'catalogue_pdf').sha256 = '0'.repeat(64);
  await assert.rejects(enqueueMessage(ctx.db, { member, pack: tampered, config: ctx.config, baseUrl: ctx.env.CAL_PUBLIC_BASE_URL, touch: 3 }), { code: 'PRODUCT_BROCHURE_VERSION_CHANGED' });
});
