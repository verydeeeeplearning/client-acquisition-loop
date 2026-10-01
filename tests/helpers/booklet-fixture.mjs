// Shared fixture for work contract 3 tests: one fictional cafe headquarters, a master
// release from master/, and a renderer stand-in that writes six pages and a PDF.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { openDatabase, migrate } from '../../packages/db/index.mjs';
import { loadFixture, normalizeAccounts } from '../../packages/discovery/index.mjs';
import { registerRelease, upsertAccounts, createBatch } from '../../packages/core/store.mjs';
import { createService } from '../../packages/core/engine.mjs';
import { hash } from '../../packages/core/util.mjs';
import { loadMaster } from '../../packages/master/index.mjs';
import { masterRelease } from '../../packages/master/release.mjs';
import { createPrepService } from '../../packages/prep/service.mjs';
import { LocalArtifactStore } from '../../packages/providers/storage.mjs';

export const now = new Date('2026-09-28T03:00:00Z');
export const master = await loadMaster();
export const researchFacts = [
  { id: 'F1', kind: 'franchise_disclosure', value: '정보공개서 등록', text: '공정위 가맹사업 정보공개서 등록(가상)', source_url: 'https://franchise.example.go.kr/sodam', quote: '소담커피 정보공개서', collected_at: '2026-09-27T09:00:00+09:00' },
  { id: 'F2', kind: 'store_count', value: 32, text: '가맹점 32곳 운영(가상)', source_url: 'https://sodam.example.com/stores', quote: '전국 32개 매장', collected_at: '2026-09-27T09:00:00+09:00', as_of_date: '2026-09-01' },
  { id: 'F3', kind: 'recent_menu', value: '밤라떼', text: '가을 신메뉴 밤라떼 출시(가상)', source_url: 'https://sodam.example.com/menu', quote: '가을 신메뉴 밤라떼', collected_at: '2026-09-27T09:00:00+09:00' },
];
export const passLenses = Object.fromEntries(['industry', 'concept', 'customer', 'image'].map(lens => [lens, { verdict: 'pass', notes: [] }]));
export const emailDraft = {
  subject: '소담커피 본사 제안 · 신메뉴 기준',
  summary: ['신메뉴 기준은 한 번 배포하고, 연락은 미적용 매장에만 합니다.', '매출이 줄어든 매장의 원인을 회원 재방문율로 먼저 확인합니다.', '한 매장의 불만이 다른 매장에서 반복되기 전에 기준을 고칩니다.'],
  pilot_line: '매장 3곳에서 8주 동안 파일럿으로 먼저 확인합니다.',
  call_to_action: '제안 책자와 가상 체험 보기',
  followup_subject: '다시 안내드립니다 · 소담커피 제안',
  followup_opening: '지난번 보내 드린 제안 책자를 한 번 더 안내드립니다.',
};

export async function tempDir(t, name) {
  const directory = await mkdtemp(path.join(tmpdir(), `cal-${name}-`));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

// passes(renderCount) decides whether a render has layout problems.
export function fakeRenderer(log, passes = () => true) {
  return async ({ ir, outputDir, name = 'booklet' }) => {
    log.push(ir);
    await fs.mkdir(outputDir, { recursive: true });
    const files = [];
    const write = async (file, kind, mime, body) => { const full = path.join(outputDir, file); await fs.writeFile(full, body); files.push({ name: file, kind, mime, path: full, sha256: hash(body) }); };
    for (let page = 1; page <= 6; page++) await write(`${name}-page-0${page}.png`, 'booklet_page', 'image/png', Buffer.from(`page ${page} ${hash(ir)}`));
    await write(`${name}.pdf`, 'booklet_pdf', 'application/pdf', Buffer.from(`%PDF fake ${hash(ir)}`));
    const passed = passes(log.length);
    const problems = passed ? [] : [{ page: 1, kind: 'headline_too_wide', selector: 'h1', detail: 'fake overflow' }];
    return { files, layout: { passed, problems, instructions: passed ? [] : ['1쪽 제목의 줄바꿈 위치를 바꿔 주세요.'], layout: [], pdf_pages: 6, font: { family: 'Pretendard', source: 'test', sha256: 'test' } }, html: '' };
  };
}

// A catalogue stand-in with the file names and kinds of renderCatalogue.
export function fakeCatalogue(log = []) {
  return async ({ role, cacheDir }) => {
    log.push(role);
    const directory = path.join(cacheDir, `${role}-fake`);
    await fs.mkdir(directory, { recursive: true });
    const files = [];
    for (const [name, kind, mime] of [['catalogue.pdf', 'catalogue_pdf', 'application/pdf'], ['catalogue.html', 'catalogue_html', 'text/html; charset=utf-8']]) {
      const body = Buffer.from(`${name} ${role}`);
      // Parallel renders share this directory while other companies hash the files, so
      // each file is replaced in one step, like the staged cache of renderCatalogue.
      const staged = path.join(directory, `.${name}.${Math.random().toString(36).slice(2)}`);
      await fs.writeFile(staged, body);
      try {
        await fs.rename(staged, path.join(directory, name));
      } catch (error) {
        // Windows refuses to replace a file that another render is hashing. The body is the same for every render
        // of this role, so the first writer's file stays, as renderCatalogue keeps the first finished directory.
        await fs.rm(staged, { force: true });
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      }
      files.push({ name, kind, mime, path: path.join(directory, name), sha256: hash(body) });
    }
    return { role, files, layout: { passed: true, problems: [], pdf_pages: 10 }, reused: log.filter(item => item === role).length > 1 };
  };
}

// A minimal MCP client over handle(): initialize once, then call tools by name.
export async function connectMcp(server) {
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

// A delivery stand-in that accepts every message and keeps what it was given.
export function fakeProvider(log = []) {
  return { sent: log, send: async payload => { log.push(payload); return { status: 'accepted', provider_id: `fixture-provider-${log.length}`, accepted_at: now.toISOString() }; } };
}

// count > 1 seeds that many fictional headquarters in one batch. realRender uses the
// Playwright booklet and catalogue renderers instead of the stand-ins.
export async function seedBooklet(t, { executor = 'hermes_mcp', reservation = 0.02, account: overrides = {}, count = 1, passes, orchard, configure, provider, realRender = false, prepOptions = {}, release: suppliedRelease } = {}) {
  const db = await openDatabase({ mode: 'fixture' });
  t.after(() => db.close());
  await migrate(db);
  const release = suppliedRelease ?? masterRelease(master, { mode: 'fixture' });
  const fixture = await loadFixture({ now });
  const config = structuredClone(fixture.config);
  config.campaign_id = 'fixture-booklet';
  config.audience.industry_ids = ['cafe_restaurant'];
  config.audience.max_new_accounts_per_week = count;
  Object.assign(config.releases, { proposal_format: 'booklet-v1', summary_total_pages: 6, product_release_id: release.id, industry_pack_release_ids: { cafe_restaurant: release.industry_packs.cafe_restaurant.id } });
  config.agents = { ...config.agents, executor };
  config.orchard = { repository_analysis: 'per_commit' };
  config.budgets.hermes_stage_reservation = reservation;
  configure?.(config);
  const account = {
    id: 'fictional-sodam-hq', name: '소담커피', industry_id: 'cafe_restaurant', subsegment_id: 'coffee_beverage', website: 'https://sodam.example.com/', email: 'ops@sodam.example.com', store_count: 32, identity_verified: true, brands: [],
    fixture_facts: [
      { kind: 'franchise_disclosure', value: '정보공개서 등록', text: '공정위 가맹사업 정보공개서 등록(가상)' },
      { kind: 'store_count', value: 32, text: '가맹점 32곳 운영(가상)', as_of_date: '2026-09-01' },
      { kind: 'recent_menu', value: '밤라떼', text: '가을 신메뉴 밤라떼 출시(가상)' },
    ],
    ...overrides,
  };
  const records = Array.from({ length: count }, (_, index) => count === 1 ? account : { ...account, id: `${account.id}-${index + 1}`, name: `${account.name} ${index + 1}`, email: `ops${index + 1}@sodam.example.com` });
  const { accounts } = normalizeAccounts(records.map(record => ({ ...record, collected_at: now.toISOString(), facts: [{ id: 'W1', text: '가상 검증 데이터입니다.', source_url: record.website, as_of_date: '2026-09-01', synthetic: true }], eligibility: { allowed: true, policy_version: config.delivery.channel_policy_version, valid_until: '2026-10-25T00:00:00Z', evidence_ref: 'fixture:synthetic-consent' } })));
  await registerRelease(db, release);
  await upsertAccounts(db, accounts, now);
  const { batch } = await createBatch(db, config, { now });
  const dataDir = await tempDir(t, 'prep');
  const renders = [];
  const catalogues = [];
  const renderers = realRender ? {} : { renderer: fakeRenderer(renders, passes), catalogueRenderer: fakeCatalogue(catalogues) };
  const env = { CAL_PUBLIC_BASE_URL: 'http://127.0.0.1:4318', ...(process.env.CAL_BROWSER_EXECUTABLE ? { CAL_BROWSER_EXECUTABLE: process.env.CAL_BROWSER_EXECUTABLE } : {}) };
  const store = new LocalArtifactStore({ root: path.join(dataDir, 'store') });
  const service = createService({ db, config, dataDir, env, store, provider, clock: () => now, renderPdf: false, ...(realRender ? {} : { bookletRenderer: renderers.renderer, catalogueRenderer: renderers.catalogueRenderer }) });
  const prep = createPrepService({ db, dataDir, env, clock: () => now, ...renderers, ...(orchard ? { orchard } : {}), ...prepOptions });
  return { db, config, batch, dataDir, env, store, ...renderers, renders, catalogues, service, prep, release };
}
