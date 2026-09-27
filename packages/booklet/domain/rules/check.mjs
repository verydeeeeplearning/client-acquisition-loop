import { attachParticle } from '../korean.mjs';
import { colorDistance } from '../brand.mjs';
import { ID_KEYS, walk } from './strings.mjs';

// Deterministic checks for a rendered 6-page booklet. The rules and their order follow the EB1 prototype checker
// (runtime/pipeline-test-v0.7/eb1/scripts/check-6p.mjs) so that results stay comparable with the samples.
const DEFAULT_TERMS = { site: '매장', tabs: ['오늘', '운영', '매장', '설정'] };
const BANNED = [
  [/AI가 알아서|자동으로 해결|모든 업무 자동화|알아서 처리/, '컨셉 헌장 9-5'],
  [/자동으로 (보내|발송|연락|처리|실행)/, '승인 경계(설계 브리프 6-3)'],
  [/보장|확실히|혁신|최고의|획기적|완벽/, '과장 표현'],
  [/(^|\s)우리(는|가|의|를)?(\s|$)/, '문체 규칙 2(우리 대신 제품명이나 공급사)'],
  [/—/, '문체 규칙 11(줄표)'],
  [/[「」]/, '문체 규칙 7(인용 부호)'],
  [/당신/, '문체 규칙 11(2인칭)'],
  [/(스물|서른|마흔|열하나|열둘|여덟|아홉)\s?(개|곳|주|명|번|차례)/, '문체 규칙 3(한글 수사)'],
];
const NUM = /(\d+(?:[.,/]\d+)?)\s?(곳|주|차례|건당|건|년 말|년|일|%|명|개|장|월|시|분|번|회|원|가지)?/g;
// Page budgets (structure v0.1 principle 3, decision 8): about 100 characters for pages 1-2, about 200 for pages 3-6, about 800 in total.
const ROLE_BUDGET = { promise: 100, pain: 100, after: 200, method: 200, reassure: 200, start: 200 };
const TOTAL_BUDGET = 800;
// Status colors of the design brief (section 1) and the product orange.
const STATUS_COLORS = { 사용자_행동: '#1d4ed8', 대기: '#b45309', 완료: '#15803d', 예외: '#b91c1c', 정책_미결: '#6d28d9', 마이파이소_주황: '#d97757' };
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
// Customer values such as the site noun come from an agent, so regular expressions take them as literal text.
const literal = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function checkBooklet({ ir, metrics, theme, documentTitle, ledgerIds }) {
  const terms = { ...DEFAULT_TERMS, ...ir.terms };
  const errors = [];
  const warnings = [];
  const notes = [];
  const add = (list, rule, where, msg) => list.push({ rule, where, msg });

  // 1. Customer-visible strings with their paths; identifier fields are excluded.
  const texts = [...walk(ir.pages, 'pages'), ...walk(ir.chrome, 'chrome'), ...walk({ product: ir.sender.product, tagline: ir.sender.tagline }, 'sender')]
    .filter(([p]) => !ID_KEYS.test(p) && !/\.(?:qr|link)\.url$/.test(p));
  const isScreen = p => /\.screen\./.test(p);

  // 2. Service name: customer material uses '마이파이소' (structure decision 3).
  for (const [p, t] of texts) if (/내 ?가게 ?매니저|Store OS/.test(t)) add(errors, '서비스명', p, `이전 서비스명 사용: ${t}`);
  if (ir.chrome.wordmark !== '마이파이소' || ir.sender.product !== '마이파이소') add(errors, '서비스명', 'chrome/sender', '서비스명이 마이파이소가 아님');

  // 3. Banned expressions: concept charter 9-5, approval boundary, style rules.
  for (const [p, t] of texts) for (const [re, rule] of BANNED) if (re.test(t)) add(errors, rule, p, t);

  // 4. Headlines: at most 2 lines ending as a statement; question marks only in qa[].q.
  for (const [i, page] of ir.pages.entries()) {
    const lines = page.headline ?? [];
    if (lines.length === 0 || lines.length > 2) add(errors, '제목', `pages[${i}].headline`, `${lines.length}줄`);
    if (!/다\.$/.test(lines.at(-1) ?? '')) add(errors, '제목', `pages[${i}].headline`, `서술문으로 끝나지 않음: ${lines.at(-1)}`);
  }
  for (const [p, t] of texts) if (t.includes('?') && !/\.qa\[\d+\]\.q$/.test(p)) add(errors, '질문형 문장', p, t);

  // 5. Number provenance by phrase and field scope.
  const facts = new Set(ir.personalization.map(x => String(x.value)).filter(v => /\d/.test(v)));
  const pilot = new RegExp(`(파일럿 )?${literal(terms.site)} 3곳`);
  const allowed = (p, t, m) => {
    const phrase = m[0].trim();
    if ([...facts].some(f => t.includes(f) && f.includes(m[1]))) return 'fact';
    if (isScreen(p)) return 'example_screen';
    if (m[1] === '3' && m[2] === '곳' && pilot.test(t)) return `approved:${terms.site} 3곳`;
    if (['8주', '2주', '6주'].includes(phrase) || (m[1] === '8' && m[2] === '주')) return 'approved:파일럿 기간';
    if (phrase === '1건당' && /\.metrics\[\d+\]\.text$/.test(p)) return 'approved:카드의 확인할 결과';
    const approved = ir.approved_values.find(v => /\d/.test(v.phrase) && t.includes(v.phrase) && v.phrase.includes(phrase));
    if (approved) return `approved:${approved.phrase}`;
    const list = /pages\[(\d+)\]\.metrics_title$/.exec(p);
    if (list && m[2] === '가지' && Number(m[1]) === ir.pages[list[1]].metrics.length) return 'structural:항목 수';
    return null;
  };
  const numberUses = [];
  for (const [p, t] of texts) for (const m of t.matchAll(NUM)) {
    const kind = allowed(p, t, m);
    numberUses.push({ path: p, phrase: m[0].trim(), kind });
    if (!kind) add(errors, '숫자 출처', p, `출처 없는 숫자 구절 '${m[0].trim()}': ${t}`);
  }
  const exampleNumbers = numberUses.filter(u => u.kind === 'example_screen').map(u => `${u.path}: ${u.phrase}`);
  if (exampleNumbers.length) add(notes, '예시 화면 숫자', 'screen', exampleNumbers.join(' | '));

  // 6. Example labels (charter 9-7, 9-8), anonymous sites in example screens, avoided site nouns, page-1 descriptor.
  for (const m of metrics) {
    if (m.has_screen && !m.labels.some(l => l.includes('예시 화면'))) add(errors, '예시 표시', `page ${m.page}`, "'예시 화면' 표시 없음");
    if (m.has_scene && !m.labels.some(l => l.includes('예시 장면'))) add(errors, '예시 표시', `page ${m.page}`, "'예시 장면' 표시 없음");
  }
  const anonymous = new RegExp(`^[A-Z]${literal(terms.site)}(\\((직영|가맹)\\))?$|^\\d{2}번 ${literal(terms.site)}$`);
  for (const [p, t] of texts) if (isScreen(p) && /\.(store|from|stores\[\d+\])$/.test(p) && !anonymous.test(t)) add(errors, '익명 사업장 표기', p, t);
  const avoid = terms.avoid ?? (terms.site !== '매장' ? ['매장'] : []);
  for (const word of avoid) {
    for (const [p, t] of texts) if (t.includes(word)) add(errors, '사업장 낱말', p, `'${terms.site}' 대신 '${word}' 사용: ${t}`);
    for (const m of metrics) for (const x of m.texts ?? []) if (x.text.includes(word)) add(errors, '사업장 낱말', `page ${m.page}`, `렌더링 글자에 '${word}' 사용: ${x.text}`);
  }
  if (terms.descriptor_noun) {
    const want = `프랜차이즈와 ${attachParticle(terms.descriptor_noun, '을/를')} 위한 AI 운영 담당자`;
    if (ir.pages[0].descriptor !== want) add(errors, '서비스 설명', 'pages[0].descriptor', `'${want}'와 다름: ${ir.pages[0].descriptor}`);
  }

  // 7. Facts: every personalization value cites existing fact IDs and appears on a page.
  const factIds = new Set(ir.company.facts.map(f => f.id));
  const pageText = texts.filter(([p]) => p.startsWith('pages')).map(([, t]) => t).join('\n');
  for (const x of ir.personalization) {
    for (const id of x.evidence_ids) if (!factIds.has(id)) add(errors, '사실 범위', `personalization.${x.slot}`, `없는 사실 ID ${id}`);
    if (!pageText.includes(x.value)) add(warnings, '사실 사용', `personalization.${x.slot}`, `쪽 문장에 사용하지 않음: ${x.value}`);
  }

  // 8. Features must exist in the feature ledger (charter 9-1).
  const ledger = new Set(ledgerIds);
  for (const id of ir.features_used) if (!ledger.has(id)) add(errors, '기능 연결', 'features_used', `기능 대장에 없는 ID ${id}`);

  // 9. Mascot placement: not on page 2, not inside screens, not on status colors, no thumbs-up pose, not as the answer mark.
  for (const m of metrics) {
    if (m.page === 2 && m.mascots.length) add(errors, '파이소 배치', 'page 2', '2쪽에 파이소가 있음(구성안 결정 4)');
    for (const x of m.mascots) {
      if (x.asset !== 'R6') add(errors, '파이소 배치', `page ${m.page}`, `R6 외 자산 사용: ${x.asset}(엄지 자세는 끝난 일에만)`);
      if (x.in_screen) add(errors, '파이소 배치', `page ${m.page}`, '데이터·승인 화면 안에 파이소가 있음');
      if (x.status_bg) add(errors, '파이소 배치', `page ${m.page}`, `상태 색 위에 파이소가 있음: ${x.status_bg}`);
      if (x.in_answer) add(errors, '파이소 배치', `page ${m.page}`, '질문과 답의 답변 표시에 파이소가 있음(구성안 8장 결정 7)');
    }
  }
  if (ir.pages[1].mascot) add(errors, '파이소 배치', 'pages[1].mascot', '2쪽 IR에 파이소가 지정됨');
  for (const [i, p] of ir.pages.entries()) if (p.mascot?.slot === 'answer_avatar') add(errors, '파이소 배치', `pages[${i}].mascot`, '답변 표시에 파이소가 지정됨(구성안 8장 결정 7)');

  // 10. Copy budget by page role; the allowance is 10% of a page budget and 50 characters in total.
  const total = metrics.reduce((n, m) => n + m.chars.copy, 0);
  for (const m of metrics) {
    const cap = ROLE_BUDGET[ir.pages[m.page - 1].role] ?? 100;
    if (m.chars.copy > cap * 1.1) add(warnings, '글 예산', `page ${m.page}`, `본문 ${m.chars.copy}자(상한 약 ${cap}자)`);
  }
  if (total > TOTAL_BUDGET + 50) add(warnings, '글 예산', 'total', `본문 합계 ${total}자(목표 약 ${TOTAL_BUDGET}자)`);

  // 11. Font size for reading on a phone (page scaled to about 390px): body copy from 24px.
  for (const m of metrics) {
    const size = m.min_font.copy;
    if (size < 20) add(errors, '글자 크기', `page ${m.page}`, `본문 최소 ${size}px`);
    else if (size < 24) add(warnings, '글자 크기', `page ${m.page}`, `본문 최소 ${size}px(기준 24px)`);
    if (m.labels.some(label => /예시 화면|예시 장면/.test(label)) && !(m.min_font.label >= 26)) add(errors, '글자 크기', `page ${m.page} example label`, `예시 표시 최소 ${m.min_font.label ?? '없음'}px(기준 26px)`);
    if (m.page === 1 && !(m.min_font.descriptor >= 26)) add(errors, '글자 크기', 'page 1 descriptor', `서비스 설명 ${m.min_font.descriptor ?? '없음'}px(기준 26px)`);
    if (m.page === 3 && !(m.min_font.guide_name >= 26)) add(errors, '글자 크기', 'page 3 guide name', `이름표 ${m.min_font.guide_name ?? '없음'}px(기준 26px)`);
  }

  // 12. Layout issues measured by the renderer.
  for (const m of metrics) for (const x of m.issues) add(errors, '레이아웃', `page ${m.page}`, JSON.stringify(x));

  // 13. Placeholders to fill before sending (brackets inside example screens are excluded).
  const holes = [...new Set(texts.filter(([p]) => !isScreen(p)).flatMap(([, t]) => t.match(/\[[^\]]+\]/g) ?? []))];
  if (holes.length) add(warnings, '발송 전 채울 자리', 'placeholders', holes.join(', '));

  // 14. Every rendered string, including the document title, must come from customer-visible IR fields.
  const irStrings = [...walk(ir.pages, 'pages'), ...walk(ir.chrome, 'chrome'), ...walk(ir.sender, 'sender')].filter(([p]) => !ID_KEYS.test(p)).map(([, t]) => t);
  for (const part of documentTitle.split(' · ')) if (!irStrings.some(s => s.includes(part))) add(errors, '렌더러 고정 문자열', 'document title', `IR에 없는 문서 제목: ${documentTitle}`);
  const uiConstants = new Set(['9:41', '▮▮▮ ◉ ▭', '+', ...terms.tabs]);
  for (const m of metrics) for (const x of m.texts ?? []) {
    const t = x.text;
    if (uiConstants.has(t) || /^[\d/ ]+$/.test(t) || /^\d+ \/ \d+$/.test(t)) continue;
    if (!irStrings.some(s => s.includes(t))) add(errors, '렌더러 고정 문자열', `page ${m.page}`, `IR에 없는 문자열: ${t}`);
  }

  // 15. Generated images that need a human check before sending.
  for (const r of ir.assets.review ?? []) {
    if (r.depicts_customer_product && r.status !== 'approved') add(warnings, '생성 이미지 사람 검토', r.asset, `고객 상품 외형을 그린 이미지. ${r.official_reference}와 대조 필요(현재 ${r.status})`);
    else if (r.human_check && r.status !== 'approved') add(warnings, '생성 이미지 사람 검토', r.asset, `${r.human_check}(현재 ${r.status})`);
  }

  // 16. Customer brand layer: real-company booklets need official brand colors with evidence, applied with enough contrast.
  // Every brand color is compared with the status colors, because the secondary color is also drawn (swatch and footer rule, EB1 concept review issue 3).
  const design = ir.company.brand_design;
  const nearStatus = (where, hex, label) => {
    for (const [name, status] of Object.entries(STATUS_COLORS)) {
      const distance = colorDistance(hex, status);
      if (distance < 60) add(warnings, '고객 브랜드 층', where, `고객 브랜드 ${label} ${attachParticle(hex, '이/가')} ${name.replace('_', ' ')} 색 ${attachParticle(status, '과/와')} 비슷함(거리 ${Math.round(distance)}). 혼동 여부 사람 확인`);
    }
  };
  if (!design?.colors?.length) {
    if (ir.status === 'sample_real_company') add(errors, '고객 브랜드 층', 'company.brand_design', '실제 업체 시안에 고객 브랜드 색이 없음');
  } else {
    for (const [i, c] of design.colors.entries()) {
      if (!HEX_COLOR.test(c.hex)) add(errors, '고객 브랜드 층', `company.brand_design.colors[${i}]`, `색 값 형식 오류: ${c.hex}`);
      if (!c.evidence_ids?.length) add(errors, '고객 브랜드 층', `company.brand_design.colors[${i}]`, '근거 사실 ID 없음');
      for (const id of c.evidence_ids ?? []) if (!factIds.has(id)) add(errors, '고객 브랜드 층', `company.brand_design.colors[${i}]`, `없는 사실 ID ${id}`);
    }
    if (!design.colors.some(c => c.role === 'primary')) add(errors, '고객 브랜드 층', 'company.brand_design', "주 색(role 'primary') 없음");
    if (!theme?.tokens) add(errors, '고객 브랜드 층', 'theme.json', '렌더링에 고객 브랜드 층이 적용되지 않음');
    else {
      if (theme.tokens.mode === 'text' && theme.tokens.contrast < 3) add(errors, '고객 브랜드 층', 'theme.json', `흰 바탕 글자 대비 ${theme.tokens.contrast}(큰 글자 기준 3)`);
      if (theme.tokens.mode === 'band') add(notes, '고객 브랜드 층', 'theme.json', `밝은 브랜드 색(대비 ${theme.tokens.contrast})이므로 제목 강조를 색 띠로 표시함`);
      if (theme.tokens.mode === 'tint') add(notes, '고객 브랜드 층', 'theme.json', `주 색 ${theme.tokens.client}이 기본 글자색과 가까우므로 제목 강조를 옅은 배경으로 표시함(${theme.derivation?.ink ?? ''})`);
      nearStatus('theme.json', theme.tokens.client, '주 색');
    }
    for (const [i, c] of design.colors.entries()) {
      if (c.role !== 'primary' && HEX_COLOR.test(c.hex)) nearStatus(`company.brand_design.colors[${i}]`, c.hex.toLowerCase(), c.role === 'secondary' ? '보조 색' : '색');
    }
  }

  return {
    ok: errors.length === 0,
    copy_chars: { total, by_page: metrics.map(m => m.chars.copy) },
    screen_chars: metrics.map(m => m.chars.screen ?? 0),
    image_ratio: metrics.map(m => m.image_ratio),
    errors,
    warnings,
    notes,
  };
}
