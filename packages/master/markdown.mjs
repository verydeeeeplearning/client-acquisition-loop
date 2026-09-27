// Review documents for the user, generated from master/*.yaml. The three documents
// that existed before the YAML keep their original layout so the review history stays
// comparable; each gains a note and an appendix with the values the app checks.
import { MASTER_FILES, CARD_DIRECTORY, BOOKLET_DIRECTORY, DEMO_DIRECTORY } from './index.mjs';

const ROLE_LABELS = { independent_business: '독립 점주', franchise_headquarters: '가맹본부', franchisee: '가맹점주' };
const VALUE_LABELS = { integer: '정수', text: '문장', color: '색상 코드', none: '없음' };
const STATUS_LABELS = { provided: '제공 중', planned: '개발 예정', out_of_concept: '컨셉 밖' };

const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(row => `| ${row.join(' | ')} |`)].join('\n');
const ordered = items => items.map((item, index) => `${index + 1}. ${item}`).join('\n');
const approvalLabel = approval => approval.status === 'approved' ? `승인(${approval.approved_by}, ${approval.approved_on})` : '초안';
const listOrNone = items => items.length ? items.join(', ') : '없음';
const note = file => `> 이 문서는 \`master/${file}\`에서 생성했다. 내용을 바꾸려면 YAML을 고친 뒤 \`node scripts/master.mjs docs\`를 실행한다.`;
const doc = (...parts) => parts.flat(Infinity).filter(part => part !== null && part !== undefined && part !== '').join('\n\n') + '\n';

function charterDoc({ charter }) {
  const c = charter;
  return doc(
    `# ${c.title} v${c.version}`,
    `작성일: ${c.written_on} · 상태: ${c.state_note} · 적용 대상: ${c.applies_to}`,
    note(MASTER_FILES.charter),
    c.preamble,
    `## 1. ${c.definition.title}`, c.definition.paragraphs,
    `## 2. ${c.problem.title}`, c.problem.paragraphs,
    `## 3. ${c.flow.title}`,
    table(['단계', '의미', '예'], c.flow.steps.map(step => [step.name, step.meaning, step.example])),
    c.flow.notes,
    `## 4. ${c.roles.title}`,
    table(['사용자', '주 기기', '제품이 약속하는 상태'], c.roles.items.map(role => [role.user, role.device, role.promise])),
    c.roles.notes,
    `## 5. ${c.principles.title}`,
    ordered(c.principles.items.map(item => `**${item.name}:** ${item.text}`)),
    `## 6. ${c.criteria.title}`, c.criteria.intro, ordered(c.criteria.items), c.criteria.outro,
    `## 7. ${c.out_of_concept.title}`,
    table(['유형', '예', '근거'], c.out_of_concept.items.map(item => [item.type, item.examples, item.basis])),
    `## 8. ${c.boundary_cases.title}`,
    table(['기능', '초안 판단', '판단 이유', c.boundary_cases.recommendation_heading], c.boundary_cases.items.map(item => [item.feature, item.draft_judgement, item.reason, item.recommended])),
    c.boundary_cases.notes,
    `## 9. ${c.expression_rules.title}`, ordered(c.expression_rules.items),
    `## 10. ${c.judgement_examples.title}`,
    table(['기능 예시', '판단', '이유'], c.judgement_examples.items.map(item => [item.example, item.judgement, item.reason])),
    '## 부록. 앱이 쓰는 값',
    '앱의 결정적 검사는 아래 값을 읽는다. 본문과 함께 사용자가 승인한다.',
    table(['항목', '값'], [
      ['승인 상태', approvalLabel(c.approval)],
      ['근거', `${c.source.repository} \`${c.source.commit}\``],
      ['제품명(독립 점주, 가맹본부, 가맹점주)', ['independent_business', 'franchise_headquarters', 'franchisee'].map(role => c.product.name_by_role[role]).join(', ')],
      ['금지 표현', listOrNone(c.checks.forbidden_phrases)],
      ['경쟁사명', listOrNone(c.checks.competitor_names)],
      ['카탈로그에만 쓰는 표현', listOrNone(c.checks.catalogue_only_phrases)],
      ['승인한 값', listOrNone(c.checks.approved_values.map(value => `${value.text}(${value.basis})`))],
      ['예시 화면 표시', c.checks.labels.example_screen],
      ['짧은 예시 표시', c.checks.labels.example_short],
      ['가상 고객사 표시', c.checks.labels.fictional_company],
      ['데모 표시', c.checks.labels.demo],
      ['예시 장면 시작 문구', c.checks.labels.example_scene_prefix],
    ]),
    table(['경계 사례', '판매 자료 사용', '연결 기능', '차단 표현', '승인 상태'], c.boundary_cases.items.map(item => [`${item.id} ${item.feature}`, item.sales_use === 'allowed' ? '허용' : '보류', listOrNone(item.feature_ids), listOrNone(item.withheld_phrases), approvalLabel(item.approval)])),
  );
}

function ledgerDoc({ ledger }) {
  const l = ledger;
  const userLabel = id => l.users.find(user => user.id === id).label;
  const provided = l.features.filter(feature => feature.status === 'provided');
  const planned = l.features.filter(feature => feature.status === 'planned');
  const deferred = l.planned_section.deferred;
  const code = items => items.map(item => `\`${item}\``).join(', ');
  return doc(
    `# ${l.title} v${l.version}`,
    `작성일: ${l.written_on} · 상태: ${l.state_note} · 근거 커밋: StoreManager \`${l.source.commit}\``,
    note(MASTER_FILES.ledger),
    l.preamble,
    `## 1. ${l.statuses.title}`,
    table(['상태', '의미', '고객 자료 사용', '화면 자산'], l.statuses.items.map(item => [item.label, item.meaning, item.customer_use, item.screen_asset])),
    l.statuses.notes,
    `## 2. ${l.provided_section.title}`, l.provided_section.intro,
    table(['ID', '기능명', '업무 장면', '사용자', '근거', '주요 화면', '연결 조건과 제한'], provided.map(f => [f.id, f.name, f.scene, f.users.map(userLabel).join(', '), code(f.evidence), f.screens.join(', '), f.limits])),
    `## 3. ${l.planned_section.title}`, l.planned_section.intro,
    table(['ID', '기능명', '업무 장면', '사용자', '확장 기반', '구현에 필요한 조건'], planned.map(f => [f.id, f.name, f.scene, f.users.map(userLabel).join(', '), [...f.extends, ...(f.extends_note ? [f.extends_note] : [])].join(', '), f.requirements])),
    deferred ? [
      `### 3.1 ${deferred.title}`, deferred.intro,
      table(['후보', '기능명', '제안 프레임', '보류 이유', '재검토 조건'], deferred.items.map(item => [item.id, item.name, item.frame, item.reason, item.recheck])),
    ] : null,
    `## 4. ${l.out_of_concept.title}`,
    table(['기능', '판단 근거'], l.out_of_concept.items.map(item => [item.name, item.basis])),
    `## 5. ${l.screen_assets.title}`, l.screen_assets.paragraphs,
    '## 부록. 앱이 쓰는 값',
    '카드와 책자는 아래 기능 ID와 상태로 검사한다. 운영 모드는 승인된 기능만 사용한다.',
    table(['항목', '값'], [
      ['근거 저장소', l.source.repository],
      ['사용자 ID', l.users.map(user => `${user.id} ${user.label}`).join(', ')],
    ]),
    table(['ID', '상태', '짧은 이름', '승인 상태'], l.features.map(f => [f.id, STATUS_LABELS[f.status], f.short_name ?? '-', approvalLabel(f.approval)])),
  );
}

function cardsDoc(master, file) {
  const d = master.card_files[file];
  const { ledger } = master;
  const area = id => d.areas.find(item => item.id === id).label;
  const perspective = role => d.perspectives.items.find(item => item.role === role);
  const featureRef = id => { const f = ledger.features.find(item => item.id === id); return `${f.id} ${f.short_name ?? f.name}(${STATUS_LABELS[f.status]})`; };
  const cardSection = card => [
    `### ${card.id}. ${card.name}`,
    [
      `- **대상:** ${card.target}`,
      `- **적용 조건:** ${card.applies_when}`,
      `- **장면:** ${card.scene}`,
      `- **반복될 때 생기는 일:**`,
      ...card.consequences.map((item, index) => `  ${index + 1}. ${item}`),
      `- **원인:** ${card.cause}`,
      `- **도입 전:** ${card.before.join(' → ')}`,
      `- **도입 후:** ${card.after.join(' → ')}`,
      `- **역할별 변화:** ${card.role_changes}`,
      `- **연결 기능:** ${card.features.map(featureRef).join(', ')}`,
      `- **확인할 결과:** ${card.outcomes.join(', ')}`,
      `- **예상 반론과 답:** '${card.objection.q}' ${card.objection.a}`,
      `- **데모 장면:** ${card.demo_scene.join(' → ')}`,
      `- **개인화 칸:** ${card.personalization.join(', ')}`,
      `- **세부 업종 변형:** ${card.variants}`,
    ].join('\n'),
  ];
  const sectionNumber = 4;
  return doc(
    `# ${d.title} v${d.version}`,
    `작성일: ${d.written_on} · 상태: ${d.state_note} · 사용처: ${d.usage}`,
    note(`${CARD_DIRECTORY}/${file}.yaml`),
    d.preamble,
    `## 1. ${d.perspectives.title}`,
    table(['관점', 'entity_role', '규모', '구매 결정자', '구매 이유'], d.perspectives.items.map(item => [`${item.key}. ${item.label}`, item.role, item.size, item.buyer, item.reason])),
    d.perspectives.notes,
    `## 2. ${d.structure.title}`,
    table(['항목', '내용', '책자 사용 위치'], d.structure.fields.map(item => [item.item, item.content, item.booklet_use])),
    d.structure.notes,
    `## 3. ${d.list_section.title}`,
    table(['카드', '관점', '영역', '책자 제목', '대표 기능 상태'], d.cards.map(card => [card.id, perspective(card.role).label, area(card.area), card.title, card.lead_status])),
    d.role_sections.map((section, index) => [`## ${sectionNumber + index}. ${section.title}`, d.cards.filter(card => card.role === section.role).map(cardSection)]),
    `## ${sectionNumber + 3}. ${d.review_requests.title}`, ordered(d.review_requests.items),
    `## ${sectionNumber + 4}. ${d.review_log.title}`,
    table(['카드', '변경', '근거'], d.review_log.items.map(item => [item.card, item.change, item.basis])),
    '## 부록. 앱이 쓰는 카드 속성',
    '앱은 아래 역할, 영역, 규모 구간으로 고객별 허용 카드를 정한다. 운영 모드는 승인된 카드만 사용한다.',
    table(['카드', '역할', '영역', '규모 구간', '승인 상태'], d.cards.map(card => [card.id, card.role, card.area, card.size_bands.join(', '), approvalLabel(card.approval)])),
    '후보 카드는 카드 목록에 넣지 않고 아래에만 기록한다(검토 요청 사항 4번).',
    table(['후보', '역할', '기능'], d.candidates.map(item => [item.name, item.role, item.features.join(', ')])),
  );
}

function segmentsDoc({ segments }) {
  const s = segments;
  const roles = ids => ids.map(id => ROLE_LABELS[id]).join(', ');
  return doc(
    `# ${s.title} v${s.version}`,
    `작성일: ${s.written_on} · 상태: ${s.state_note}`,
    note(MASTER_FILES.segments),
    s.preamble,
    `## 1. ${s.industries.title}`,
    table(['업종', '세부 업종', 'ID', '공정위 정보공개서 업종', '기준 장면', '별칭'], s.industries.items.flatMap(industry => industry.subsegments.map(sub => [`${industry.label}(${industry.id})`, sub.label, sub.id, sub.ftc_categories.join(', '), sub.base_scene ? '예' : '아니요', listOrNone(sub.aliases ?? [])]))),
    s.industries.notes,
    `## 2. ${s.roles.title}`,
    table(['ID', '역할', '판정 규칙'], s.roles.items.map(role => [role.id, role.label, role.rule])),
    s.roles.notes,
    `## 3. ${s.size_bands.title}`,
    table(['ID', '구간', '역할', '운영 매장 수'], s.size_bands.items.map(band => [band.id, band.label, roles(band.roles), band.id === 'U' ? '-' : `${band.min}~${band.max}`])),
    s.size_bands.notes,
    `## 4. ${s.fact_kinds.title}`,
    table(['ID', '사실', '값'], s.fact_kinds.items.map(kind => [kind.id, kind.label, VALUE_LABELS[kind.value]])),
    s.fact_kinds.notes,
    `## 5. ${s.slots.title}`,
    table(['칸', '값의 출처', '표기', '대체 문구', '카드의 개인화 칸 이름'], s.slots.items.map(slot => [`{${slot.key}}`, slot.source === 'company_name' ? '고객사 이름' : `사실 ${slot.fact_kind}`, slot.format ?? '값 그대로', slot.fallback ?? '-', slot.labels.join(', ')])),
    s.slots.notes,
    '## 부록. 승인 상태',
    table(['항목', '값'], [['승인 상태', approvalLabel(s.approval)]]),
  );
}

function pilotDoc({ pilot }) {
  const p = pilot;
  return doc(
    `# ${p.title} v${p.version}`,
    `작성일: ${p.written_on} · 상태: ${p.state_note}`,
    note(MASTER_FILES.pilot),
    p.preamble,
    `## 1. ${p.scope.title}`,
    table(['역할', '매장 수', '설명', '결정 근거'], p.scope.items.map(item => [ROLE_LABELS[item.role], `${item.stores}곳`, item.note, item.basis])),
    `## 2. ${p.duration.title}`,
    table(['준비', '운영', '설명', '결정 근거'], [[`${p.duration.prepare_weeks}주`, `${p.duration.run_weeks}주`, p.duration.note, p.duration.basis]]),
    `## 3. ${p.cost.title}`,
    table(['비용', '추가 표기', '추가 표기를 넣는 역할', '설명', '결정 근거'], [[p.cost.value, p.cost.franchisee_burden, p.cost.franchisee_burden_roles.map(role => ROLE_LABELS[role]).join(', '), p.cost.note, p.cost.basis]]),
    `## 4. ${p.agreement.title}`, ordered(p.agreement.items), `결정 근거: ${p.agreement.basis}`,
    `## 5. ${p.report.title}`, ordered(p.report.items), `결정 근거: ${p.report.basis}`,
    '## 부록. 승인 상태',
    table(['항목', '값'], [['승인 상태', approvalLabel(p.approval)]]),
  );
}

// Booklet copy may be text or {text, fallback}; show both so the reviewer sees the fallback.
const variant = value => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(' / ');
  const shown = part => (Array.isArray(part) ? part.join(' / ') : part);
  return `${shown(value.text)} (근거가 없으면: ${shown(value.fallback)})`;
};
const cell = value => String(value).replaceAll('|', '/');
function visualSummary(v) {
  if (v.kind === 'store_grid') return `매장 격자 · ${variant(v.title)} · ${v.done_label}/${v.pending_label} · 미적용 위치 비율 ${v.pending_fractions.join(', ')} · ${variant(v.note)}`;
  if (v.kind === 'sparklines') return `추이선 · ${v.title} · ${v.series.map(s => `${s.name} ${s.values.join('→')}${s.tone ? '(강조)' : ''}`).join('; ')} · ${v.source}`;
  if (v.kind === 'matrix') return `유형표 · ${v.title} · 행 ${v.rows.join(', ')} · 열 ${v.cols.join(', ')} · 표시 ${v.hits.map(([r, c]) => `${v.rows[r]}×${v.cols[c]}`).join(', ')} · ${v.flag} · ${v.source}`;
  if (v.kind === 'bars') return `막대 · ${v.title} · ${v.items.map(i => `${i.name} ${i.value}${v.unit}${i.tone ? '(강조)' : ''}`).join(', ')}${v.threshold !== undefined ? ` · 기준 ${v.threshold}${v.unit}` : ''} · ${v.source}`;
  return `표 · ${v.title} · ${v.columns.join(' / ')} · ${v.rows.map(row => row.join(' / ')).join('; ')}${v.note ? ` · ${v.note}` : ''}`;
}

function bookletsDoc(master, file) {
  const d = master.booklet_files[file];
  const cards = master.card_files[d.industry_id];
  const role = id => cards.perspectives.items.find(item => item.role === id).label;
  const area = id => cards.areas.find(item => item.id === id).label;
  const section = item => {
    const card = cards.cards.find(entry => entry.id === item.card);
    const { cover, pain, workflow, supporting, loop_row: loop, results, pilot } = item;
    const s = workflow.screen;
    return [
      `## ${card.id}. ${card.name}`,
      `${role(card.role)} · ${area(card.area)} · 승인 상태: ${approvalLabel(item.approval)}`,
      '### 1쪽 표지',
      [`- 제목: ${variant(cover.headline)} (강조: ${variant(cover.emphasis)})`, `- 설명: ${variant(cover.support)}`, `- 예시 도식: ${visualSummary(cover.visual)}`].join('\n'),
      '### 2쪽 반복되는 장면',
      [`- 구역 제목: ${pain.section}`, `- 예시 안내: ${pain.example_note}`, `- 제목: ${variant(pain.headline)} (강조: ${variant(pain.emphasis)})`].join('\n'),
      table(['시점', '누가', '장면', '숫자'], pain.timeline.map(step => [step.when, cell(variant(step.who)), cell(variant(step.what)), cell(`${variant(step.count)}${step.unit} ${step.count_label}${step.tone ? ' (강조)' : ''}`)])),
      ordered(pain.consequences.map(item => `${item.title}. ${item.detail}`)),
      [`- 원인: ${pain.cause}`, `- 기록 위치: ${pain.cause_places.map(place => `${place.label}(${place.place})`).join(', ')}`].join('\n'),
      '### 3쪽 달라지는 업무',
      [
        `- 제목: ${variant(workflow.headline)} (강조: ${variant(workflow.emphasis)})`,
        `- 지금: ${workflow.before.join(' → ')}`,
        `- 제품: ${workflow.after.join(' → ')}`,
        `- 예시 화면: ${variant(s.context)} · ${variant(s.title)} · ${variant(s.subtitle)} · ${s.freshness}`,
        `- 예시 화면 수치: ${s.stats.map(stat => `${stat.label} ${variant(stat.value)}${stat.chip ? `(${stat.chip})` : ''}`).join(', ')}`,
        `- 예시 화면 목록: ${s.rows.map(row => `${row.label} / ${row.state} / ${row.next}`).join('; ')}`,
        `- 예시 화면 안내: ${s.note} · ${variant(s.evidence)} · 버튼 ${variant(s.action)}`,
        `- 역할별 변화: ${workflow.roles.map(r => `${r.role}: ${r.change}`).join(' ')}`,
      ].join('\n'),
      '### 4쪽 보조 카드로 쓸 때',
      [`- 예시 도식: ${visualSummary(supporting.mini)}`, `- 지금: ${supporting.scene}`, `- 달라지는 일: ${supporting.change}`, `- 확인할 결과: ${supporting.result}`, `- 운영 흐름 행: ${loop.name} · ${loop.cells.join(' → ')}`].join('\n'),
      '### 5쪽 확인할 결과',
      [`- 준비 기간: ${results.prepare_note}`, `- 운영 기간: ${results.run_note}`].join('\n'),
      table(['확인할 결과', '측정 방법', '기록 위치'], results.metrics.map(metric => [metric.title, cell(variant(metric.how)), metric.record])),
      [`- 기준선: ${variant(results.baseline)}`, `- 결과표의 기준선 이름: ${results.baseline_name}`].join('\n'),
      '### 6쪽 시작 방법',
      [`- 파일럿 범위 항목: ${pilot.scope_item.label} · ${pilot.scope_item.value}`, `- 준비: ${pilot.prepare.map(variant).join(', ')}`, `- 운영: ${pilot.run.map(variant).join(', ')}`].join('\n'),
      table(['주제', '질문', '답'], pilot.faq.map(item => [master.template.faq_topics.find(topic => topic.id === item.topic).label, item.q, cell(variant(item.a))])),
      `- 시연 요청: ${variant(pilot.cta)}`,
    ];
  };
  return doc(
    `# ${d.title} v${d.version}`,
    `작성일: ${d.written_on} · 상태: ${d.state_note}`,
    note(`${BOOKLET_DIRECTORY}/${file}.yaml`),
    d.preamble,
    d.booklets.map(section),
  );
}

function demosDoc(master, file) {
  const d = master.demo_files[file];
  const cards = master.card_files[d.industry_id];
  const role = id => cards.perspectives.items.find(item => item.role === id).label;
  const section = item => {
    const card = cards.cards.find(entry => entry.id === item.card);
    return [
      `## ${card.id}. ${card.name}`,
      `${role(card.role)} · 단계 ${item.steps.length}개 · 승인 상태: ${approvalLabel(item.approval)}`,
      `- 소개: ${item.intro}`,
      item.steps.map((step, index) => [
        `### ${index + 1}. ${step.scene} (${step.role})`,
        [
          `- 설명: ${step.explain}`,
          `- 화면: ${step.screen.context} · ${step.screen.title} · ${step.screen.subtitle}`,
          step.screen.stats.length ? `- 수치: ${step.screen.stats.map(stat => `${stat.label} ${stat.value}`).join(', ')}` : null,
          `- 안내: ${step.screen.note}`,
          `- 버튼: ${step.action}`,
          step.asset ? `- 화면 자산: ${step.asset}` : '- 화면 자산: 없음(예시 화면)',
        ].filter(Boolean).join('\n'),
        table(step.screen.columns, step.screen.rows.map(row => [row.label, cell(row.state), cell(row.next)])),
      ]),
    ];
  };
  return doc(
    `# ${d.title} v${d.version}`,
    `작성일: ${d.written_on} · 상태: ${d.state_note}`,
    note(`${DEMO_DIRECTORY}/${file}.yaml`),
    d.preamble,
    [`- 마침 화면: ${d.closing.title}. ${d.closing.text}`, `- 버튼: ${d.closing.previous}, ${d.closing.restart}, ${d.closing.finish}`].join('\n'),
    d.demos.map(section),
  );
}

function screenAssetsDoc({ screen_asset_file: d }) {
  return doc(
    `# ${d.title} v${d.version}`,
    `작성일: ${d.written_on} · 상태: ${d.state_note}`,
    note(MASTER_FILES.screen_assets),
    d.preamble,
    '## 등록 규칙',
    ordered(d.rules),
    '## 등록된 화면',
    d.assets.length
      ? table(['ID', '화면', '기능', '캡처 커밋', '중립 브랜드 확인', '승인 상태'], d.assets.map(item => [item.id, item.title, item.feature_ids.join(', '), item.capture.commit.slice(0, 8), `${item.neutral_brand_check.checked_by}, ${item.neutral_brand_check.checked_on}`, approvalLabel(item.approval)]))
      : '등록된 화면이 없다. 책자와 장면 데모의 모든 화면은 예시 화면이다.',
  );
}

function templateDoc({ template: t, charter }) {
  const c = t.catalogue;
  return doc(
    `# ${t.title} v${t.version}`,
    `작성일: ${t.written_on} · 상태: ${t.state_note}`,
    note(MASTER_FILES.template),
    t.preamble,
    '## 1. 쪽과 디자인 값',
    table(['항목', '값'], [['쪽 크기', `${t.page.width}×${t.page.height}px, ${t.page.count}쪽`], ...Object.entries(t.design_tokens).map(([key, value]) => [`색상 ${key}`, `\`${value}\``])]),
    t.token_notes,
    '## 2. 책자 공통 문구',
    table(['항목', '문구'], [
      ['1쪽 구역 제목', t.sections.cover], ['2쪽 구역 제목 앞부분', t.pain_section_prefix], ['3쪽 구역 제목', t.sections.workflow], ['4쪽 구역 제목', t.sections.more_solutions], ['5쪽 구역 제목', t.sections.results], ['6쪽 구역 제목', t.sections.pilot],
      ['목차', t.toc.join(', ')], ['바닥글', t.footer], ['6쪽 바닥글', t.last_footer],
      ['독자 구분(본사, 사장님, 점주)', ['franchise_headquarters', 'independent_business', 'franchisee'].map(role => t.reader_labels[role]).join(', ')],
      ...Object.entries(t.badges).map(([role, value]) => [`표지 배지 ${role}`, cell(variant(value))]),
      ['4쪽 제목', `${t.headlines.more_solutions.join(' / ')} (강조: ${t.headlines.more_solutions_emphasis})`],
      ['5쪽 제목', `${t.headlines.results.join(' / ')} (강조: ${t.headlines.results_emphasis})`],
      ['6쪽 제목', `${t.headlines.pilot.join(' / ')} (강조: ${t.headlines.pilot_emphasis})`],
      ...Object.entries(t.labels).map(([key, value]) => [`표시 ${key}`, cell(Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? Object.values(value).join(', ') : value)]),
      ['운영 단계 공통 항목', t.phases.run_common.join(', ')], ['결과 보고 항목', t.phases.report.join(', ')],
      ['자주 받는 질문 주제', t.faq_topics.map(topic => topic.label).join(', ')],
      ['자리 표시', Object.values(t.placeholders).join(', ')],
    ]),
    '## 3. 카탈로그 문구',
    `카탈로그는 역할마다 10쪽이다. 1쪽 운영 흐름은 [컨셉 헌장](concept-charter-v${charter.version}.md) 3장의 흐름 표를 쓰고, 3~8쪽은 역할의 카드 책자 문구를, 9쪽은 기능 대장의 상태를 쓴다.`,
    table(['항목', '문구'], [
      ['바닥글', c.footer], ['영역 쪽 구역 제목', c.area_section],
      ['1쪽', `${c.definition.section} · ${c.definition.headline.join(' / ')} (강조: ${c.definition.emphasis})`], ['1쪽 설명', c.definition.lead],
      ...c.definition.approval_rules.map(rule => [`1쪽 ${c.definition.approval_title}: ${rule.name}`, rule.text]),
      ['2쪽', `${c.roles.section} · ${c.roles.headline.join(' / ')} (강조: ${c.roles.emphasis})`],
      ...Object.entries(c.roles.by_role).flatMap(([role, groups]) => groups.map(group => [`2쪽 ${role} · ${group.name}`, `${group.device} · ${group.promise}`])),
      ['영역 쪽 표시', `${c.area.flow_label}, ${c.area.roles_label}, ${c.area.features_headline}, ${c.area.users_label}`], ['기능 쪽 설명', c.area.features_lead],
      ['9쪽', `${c.status.section} · ${c.status.headline.join(' / ')} (강조: ${c.status.emphasis})`], ['9쪽 열', c.status.columns.join(', ')],
      ['9쪽 파일럿 적용', `제공 중: ${c.status.pilot_timing.provided} · 개발 예정: ${c.status.pilot_timing.planned}`], ['9쪽 안내', c.status.note],
      ['10쪽', `${c.adoption.section} · ${c.adoption.headline.join(' / ')} (강조: ${c.adoption.emphasis})`],
      ...c.adoption.sections.map(item => [`10쪽 ${item.title}`, item.text]),
    ]),
    '## 부록. 승인 상태',
    table(['항목', '값'], [['승인 상태', approvalLabel(t.approval)]]),
  );
}

export function renderMasterDocs(master) {
  const docs = {
    [`concept-charter-v${master.versions.concept_charter}.md`]: charterDoc(master),
    [`feature-ledger-v${master.versions.feature_ledger}.md`]: ledgerDoc(master),
    [`segments-v${master.versions.segments}.md`]: segmentsDoc(master),
    [`pilot-offer-v${master.versions.pilot_offer}.md`]: pilotDoc(master),
    [`booklet-template-v${master.versions.booklet_template}.md`]: templateDoc(master),
  };
  for (const [file, version] of Object.entries(master.versions.booklets)) docs[`booklets-${file.replaceAll('_', '-')}-v${version}.md`] = bookletsDoc(master, file);
  for (const [file, version] of Object.entries(master.versions.solution_cards)) docs[`solution-cards-${file.replaceAll('_', '-')}-v${version}.md`] = cardsDoc(master, file);
  for (const [file, version] of Object.entries(master.versions.demos)) docs[`demos-${file.replaceAll('_', '-')}-v${version}.md`] = demosDoc(master, file);
  docs[`screen-assets-v${master.versions.screen_assets}.md`] = screenAssetsDoc(master);
  return docs;
}
