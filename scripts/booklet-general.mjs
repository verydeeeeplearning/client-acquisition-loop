import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse, stringify } from 'yaml';
import { createBookletService } from '../packages/booklet/infrastructure/booklet-service.mjs';
import { attachParticle } from '../packages/booklet/domain/korean.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'fixtures/booklet/general');
const roles = ['promise', 'pain', 'after', 'method', 'reassure', 'start'];
const sceneKeys = ['before', 'after', 'photos'];
const conditional = (yes, no) => ({ $if: '$is_fictional', $then: yes, $else: no });
const label = '예시 화면 · 가상 데이터';
const mascot = slot => ({ slot, asset: 'R6' });

export const readGeneralCatalogue = () => fs.readFile(path.join(source, 'catalog.json'), 'utf8').then(JSON.parse);

export function buildGeneralCard(spec) {
  const captionIcons = ['photo_call', 'customer', 'calendar'];
  const rows = spec.rows.map((reason, index) => ({ store: 'A{SITE}', reason, action: spec.actions[index] }));
  const footer = spec.review_only ? '마이파이소 · 내부 운영 검토용' : '마이파이소 · 업종 공통 안내';
  const pages = roles.map((role, index) => ({ number: index + 1, role, headline: spec.headlines[index], emphasis: index === 2 ? spec.headlines[index][1].replace(/\.$/, '') : '' }));
  Object.assign(pages[0], {
    mascot: mascot('brand_lockup'),
    descriptor: spec.descriptor ? `프랜차이즈와 ${attachParticle(spec.descriptor, '을/를')} 위한 AI 운영 담당자` : '소규모 팀을 위한 내부 운영 확인 도구',
    support: conditional(spec.support, `{brand}의 ${spec.scope}를 확인합니다.`),
    cta: spec.cta.replace('\n', ' '),
    visual: { kind: 'phone', example_label: label, screen: {
      kind: 'overview', app_title: '오늘', org: '{brand}', card_title: spec.screen_title, standard: spec.standard,
      total: 6, pending_cells: [2, 5], done_label: '완료', pending_label: spec.pending_label, rows: '{=rows_brief}',
    } },
  });
  Object.assign(pages[1], {
    mascot: null,
    observed: { $if: '$observed_note', $then: { text: '{=slots.observed_note.text}', evidence_ids: '{=slots.observed_note.fact_ids}' }, $else: { text: spec.observed, evidence_ids: [] } },
    visual: { kind: 'scene', scene: 'before', example_label: '예시 장면 · 가상 상황', screen: {
      kind: 'group_chat', title: spec.screen_title, notice: '[공지] 담당 업무의 확인 결과를 남겨 주세요.',
      messages: [{ from: 'A{SITE}', photo: 'left' }, ...spec.chat.map(text => ({ from: 'A{SITE}', text })), { from: 'A{SITE}', photo: 'right' }],
    } },
    captions_title: spec.pain_caption, captions: spec.pain_items.map((text, index) => ({ icon: captionIcons[index], text })),
  });
  Object.assign(pages[2], {
    mascot: mascot('guide'), guide: { name: '파이소 · 마이파이소의 오늘 브리핑 기능', text: spec.after_guide },
    visual: { kind: 'scene_with_phone', scene: 'after', scene_label: '예시 장면', example_label: label, screen: {
      kind: 'status', title: spec.screen_title, standard: spec.standard,
      stats: [{ label: '등록 항목', value: '6' }, { label: '완료', value: '4', tone: 'done' }, { label: spec.pending_label, value: '2', tone: 'wait' }],
      list_title: '확인할 기록', rows: '{=rows_brief}', progress: { label: '처리 확인', done: 4, total: 6, due: '담당자 확인 전' }, action: '확인할 기록 검토',
    } },
    callouts: spec.callouts.map((text, index) => ({ n: index + 1, target: ['stats', 'list', 'progress'][index], text })),
  });
  Object.assign(pages[3], {
    mascot: mascot('step_actor'), context: spec.context, example_label: label,
    steps: [
      { n: 1, actor: '파이소', actor_sub: '오늘 브리핑', actor_kind: 'mascot', caption: spec.steps[0], screen: { kind: 'brief', title: '오늘 브리핑', time: '오늘 09:00', headline: spec.screen_title, rows: '{=rows_items}' } },
      { n: 2, actor: spec.owner, actor_kind: 'hq', caption: spec.steps[1], screen: { kind: 'approval', title: '담당 업무 확인', badge: '확인 대기', sub: `파이소 표시 · ${spec.owner} 검토`, stores: '{=rows}', buttons: ['보류', '배정'] } },
      { n: 3, actor: spec.staff, actor_kind: 'store', caption: spec.steps[2], screen: { kind: 'checklist', title: '오늘 할 일', badge: '완료', task: spec.screen_title, meta: `${spec.owner} 배정 · 확인 항목`, items: spec.step_items } },
    ],
    support: spec.method_support,
  });
  Object.assign(pages[4], {
    mascot: mascot('app_tile'),
    coexist: [{ kind: 'chat', title: spec.existing_title, text: spec.existing_text }, { kind: 'app', title: '마이파이소', text: spec.app_text }],
    qa_title: '도입 전에 확인할 질문', qa: spec.qa, answer_mark: 'A',
  });
  Object.assign(pages[5], {
    mascot: mascot('signoff'), timeline: [{ name: '준비', duration: '2주', weeks: 2 }, { name: '운영', duration: '6주', weeks: 6 }],
    conditions: spec.conditions, metrics_title: spec.review_only ? '적합성 검토 후 확인할 기록' : '파일럿 동안 확인할 기록',
    metrics: spec.metrics.map((text, index) => ({ icon: ['calendar_check', 'phone', 'clock'][index], text })),
    cta: spec.cta, cta_detail: spec.cta_detail, contact_note: '적용할 업무·담당자·정보 범위는 시작 전에 협의합니다.',
    qr: conditional(null, { label: '예시 화면 체험', placeholder: '[QR 코드 자리]' }),
    link: conditional(null, { label: '기능 설명 자료', placeholder: '[기능 설명 링크]' }),
    footer: conditional('{footer}', '{footer} · {sender.contact}'),
  });
  return {
    schema: 'cal-booklet-card/v0.1', id: spec.card_id, industry_id: spec.industry_id, segment_id: spec.segment_id,
    segment_variants: spec.segment_variants, perspective: 'independent_business', status: 'draft', version: 1,
    approval_note: spec.review_only ? '업종 적합성 보류를 유지하는 내부 운영 검토용 초안이다.' : '제공 중 기능으로 구성한 업종 공통 운영자용 초안이다.',
    source: { frame: `docs/master/frames/${spec.industry_id}-v0.2.md`, catalogue: 'fixtures/booklet/general/catalog.json' },
    features_used: spec.features,
    scenes: Object.fromEntries(sceneKeys.map(key => [key, `scenes/${spec.card_id}/${key}.jpg`])),
    slots: { brand: { label: '자료 대상', required: true }, site: { label: '사업장 낱말' }, observed_note: { label: '확인한 운영 상황', needs_text: true } },
    derive: {
      SITE: { fn: 'coalesce', args: ['$site', '$pack.site_default'] }, rows,
      rows_brief: { fn: 'pick', args: ['$rows', ['store', 'reason']] }, rows_items: { fn: 'pick', args: ['$rows', { store: 'store', item: 'reason' }] },
      footer: conditional(footer, '{sender.company}'),
    },
    ir: {
      schema: 'booklet-6p-ir/v0.1-draft', status: conditional('renderer_test_fictional', 'sample_real_company'),
      structure: 'docs/customer-booklet-6p-structure-v0.1.md',
      master: { concept_charter: 'docs/master/concept-charter-v0.1.md', feature_ledger: 'docs/master/feature-ledger-v0.1.md', frame: `docs/master/frames/${spec.industry_id}-v0.2.md` },
      terms: { site: '{SITE}', tabs: ['오늘', '업무', '{SITE}', '설정'], ...(spec.descriptor ? { descriptor_noun: spec.descriptor } : {}), avoid: spec.site === '매장' ? [] : ['매장'] },
      company: {
        name: '{brand}', is_fictional: '{=is_fictional}', entity_role: '{=card.perspective}', industry_id: '{=card.industry_id}', segment_id: '{=card.segment_id}', facts: '{=facts}',
        brand_design: { $if: '$brand_colors', $then: { colors: '{=brand_colors}', logo: null, note: '일반본의 색은 편집용 가상 색이다. 실제 고객 자료는 확인된 공식 색을 사용한다.' }, $else: null },
      },
      personalization: [{ $slot: 'brand', label: '자료 대상' }, { $slot: 'site', label: '사업장 낱말' }, { $slot: 'observed_note', label: '운영 상황', value: '{=slots.observed_note.text}' }],
      approved_values: [
        { phrase: `${spec.site} 1곳`, source: '업종 프레임의 운영자 단독 파일럿 범위. 전문 서비스는 적합성 검토 범위다.' },
        { phrase: '8주', source: '파일럿 준비 2주와 운영 6주' }, { phrase: '2주', source: '파일럿 준비 기간' }, { phrase: '6주', source: '파일럿 운영 기간' },
        { phrase: '무상', source: '독립 운영자 자료의 승인된 파일럿 조건' },
      ],
      sender: '{=sender}', cards: { hero: '{=card.id}' }, features_used: '{=card.features_used}',
      assets: {
        mascot: { id: 'R6', file: '{=assets.shared.R6}', status: '브랜드 가이드 확정 전 시안' },
        scenes: {
          before: '{=assets.scenes.before}', after: '{=assets.scenes.after}', photos: '{=assets.scenes.photos}',
          photos_crops: { size: [1400, 933], left: [0, 0, 700, 933], right: [700, 0, 1400, 933], meaning: { left: spec.rows[0], right: spec.rows[1] } },
          generator: 'OpenAI 이미지 생성',
        },
        review: sceneKeys.map(asset => ({ asset, depicts_customer_product: false, status: 'pending', human_check: '사람·브랜드·읽을 수 있는 글자와 제공 범위를 넘는 표현이 없는지 확인' })),
      },
      chrome: { wordmark: '마이파이소', context: spec.review_only ? '{brand} · 내부 운영 검토용' : '{brand} · 업종 공통 안내', footer: '{footer}' },
      pages,
    },
  };
}

export function generalProfiles(spec) {
  const names = [spec.review_only ? '전문 서비스' : spec.label, `가상다온${spec.site}`, `가상늘봄${spec.site}`];
  return names.map((name, index) => ({
    schema: 'cal-booklet-profile/v0.1', is_fictional: true, note: index === 0 ? '특정 고객사가 아닌 업종 공통본이다. 색과 업무 상황은 편집용 예시다.' : '범용 카드 재사용을 검사하는 가상 고객이다.',
    values: { brand: { value: name, fact_ids: ['F1'] }, ...(index < 2 ? { observed_note: { value: spec.scope, text: spec.observed, fact_ids: ['F2'] } } : {}) },
    ...(index < 2 ? { brand_design: { colors: [{ hex: spec.color, role: 'primary', fact_ids: ['F3'], where: '고객 브랜드가 아닌 일반본 편집 색' }] } } : {}),
    facts: [
      { id: 'F1', kind: 'brand_name', value: name, text: `${name}은 실제 고객사가 아닌 공통 자료 또는 가상 재사용 예시다.`, source_url: `https://example.org/cal/general/${spec.industry_id}` },
      { id: 'F2', kind: 'operating_example', value: spec.scope, text: spec.observed, source_url: `https://example.org/cal/general/${spec.industry_id}` },
      { id: 'F3', kind: 'brand_color', value: spec.color, text: `공통본의 편집용 가상 색은 ${spec.color}다.`, source_url: `https://example.org/cal/general/${spec.industry_id}` },
    ],
  }));
}

async function packFor(spec) {
  const file = path.join(root, 'master/packs', spec.industry_id, 'pack.yaml');
  const current = await fs.readFile(file, 'utf8').then(parse, error => { if (error.code === 'ENOENT') return null; throw error; });
  return current ?? {
    schema: 'cal-booklet-pack/v0.1', industry_id: spec.industry_id, label: spec.label.split(' · ')[0], frame: `docs/master/frames/${spec.industry_id}-v0.2.md`, count_unit: '곳',
    site_nouns: { franchise_headquarters: spec.site, franchisee: spec.site, independent_business: spec.site }, descriptor_noun: spec.descriptor ?? spec.site, cards: [spec.card_id],
  };
}

export async function buildGeneralBooklets({ dataDir = path.join(root, 'runtime/booklet-general'), outputDir = path.join(root, 'output/pdf/smb-general'), industry } = {}) {
  dataDir = path.resolve(dataDir);
  outputDir = path.resolve(outputDir);
  const catalogue = await readGeneralCatalogue();
  const selected = catalogue.filter(spec => !industry || spec.industry_id === industry);
  if (!selected.length) throw new Error(`Unknown industry: ${industry}`);
  const booklet = createBookletService({ root, dataDir, env: process.env });
  await fs.mkdir(outputDir, { recursive: true });
  const results = [];
  for (const spec of selected) {
    const dir = path.join(source, spec.industry_id);
    await fs.mkdir(dir, { recursive: true });
    const pack = await packFor(spec), card = buildGeneralCard(spec), profiles = generalProfiles(spec);
    await fs.writeFile(path.join(dir, 'pack.yaml'), stringify(pack, { lineWidth: 0 }));
    await fs.writeFile(path.join(dir, 'card.yaml'), stringify(card, { lineWidth: 0 }));
    for (const [index, profile] of profiles.entries()) await fs.writeFile(path.join(dir, `profile-${index + 1}.json`), `${JSON.stringify(profile, null, 2)}\n`);
    const draft = await booklet.saveCardDraft({ pack, card, profiles });
    if (!draft.validation.ok) throw new Error(`${spec.card_id}: ${JSON.stringify(draft.validation.errors)}`);
    const uploads = path.join(dataDir, 'pack-uploads');
    await fs.mkdir(uploads, { recursive: true });
    let version = draft.version;
    for (const key of sceneKeys) {
      const upload = path.join(uploads, `${draft.draft_id}-${key}.jpg`);
      await fs.copyFile(path.join(dir, 'scenes', `${key}.jpg`), upload);
      const registered = await booklet.registerSceneImage({ draft_id: draft.draft_id, expected_version: version, key, source_file: upload });
      version = registered.version;
    }
    const runs = [];
    for (const profile of profiles) {
      const run = await booklet.previewBooklet({ draft_id: draft.draft_id, card_id: spec.card_id, profile });
      runs.push(run);
      if (!run.check.ok) console.error(`${spec.card_id} ${profile.values.brand.value}: ${JSON.stringify(run.check.errors)}`);
    }
    if (runs.some(run => !run.check.ok)) throw new Error(`${spec.card_id} has failing previews; inspect the saved runs before exporting`);
    const prefix = `${String(catalogue.indexOf(spec) + 1).padStart(2, '0')}-${spec.industry_id}`;
    await fs.copyFile(runs[0].files.pdf, path.join(outputDir, `${prefix}.pdf`));
    await fs.copyFile(runs[0].files.overview, path.join(outputDir, `${prefix}.png`));
    const result = { industry_id: spec.industry_id, label: spec.label, card_id: spec.card_id, review_only: spec.review_only, draft_id: draft.draft_id, draft_version: version, validation: draft.validation, pdf: path.join(outputDir, `${prefix}.pdf`), overview: path.join(outputDir, `${prefix}.png`), runs };
    results.push(result);
    await fs.writeFile(path.join(dataDir, `${spec.industry_id}-proof.json`), `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify({ card: spec.card_id, runs: runs.map(run => ({ id: run.run_id, ok: run.check.ok, errors: run.check.errors.length, warnings: run.check.warnings.length })), pdf: result.pdf }));
  }
  const complete = [];
  for (const spec of catalogue) {
    const proof = await fs.readFile(path.join(dataDir, `${spec.industry_id}-proof.json`), 'utf8').then(JSON.parse, () => null);
    if (proof && path.dirname(proof.pdf) === outputDir) complete.push(proof);
  }
  await fs.writeFile(path.join(outputDir, 'manifest.json'), `${JSON.stringify(complete, null, 2)}\n`);
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const value = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
  buildGeneralBooklets({ dataDir: value('--data-dir'), outputDir: value('--output-dir'), industry: value('--industry') }).catch(error => { console.error(error); process.exitCode = 1; });
}
