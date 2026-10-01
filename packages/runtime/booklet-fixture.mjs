import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture } from '../discovery/index.mjs';
import { loadMaster } from '../master/index.mjs';
import { masterRelease } from '../master/release.mjs';
import { YamlPackRepository } from '../booklet/infrastructure/yaml-pack-repository.mjs';
import { APPROVED_BROCHURE_PIN } from '../booklet/product-brochure/render.mjs';
import { fixtureFacts } from '../prep/fixture.mjs';
import { createServiceFromEnv } from './bootstrap.mjs';
import { hash, requireValue } from '../core/util.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BOOKLET_FIXTURE_CASES = Object.freeze(['GCAF', 'GRET', 'GFIT', 'GBEA', 'GEDU', 'GHOM', 'CR1']);

// Shared synthetic inputs for the preview, real stdio tests and the Windows Hermes run.
export async function loadBookletFixture({ cases = BOOKLET_FIXTURE_CASES, executor = 'hermes_mcp', now = new Date(), publicBaseUrl = 'http://127.0.0.1:4318', claimLeaseSeconds = 1800 } = {}) {
  requireValue(Array.isArray(cases) && cases.length > 0 && new Set(cases).size === cases.length && cases.every(id => BOOKLET_FIXTURE_CASES.includes(id)), 'Choose supported, distinct booklet fixture cases', 'INVALID_FIXTURE_CASE');
  requireValue(['fixture', 'hermes_mcp'].includes(executor), 'A booklet fixture needs a supported executor', 'INVALID_INPUT');
  requireValue(Number.isInteger(claimLeaseSeconds) && claimLeaseSeconds >= 1 && claimLeaseSeconds <= 86400, 'Invalid fixture Hermes lease length', 'INVALID_INPUT');
  const url = new URL(publicBaseUrl);
  requireValue(url.protocol === 'http:' && url.hostname === '127.0.0.1' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/', 'Booklet fixtures require a loopback HTTP origin', 'FIXTURE_ONLY');
  const master = await loadMaster();
  const catalog = JSON.parse(await fs.readFile(path.join(ROOT, 'fixtures/booklet/general/catalog.json'), 'utf8'));
  const snapshot = await new YamlPackRepository({ root: ROOT }).snapshot(cases);
  const release = masterRelease(master, { mode: 'fixture', packInputs: snapshot.inputs });
  const guide = JSON.parse(await fs.readFile(path.join(ROOT, 'output/pdf/product-brochure/manifest.json'), 'utf8'));
  requireValue(guide.passed === true && guide.pages === 10 && guide.version === APPROVED_BROCHURE_PIN.version && guide.files?.find(file => file.kind === 'brochure_pdf')?.sha256 === APPROVED_BROCHURE_PIN.sha256, 'The fixture must use the existing approved brochure, not adopt a new digest', 'PRODUCT_BROCHURE_VERSION_CHANGED');
  requireValue(hash(await fs.readFile(path.join(ROOT, 'output/pdf/product-brochure/product-brochure.pdf'))) === APPROVED_BROCHURE_PIN.sha256, 'The approved brochure bytes changed', 'ARTIFACT_CHANGED');
  requireValue(guide.source_sha256 === hash(await fs.readFile(path.join(ROOT, 'fixtures/booklet/product-brochure/content.json'))) && guide.renderer_sha256 === hash(await fs.readFile(path.join(ROOT, 'packages/booklet/product-brochure/html.mjs'))), 'The brochure needs a fresh approved source and renderer', 'PRODUCT_BROCHURE_STALE');
  const categories = cases.map(id => {
    const card = snapshot.entries.get(id).card;
    const general = catalog.find(item => item.card_id === id);
    return { card_id: id, industry_id: card.industry_id, segment_id: card.segment_id, entity_role: card.perspective,
      label: general?.label ?? '소매 가맹점', color: general?.color ?? '#A24E3B', observed: general?.observed ?? '가상 편의점의 교대 근무표와 출근 확인을 대화방에서 따로 확인하는 상황입니다.' };
  });
  const industries = [...new Set(categories.map(item => item.industry_id))];
  const { config } = await loadFixture({ now });
  config.campaign_id = 'fixture-booklet-' + hash(cases).slice(0, 12);
  Object.assign(config.releases, { proposal_format: 'booklet-6p', summary_total_pages: 6, product_release_id: release.id, industry_pack_release_ids: Object.fromEntries(industries.map(id => [id, release.industry_packs[id].id])), material_selection: { mode: 'pinned', channel: 'fixture', pinned_release_ids: Object.fromEntries(industries.map(id => [id, release.material.id])) } });
  Object.assign(config.audience, { industry_ids: industries, max_new_accounts_per_week: cases.length });
  config.agents = { ...config.agents, executor };
  config.orchard = { repository_analysis: 'per_commit' };
  config.runtime.hermes_claim_lease_seconds = claimLeaseSeconds;
  config.models.jev_rollout = 'disabled';
  Object.assign(config.budgets, { hermes_stage_reservation: 0.02, max_harness_customer_reservation: 0.02, max_account_ai_spend: 1, max_batch_ai_spend: cases.length, max_monthly_variable_spend: 25 });
  config.booklet = { product_brochure_version: APPROVED_BROCHURE_PIN.version, product_brochure_sha256: APPROVED_BROCHURE_PIN.sha256, sender: { company: '가상 발신 회사', contact: 'fixture@example.invalid' }, approved_cards: Object.fromEntries(industries.map(id => [id, categories.filter(item => item.industry_id === id).map(item => item.card_id)])) };
  config.delivery.initial_user_check_sends = 0;
  const at = new Date(now).toISOString(), date = at.slice(0, 10);
  const accounts = categories.map(item => {
    const name = `가상 ${item.label} 사업장`, website = `https://${item.card_id.toLowerCase()}.example.invalid/`;
    return { id: 'booklet-' + item.card_id.toLowerCase(), name, industry_id: item.industry_id, subsegment_id: item.segment_id, website, email: `owner@${item.card_id.toLowerCase()}.example.invalid`, store_count: 1, identity_verified: true, fixture_only: true, collected_at: at,
      facts: [{ id: 'public-fixture', text: `${name}의 합성 프로필`, source_url: website, as_of_date: date, synthetic: true }],
      fixture_facts: [{ kind: 'observation', text: `${name}의 공개 운영 정보 (가상)` },
        item.entity_role === 'franchisee' ? { kind: 'franchisee_of', value: '가상 편의점 브랜드', text: `${name}은 가상 편의점 브랜드의 가맹점입니다.` } : { kind: 'franchise_disclosure_absent', value: '독립 사업장', text: `${name} 독립 사업장 확인 (가상)` },
        { kind: 'store_count', value: 1, text: `${name}은 사업장 1곳을 운영합니다.`, as_of_date: date }, { kind: 'brand_color', value: item.color, text: `${name}의 가상 브랜드 색` }, { kind: 'observation', text: item.observed },
        ...(item.card_id === 'CR1' ? [{ kind: 'business_hours', value: '오전 6시부터 밤 12시까지', text: `${name}은 오전 6시부터 밤 12시까지 운영합니다.`, as_of_date: date }] : [])],
      eligibility: { allowed: true, policy_version: config.delivery.channel_policy_version, valid_until: new Date(new Date(now).getTime() + 30 * 86400000).toISOString(), evidence_ref: 'fixture:synthetic-consent' } };
  });
  const facts = Object.fromEntries(accounts.map(account => [account.id, fixtureFacts(account, now).map(({ synthetic: _synthetic, ...fact }) => fact)]));
  return { config, release, accounts, facts, categories, master, now: at, env: { CAL_MODE: 'fixture', CAL_PUBLIC_BASE_URL: url.origin, CAL_FROM_EMAIL: 'Fixture <fixture@example.invalid>', CAL_REPLY_DOMAIN: 'reply.example.invalid' } };
}

export async function prepareBookletMcpFixture({ dataDir, cases, now = new Date(), env = {}, publicBaseUrl, initialUserCheck = 0, claimLeaseSeconds } = {}) {
  requireValue(Number.isInteger(initialUserCheck) && initialUserCheck >= 0, 'Invalid fixture user-check count', 'INVALID_INPUT');
  const fixture = await loadBookletFixture({ cases, now, publicBaseUrl, claimLeaseSeconds });
  fixture.config.delivery.initial_user_check_sends = initialUserCheck;
  if (!dataDir) {
    const base = path.join(ROOT, 'runtime/cal-mcp-v0.8');
    await fs.mkdir(base, { recursive: true });
    dataDir = await fs.mkdtemp(path.join(base, 'fixture-'));
  }
  const folder = path.resolve(dataDir);
  await fs.mkdir(folder, { recursive: true });
  requireValue((await fs.readdir(folder)).length === 0, 'Prepare into an empty fixture folder; existing work is not overwritten', 'FIXTURE_EXISTS');
  const files = {};
  for (const [name, body] of Object.entries({ config: fixture.config, release: fixture.release, accounts: fixture.accounts, 'synthetic-facts': fixture.facts })) {
    files[name] = path.join(folder, `${name}.json`);
    await fs.writeFile(files[name], JSON.stringify(body, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  const runtimeEnv = { ...fixture.env, ...(env.CAL_STOREMANAGER_ROOT ? { CAL_STOREMANAGER_ROOT: env.CAL_STOREMANAGER_ROOT } : {}), ...(env.CAL_BROWSER_EXECUTABLE ? { CAL_BROWSER_EXECUTABLE: env.CAL_BROWSER_EXECUTABLE } : {}) };
  const service = await createServiceFromEnv({ env: runtimeEnv, configPath: files.config, releasePath: files.release, accountsPath: files.accounts, dataDir: folder, clock: () => new Date(fixture.now) });
  let batch;
  try {
    batch = (await service.batch()).batch;
    await service.drain({ send: false });
    const stages = (await service.db.query('SELECT stage,executor,status FROM jobs ORDER BY stage')).rows;
    requireValue(stages.filter(job => job.stage === 'research' && job.executor === 'hermes' && job.status === 'queued').length === fixture.accounts.length && stages.every(job => job.stage === 'enrich' || job.stage === 'research'), 'Fixture preparation must stop before Hermes research', 'FIXTURE_PREPARATION_FAILED');
  } finally { await service.close(); }
  const manifest = { schema: 'cal-booklet-mcp-fixture/v1', mode: 'fixture', executor: 'hermes_mcp', transport: 'stdio', external_delivery: false, synthetic: true, created_at: fixture.now, campaign_id: fixture.config.campaign_id, batch_id: batch.id, data_dir: folder, files,
    cases: fixture.categories, env: runtimeEnv, config_hash: hash(fixture.config), release_id: fixture.release.id, pack_content_hash: fixture.release.master.pack_content_hash, brochure: APPROVED_BROCHURE_PIN };
  await fs.writeFile(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return manifest;
}
