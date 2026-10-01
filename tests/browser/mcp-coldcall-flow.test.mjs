import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../../apps/portal/app.mjs';
import { prepareBookletMcpFixture } from '../../packages/runtime/booklet-fixture.mjs';
import { createServiceFromEnv } from '../../packages/runtime/bootstrap.mjs';
import { fixtureEmailDraft } from '../../packages/prep/fixture.mjs';
import { loadMaster } from '../../packages/master/index.mjs';
import { hash } from '../../packages/core/util.mjs';
import { PAGE_WIDTH, PAGE_HEIGHT } from '../../packages/booklet/infrastructure/renderer/html.mjs';
import { startMcpStdio } from '../helpers/mcp-stdio.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = file => fs.readFile(file, 'utf8').then(JSON.parse);
const pass = Object.fromEntries(['industry', 'concept', 'customer', 'image'].map(name => [name, { verdict: 'pass', notes: ['Synthetic protocol contract review, not native Agent vision'] }]));
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pdfPages = body => (body.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;

function connect(manifest) {
  return startMcpStdio({ cwd: root, args: ['scripts/mcp-server.mjs', '--config', manifest.files.config, '--release', manifest.files.release, '--accounts', manifest.files.accounts, '--data-dir', manifest.data_dir], env: { ...process.env, ...manifest.env } });
}

async function toRender(mcp, manifest, facts) {
  const { claims: [claim] } = await mcp.tool('next_work', { stage: 'research' });
  assert.ok(claim);
  const account = await mcp.tool('get_account', { claim_id: claim.claim_id });
  assert.equal(account.stage, 'research');
  const category = manifest.cases.find(item => claim.account.id === 'booklet-' + item.card_id.toLowerCase());
  const master = await mcp.tool('get_master', { section: 'cards' });
  assert.ok(master.cards.some(card => card.id === category.card_id));
  const research = await mcp.tool('record_facts', { claim_id: claim.claim_id, facts: facts[claim.account.id], final: true });
  const classified = await mcp.tool('classify', { claim_id: research.next_claim.claim_id, subsegment_id: category.segment_id });
  assert.equal(classified.segment.entity_role, category.entity_role);
  const analyzed = await mcp.tool('run_orchard', { claim_id: classified.next_claim.claim_id });
  assert.equal(analyzed.booklet_plan.hero_card_id, category.card_id);
  const saved = await mcp.tool('save_booklet_profile', { claim_id: analyzed.next_claim.claim_id, profile: analyzed.draft.profile });
  return { saved, category, member_id: claim.member_id, account_id: claim.account.id };
}

async function sourceHashes() {
  const files = [];
  for (const folder of ['apps', 'packages', 'scripts', 'integrations', 'tests']) for (const name of await fs.readdir(path.join(root, folder), { recursive: true })) if (name.endsWith('.mjs')) files.push(path.join(folder, name).split(path.sep).join('/'));
  return Object.fromEntries(await Promise.all(files.sort().map(async file => [file, hash(await fs.readFile(path.join(root, file)))])));
}

test('T27/T29-T34: seven customers finish through the actual stdio server, real rendering and mock delivery', { timeout: 600000 }, async () => {
  const before = await sourceHashes();
  let worker, mcp, browser;
  const proxy = Object.fromEntries(['getPublicPack', 'getArtifact', 'getCommonArtifact', 'trackDemo', 'optOut'].map(name => [name, (...args) => worker[name](...args)]));
  const server = createApp({ service: proxy, mode: 'fixture' }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let manifest;
  const report = { schema: 'cal-mcp-stdio-proof/v1', status: 'running', node: process.version, transport: 'stdio', executor: 'hermes_mcp', agent: 'json-rpc-protocol-verifier', orchard: 'fixture', native_vision: false, external_delivery: false, source_sha256: before, customers: [], browser_checks: [] };
  try {
    manifest = await prepareBookletMcpFixture({ publicBaseUrl: base, env: process.env });
    report.manifest = manifest;
    const facts = await readJson(manifest.files['synthetic-facts']);
    const release = await readJson(manifest.files.release);
    mcp = connect(manifest); await mcp.initialize();
    report.launch = mcp.launch;
    const names = (await mcp.request('tools/list')).result.tools.map(tool => tool.name);
    assert.equal(names.length, 22);
    assert.ok(names.includes('save_booklet_profile') && !names.includes('save_booklet_ir'));
    for (const name of ['send', 'send_email', 'approve_pack', 'set_limits', 'unsuppress', 'write_master']) assert.equal((await mcp.request('tools/call', { name, arguments: {} })).error.code, -32602);
    const master = await loadMaster();
    for (let i = 0; i < manifest.cases.length; i++) {
      const item = await toRender(mcp, manifest, facts);
      const rendered = await mcp.tool('render_booklet', { claim_id: item.saved.next_claim.claim_id });
      assert.equal(rendered.layout.passed, true);
      assert.equal(rendered.pages.length, 6);
      for (const file of rendered.pages) {
        const bytes = await fs.readFile(file);
        assert.deepEqual(bytes.subarray(0, 8), pngHeader);
        assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [PAGE_WIDTH, PAGE_HEIGHT]);
      }
      assert.equal(pdfPages(await fs.readFile(rendered.pdf)), 6);
      const reviewed = await mcp.tool('record_review', { claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: pass });
      const view = await mcp.tool('get_account', { claim_id: reviewed.next_claim.claim_id });
      await mcp.tool('save_email_draft', { claim_id: reviewed.next_claim.claim_id, draft: fixtureEmailDraft(view.booklet.ir, master, { format: 'booklet-6p' }) });
      const ready = await mcp.tool('mark_ready', { claim_id: reviewed.next_claim.claim_id });
      assert.equal(ready.next_stage, 'publish');
      const proposal = await mcp.tool('propose_improvement', { source: 'booklet-review', card_id: item.category.card_id, proposal: { summary: 'Refine the operating observation', change: 'Compare the scenario with the next synthetic customer.', reason: 'The protocol review should retain a card-specific reference.' }, evidence: [{ kind: 'review', ref: `${item.member_id}:v1` }] });
      assert.equal(proposal.card_ref.release_id, manifest.release_id);
      report.customers.push({ ...item, pack_id: ready.pack_id, proposal_id: proposal.proposal_id, pages: rendered.pages, pdf: rendered.pdf });
    }
    assert.deepEqual((await mcp.tool('next_work', {})).claims, []);
    assert.deepEqual(mcp.stray, []);
    assert.deepEqual(await mcp.close(), { code: 0, signal: null });
    await fs.writeFile(path.join(manifest.data_dir, 'stdio-trace.json'), JSON.stringify(mcp.trace, null, 2), { mode: 0o600 });
    worker = await createServiceFromEnv({ env: manifest.env, configPath: manifest.files.config, releasePath: manifest.files.release, accountsPath: manifest.files.accounts, dataDir: manifest.data_dir });
    const result = await worker.drain({ send: true });
    assert.equal(result.dispatched, 7);
    const messages = (await worker.db.query('SELECT * FROM outbound_messages WHERE touch=1 ORDER BY account_id')).rows;
    assert.equal(messages.length, 7);
    assert.ok(messages.every(message => message.status === 'accepted' && message.simulated && message.provider_id.startsWith('mock-')));
    const packs = (await worker.db.query('SELECT * FROM packs ORDER BY id')).rows;
    assert.equal(packs.length, 7);
    report.database_versions = (await worker.db.query('SELECT m.id member_id,m.email_draft,v.version,v.card_id,v.ir_hash,v.checks,r.booklet_version reviewed_version FROM members m JOIN booklet_versions v ON v.member_id=m.id JOIN booklet_reviews r ON r.member_id=m.id AND r.verdict=$1', ['pass'])).rows.map(row => ({ member_id: row.member_id, version: row.version, card_id: row.card_id, ir_hash: row.ir_hash, reviewed_version: row.reviewed_version, draft_version: row.email_draft.booklet_version, checks_ok: row.checks.ok }));
    assert.equal(report.database_versions.length, 7);
    assert.ok(report.database_versions.every(row => row.version === 1 && row.reviewed_version === 1 && row.draft_version === 1 && row.checks_ok));
    browser = await chromium.launch({ ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
    const page = await browser.newPage();
    for (const pack of packs) {
      const customer = report.customers.find(item => item.pack_id === pack.id);
      assert.equal(pack.manifest.ir_hash, customer.saved.ir_hash);
      const cardVersion = release.master.pack_inputs.find(input => input.card_id === customer.category.card_id).card_version;
      assert.deepEqual(pack.manifest.card_ref, { release_id: manifest.release_id, card_version: cardVersion, pack_content_hash: manifest.pack_content_hash });
      const landing = await fetch(`${base}/p/${pack.token}`);
      assert.equal(landing.headers.get('x-cal-pack-id'), pack.id);
      assert.equal(landing.status, 200); await landing.body.cancel();
      assert.equal(pack.manifest.files.filter(file => file.kind === 'booklet_page').length, 6);
      assert.equal(pack.manifest.catalogue.version, manifest.brochure.version);
      assert.equal(pack.manifest.files.find(file => file.kind === 'catalogue_pdf').sha256, manifest.brochure.sha256);
      assert.deepEqual(pack.manifest.planned_feature_ids, []);
      for (const file of pack.manifest.files) {
        const response = await fetch(`${base}/p/${pack.token}/files/${file.name}`);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('etag'), `"${file.sha256}"`);
        assert.ok(response.headers.get('content-type').startsWith(file.mime.split(';')[0]));
        const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(hash(bytes), file.sha256);
        if (file.kind === 'catalogue_pdf') assert.equal(pdfPages(bytes), 10);
      }
      const guide = await fetch(`${base}/p/${pack.token}/catalogue`);
      const href = (await guide.text()).match(/<a href="([^"]+)"/)[1];
      assert.equal(hash(Buffer.from(await (await fetch(new URL(href, guide.url))).arrayBuffer())), manifest.brochure.sha256);
      const mail = messages.find(message => message.pack_id === pack.id);
      assert.deepEqual([...mail.payload.html.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]), Array.from({ length: 6 }, (_, i) => `${base}/p/${pack.token}/files/page-0${i + 1}.png`));
      assert.ok(mail.payload.text.includes('/files/catalogue.pdf') && mail.payload.replyTo.endsWith('@reply.example.invalid'));
      assert.ok(mail.payload.headers['List-Unsubscribe'].includes(mail.optout_token));
      assert.equal((await fetch(`${base}/u/${mail.optout_token}`)).status, 200);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 960 });
        for (const kind of ['landing', 'email']) {
          await page.goto(`${base}/p/${pack.token}`);
          if (kind === 'email') await page.setContent(`<html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="max-width:620px;margin:24px auto;padding:0 16px">${mail.payload.html}</body></html>`);
          const imageCheck = await page.evaluate(async () => {
            const images = [...document.images];
            for (const img of images) { img.loading = 'eager'; await img.decode(); }
            const colored = images.map(img => {
              const canvas = document.createElement('canvas'); canvas.width = 36; canvas.height = 48;
              const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, 36, 48);
              const pixels = ctx.getImageData(0, 0, 36, 48).data; let count = 0;
              for (let i = 0; i < pixels.length; i += 4) if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 245) count++;
              return count;
            });
            return { images: images.length, colored, overflow: document.documentElement.scrollWidth > innerWidth };
          });
          assert.equal(imageCheck.images, 6); assert.equal(imageCheck.overflow, false); assert.ok(imageCheck.colored.every(count => count > 25));
          report.browser_checks.push({ pack_id: pack.id, kind, width, ...imageCheck });
          if (pack.manifest.hero_card_id === 'GCAF') await page.screenshot({ path: path.join(manifest.data_dir, `GCAF-${kind}-${width}.png`), fullPage: true });
        }
      }
    }
    const target = messages[0];
    const reply = { provider_event_id: 'stdio-fixture-reply', type: 'email.received', data: { email_id: target.provider_id, text: '관심 있습니다. 상담하고 싶습니다.' }, created_at: new Date().toISOString() };
    await worker.ingestEvent(reply, { provider: 'fixture' });
    assert.equal((await worker.ingestEvent(reply, { provider: 'fixture' })).deduplicated, true);
    assert.equal((await worker.db.query('SELECT reply_paused FROM accounts WHERE id=$1', [target.account_id])).rows[0].reply_paused, true);
    assert.ok((await worker.db.query('SELECT status FROM outbound_messages WHERE account_id=$1 AND touch=2', [target.account_id])).rows.every(row => row.status === 'cancelled'));
    await worker.drain({ send: false });
    const followups = (await worker.db.query('SELECT * FROM outbound_messages WHERE touch=2 AND status<>$1', ['cancelled'])).rows;
    assert.equal(followups.length, 6);
    assert.ok(followups.every(message => (message.payload.html.match(/<img /g) ?? []).length === 0 && message.payload.text.includes('/files/catalogue.pdf')));
    assert.equal((await worker.drain({ send: true })).dispatched, 0);
    const repeated = await worker.batch();
    assert.equal(repeated.reused, true); assert.equal(repeated.batch.id, manifest.batch_id);
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM improvement_proposals')).rows[0].n, 7);
    report.metrics = await worker.metrics(); assert.deepEqual(report.metrics.planned_features, []);
    assert.equal(report.metrics.totals.sent, 7);
    assert.deepEqual(await sourceHashes(), before, 'the source used by this proof stayed unchanged');
    report.status = 'passed'; report.simulated_accepted = 7; report.reply_stop = true; report.repeat_dispatched = 0;
  } catch (error) { report.status = 'failed'; report.error = { code: error.code, message: error.message }; throw error; }
  finally {
    await mcp?.close(); await browser?.close(); await worker?.close();
    await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
    if (manifest) await fs.writeFile(path.join(manifest.data_dir, 'stdio-report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ evidence: manifest ? path.relative(root, manifest.data_dir) : null, status: report.status, customers: report.customers.length, browser_checks: report.browser_checks.length }));
  }
});

test('T38: approved GCAF and CR1 two-material packs cannot send before the initial user decision', { timeout: 240000 }, async () => {
  const source = await sourceHashes();
  const manifest = await prepareBookletMcpFixture({ cases: ['GCAF', 'CR1'], initialUserCheck: 10, env: process.env });
  const facts = await readJson(manifest.files['synthetic-facts']);
  const report = { status: 'running', source_sha256: source, transport: 'stdio', executor: 'hermes_mcp', native_vision: false, external_delivery: false, manifest };
  let mcp, worker;
  try {
    mcp = connect(manifest); await mcp.initialize(); const master = await loadMaster();
    for (const unused of manifest.cases) {
      const item = await toRender(mcp, manifest, facts);
      const rendered = await mcp.tool('render_booklet', { claim_id: item.saved.next_claim.claim_id });
      assert.equal(rendered.layout.passed, true);
      const reviewed = await mcp.tool('record_review', { claim_id: rendered.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: pass });
      const view = await mcp.tool('get_account', { claim_id: reviewed.next_claim.claim_id });
      await mcp.tool('save_email_draft', { claim_id: reviewed.next_claim.claim_id, draft: fixtureEmailDraft(view.booklet.ir, master, { format: 'booklet-6p' }) });
      await mcp.tool('mark_ready', { claim_id: reviewed.next_claim.claim_id });
    }
    assert.deepEqual(await mcp.close(), { code: 0, signal: null });
    await fs.writeFile(path.join(manifest.data_dir, 'stdio-trace.json'), JSON.stringify(mcp.trace, null, 2), { mode: 0o600 });
    worker = await createServiceFromEnv({ env: manifest.env, configPath: manifest.files.config, releasePath: manifest.files.release, accountsPath: manifest.files.accounts, dataDir: manifest.data_dir });
    assert.equal((await worker.drain({ send: true })).dispatched, 0);
    const checks = await worker.command('calibration-list');
    assert.deepEqual([checks.limit, checks.waiting, checks.approved, checks.rejected], [10, 2, 0, 0]);
    for (const pack of (await worker.db.query('SELECT manifest FROM packs')).rows) {
      assert.equal(pack.manifest.files.filter(file => file.kind === 'booklet_page').length, 6);
      assert.equal(pack.manifest.files.find(file => file.kind === 'catalogue_pdf').sha256, manifest.brochure.sha256);
    }
    assert.equal((await worker.db.query("SELECT count(*)::integer n FROM outbound_messages WHERE provider_id IS NOT NULL OR call_intent_at IS NOT NULL")).rows[0].n, 0);
    const [approved, rejected] = checks.messages;
    await worker.command('calibration-approve', { message_id: approved.message_id, note: 'Synthetic operator approval, not a real customer send' });
    await worker.command('calibration-reject', { message_id: rejected.message_id, reason: 'Synthetic operator rejection' });
    await assert.rejects(worker.command('calibration-approve', { message_id: approved.message_id }), { code: 'CALIBRATION_DECIDED' });
    await assert.rejects(worker.command('calibration-approve', { message_id: rejected.message_id }), { code: 'CALIBRATION_DECIDED' });
    assert.equal((await worker.drain({ send: true })).dispatched, 1);
    const messages = (await worker.db.query('SELECT id,status,provider_id,simulated FROM outbound_messages WHERE touch=1 ORDER BY id')).rows;
    assert.equal(messages.find(message => message.id === rejected.message_id).status, 'cancelled');
    const sent = messages.find(message => message.id === approved.message_id);
    assert.equal(sent.status, 'accepted'); assert.equal(sent.simulated, true); assert.ok(sent.provider_id.startsWith('mock-'));
    assert.equal((await worker.drain({ send: true })).dispatched, 0);
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM packs')).rows[0].n, 2);
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 2);
    assert.deepEqual(await sourceHashes(), source);
    report.status = 'passed'; report.initial_provider_calls = 0; report.simulated_accepted = 1; report.messages = messages;
  } catch (error) { report.status = 'failed'; report.error = { code: error.code, message: error.message }; throw error; }
  finally {
    await mcp?.close(); await worker?.close();
    await fs.writeFile(path.join(manifest.data_dir, 'calibration-proof.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ evidence: path.relative(root, manifest.data_dir), status: report.status, initial_user_check: true }));
  }
});

test('T23/T36: killing the actual stdio renderer stops renewal and resumes only the uncompleted stage', { timeout: 180000 }, async () => {
  const source = await sourceHashes();
  const leaseSeconds = 10;
  const manifest = await prepareBookletMcpFixture({ cases: ['GCAF'], claimLeaseSeconds: leaseSeconds, env: process.env });
  const facts = await readJson(manifest.files['synthetic-facts']);
  let mcp, worker;
  const evidence = { transport: 'stdio', executor: 'hermes_mcp', model: 'not_called', external_delivery: false, source_sha256: source, manifest };
  const open = () => createServiceFromEnv({ env: manifest.env, configPath: manifest.files.config, releasePath: manifest.files.release, accountsPath: manifest.files.accounts, dataDir: manifest.data_dir });
  try {
    mcp = connect(manifest); await mcp.initialize();
    const item = await toRender(mcp, manifest, facts);
    const pending = mcp.tool('render_booklet', { claim_id: item.saved.next_claim.claim_id }).then(value => ({ value }), error => ({ error }));
    const started = path.join(manifest.data_dir, 'booklets', item.member_id, 'v1');
    let observed = false;
    for (let i = 0; i < 200; i++) {
      if (await fs.access(started).then(() => true, () => false)) { observed = true; break; }
      assert.equal(mcp.child.exitCode, null, 'the observed renderer process is still live');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(observed, true, 'the renderer actually entered its output stage');
    evidence.killed_pid = mcp.child.pid;
    mcp.child.kill();
    assert.equal((await mcp.closed).signal, 'SIGTERM');
    assert.equal((await pending).error.code, 'STDIO_CLOSED');
    worker = await open();
    const prior = (await worker.db.query('SELECT owner,fence,lease_until,status,output FROM jobs WHERE id=$1', [item.saved.next_claim.job_id])).rows[0];
    assert.equal(prior.status, 'running'); assert.equal(prior.output, null);
    assert.equal((await worker.db.query('SELECT render FROM booklet_versions')).rows[0].render, null);
    await new Promise(resolve => setTimeout(resolve, (leaseSeconds + 1) * 1000));
    assert.deepEqual((await worker.db.query('SELECT owner,fence,lease_until,status,output FROM jobs WHERE id=$1', [item.saved.next_claim.job_id])).rows[0], prior, 'a terminated owner no longer renews or stores results');
    assert.equal((await worker.reconcile()).jobs.recovered, 1);
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM outbound_messages')).rows[0].n, 0);
    await worker.close(); worker = null;
    mcp = connect(manifest); await mcp.initialize();
    const replacement = (await mcp.tool('next_work', { stage: 'render' })).claims[0];
    assert.ok(replacement); assert.notEqual(replacement.claim_id, item.saved.next_claim.claim_id);
    await assert.rejects(mcp.tool('get_account', { claim_id: item.saved.next_claim.claim_id }), { code: 'CLAIM_INVALID' });
    const rendered = await mcp.tool('render_booklet', { claim_id: replacement.claim_id, claim_next: false });
    assert.equal(rendered.layout.passed, true);
    assert.equal(rendered.booklet_version, 1);
    assert.equal(rendered.next_stage, 'review');
    await mcp.close();
    worker = await open();
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM booklet_versions')).rows[0].n, 1);
    assert.equal((await worker.db.query('SELECT count(*)::integer n FROM outbound_messages')).rows[0].n, 0);
    evidence.prior = prior; evidence.replacement = replacement; evidence.rendered = rendered; evidence.status = 'passed';
    assert.deepEqual(await sourceHashes(), source);
  } catch (error) { evidence.status = 'failed'; evidence.error = { code: error.code, message: error.message }; throw error; }
  finally { await mcp?.close(); await worker?.close(); await fs.writeFile(path.join(manifest.data_dir, 'process-recovery.json'), JSON.stringify(evidence, null, 2), { mode: 0o600 }); }
});

test('T35/T36: separate MCP runs recover classify, writing, review and outreach without repeating earlier stages', { timeout: 300000 }, async () => {
  for (const target of ['classify', 'booklet_write', 'review', 'outreach']) {
    const manifest = await prepareBookletMcpFixture({ cases: ['GCAF'], claimLeaseSeconds: 1, env: process.env });
    let mcp, worker;
    const evidence = { target, manifest, transport: 'stdio', model: 'not_called', external_delivery: false };
    const open = () => createServiceFromEnv({ env: manifest.env, configPath: manifest.files.config, releasePath: manifest.files.release, accountsPath: manifest.files.accounts, dataDir: manifest.data_dir });
    try {
      mcp = connect(manifest); await mcp.initialize();
      const first = (await mcp.tool('next_work', { stage: 'research' })).claims[0];
      const facts = await readJson(manifest.files['synthetic-facts']);
      let state = await mcp.tool('record_facts', { claim_id: first.claim_id, facts: facts[first.account.id], final: true });
      if (target !== 'classify') {
        state = await mcp.tool('classify', { claim_id: state.next_claim.claim_id, subsegment_id: 'coffee_beverage' });
        state = await mcp.tool('run_orchard', { claim_id: state.next_claim.claim_id });
      }
      if (['review', 'outreach'].includes(target)) {
        state = await mcp.tool('save_booklet_profile', { claim_id: state.next_claim.claim_id, profile: state.draft.profile });
        state = await mcp.tool('render_booklet', { claim_id: state.next_claim.claim_id });
      }
      if (target === 'outreach') {
        state = await mcp.tool('record_review', { claim_id: state.next_claim.claim_id, booklet_version: 1, verdict: 'pass', lenses: pass });
        const view = await mcp.tool('get_account', { claim_id: state.next_claim.claim_id });
        await mcp.tool('save_email_draft', { claim_id: state.next_claim.claim_id, draft: fixtureEmailDraft(view.booklet.ir, await loadMaster(), { format: 'booklet-6p' }) });
      }
      const previous = state.next_claim;
      assert.equal(previous.stage, target);
      await mcp.close();
      worker = await open();
      const counts = (await worker.db.query("SELECT stage,count(*)::integer n FROM jobs WHERE status='succeeded' GROUP BY stage ORDER BY stage")).rows;
      await new Promise(resolve => setTimeout(resolve, 1400));
      assert.equal((await worker.reconcile()).jobs.recovered, 1);
      await worker.close(); worker = null;
      mcp = connect(manifest); await mcp.initialize();
      const resumed = (await mcp.tool('next_work', { stage: target })).claims[0];
      assert.ok(resumed); assert.equal(resumed.member_id, first.member_id);
      assert.notEqual(resumed.claim_id, previous.claim_id);
      await assert.rejects(mcp.tool('get_account', { claim_id: previous.claim_id }), { code: 'CLAIM_INVALID' });
      const view = await mcp.tool('get_account', { claim_id: resumed.claim_id });
      assert.equal(view.stage, target);
      let finished;
      if (target === 'classify') finished = await mcp.tool('classify', { claim_id: resumed.claim_id, subsegment_id: 'coffee_beverage', claim_next: false });
      if (target === 'booklet_write') finished = await mcp.tool('save_booklet_profile', { claim_id: resumed.claim_id, profile: view.draft.profile, claim_next: false });
      if (target === 'review') finished = await mcp.tool('record_review', { claim_id: resumed.claim_id, booklet_version: 1, verdict: 'pass', lenses: pass, claim_next: false });
      if (target === 'outreach') { assert.equal(view.email_draft.booklet_version, 1); finished = await mcp.tool('mark_ready', { claim_id: resumed.claim_id }); }
      assert.equal(finished.completed, true);
      await mcp.close();
      worker = await open();
      const nowCounts = (await worker.db.query("SELECT stage,count(*)::integer n FROM jobs WHERE status='succeeded' GROUP BY stage ORDER BY stage")).rows;
      assert.deepEqual(nowCounts.filter(item => item.stage !== target), counts);
      assert.equal((await worker.db.query('SELECT count(*)::integer n FROM outbound_messages')).rows[0].n, 0);
      evidence.status = 'passed'; evidence.previous = previous; evidence.resumed = resumed; evidence.finished = finished;
    } catch (error) { evidence.status = 'failed'; evidence.error = { code: error.code, message: error.message }; throw error; }
    finally { await mcp?.close(); await worker?.close(); await fs.writeFile(path.join(manifest.data_dir, 'stage-recovery.json'), JSON.stringify(evidence, null, 2), { mode: 0o600 }); }
  }
});
