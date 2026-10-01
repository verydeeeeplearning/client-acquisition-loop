// The thirteen CAL tools (system design v0.7, section 8.1). Configured as
// mcp_servers.cal, Hermes 0.21.5 shows them as mcp__cal__<name>; the design's cal_<name> is the
// same tool. Sending, limits, unsuppression and master content changes are not tools.
import { HERMES_STAGES } from '../core/store.mjs';
import { usableMaster } from '../master/index.mjs';
import { ADJUSTABLE_TARGETS } from '../booklet/ir.mjs';
import { CARD_ID } from '../booklet/domain/card-draft.mjs';
import { recordProposal, campaignStatus, PROPOSAL_SOURCES } from '../prep/campaign.mjs';

export const SERVER_NAME = 'cal';
export const TOOL_NAMES = Object.freeze(['next_work', 'get_account', 'get_master', 'record_facts', 'classify', 'run_orchard', 'save_booklet_ir', 'render_booklet', 'record_review', 'save_email_draft', 'mark_ready', 'propose_improvement', 'status']);
export const SIX_PAGE_TOOL_NAMES = Object.freeze(TOOL_NAMES.map(name => name === 'save_booklet_ir' ? 'save_booklet_profile' : name));
export const hermesToolName = name => `mcp__${SERVER_NAME}__${name}`;

const str = (max, extra = {}) => ({ type: 'string', minLength: 1, maxLength: max, ...extra });
const list = (items, max, min = 0) => ({ type: 'array', items, minItems: min, maxItems: max });
const record = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const claimId = str(64, { pattern: '^claim-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', description: 'next_work가 발급한 처리권 ID' });
const claimNext = { type: 'boolean', description: 'false면 다음 단계 처리권을 받지 않는다(기본값 true). 다음 단계를 다른 예약 실행에 넘길 때 쓴다.' };
const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

function masterView(master, mode, section, cards) {
  const usable = usableMaster(master, { mode });
  const { charter, segments, pilot } = usable;
  const sections = {
    rules: () => ({
      product_name_by_role: charter.product.name_by_role,
      forbidden_phrases: charter.checks.forbidden_phrases,
      withheld_phrases: charter.boundary_cases.items.filter(item => item.sales_use === 'withheld').flatMap(item => item.withheld_phrases),
      catalogue_only_phrases: charter.checks.catalogue_only_phrases,
      approved_values: charter.checks.approved_values,
      labels: charter.checks.labels,
    }),
    features: () => usable.features.map(feature => ({ id: feature.id, name: feature.name, short_name: feature.short_name ?? null, status: feature.status, scene: feature.scene, users: feature.users, evidence: feature.evidence ?? [], screens: feature.screens ?? [], limits: feature.limits ?? null })),
    cards: () => cards ?? usable.cards.map(card => ({ id: card.id, industry_id: card.industry_id, role: card.role, area: card.area, size_bands: card.size_bands, title: card.title, target: card.target, scene: card.scene, cause: card.cause, features: card.features, personalization: card.personalization, lead_status: card.lead_status })),
    segments: () => ({
      industries: segments.industries.items.map(industry => ({ id: industry.id, label: industry.label, subsegments: industry.subsegments.map(item => ({ id: item.id, label: item.label, aliases: item.aliases ?? [], ftc_categories: item.ftc_categories })) })),
      roles: segments.roles.items.map(role => ({ id: role.id, label: role.label, rule: role.rule })),
      size_bands: segments.size_bands.items.map(band => ({ id: band.id, label: band.label, roles: band.roles, min: band.min ?? null, max: band.max ?? null })),
      fact_kinds: segments.fact_kinds.items.map(kind => ({ id: kind.id, label: kind.label, value: kind.value })),
      slots: segments.slots.items.map(slot => ({ key: slot.key, fact_kind: slot.fact_kind ?? null, source: slot.source ?? null })),
    }),
    pilot: () => ({ scope: pilot.scope, duration: pilot.duration, cost: pilot.cost, agreement: pilot.agreement, report: pilot.report }),
  };
  const chosen = section ? [section] : Object.keys(sections);
  return { mode, content_hash: master.content_hash, versions: master.versions, issues: usable.issues, ...Object.fromEntries(chosen.map(name => [name, sections[name]()])) };
}

export function createCalTools({ db, config, prep, master, clock = () => new Date() }) {
  const sixPage = config.releases?.proposal_format === 'booklet-6p';
  const kinds = master.segments.fact_kinds.items.map(kind => kind.id);
  const fact = record({
    id: str(4, { pattern: '^F\\d{1,3}$', description: 'F1, F2처럼 F와 숫자. 같은 ID로 다시 보내면 덮어쓴다.' }),
    kind: { type: 'string', enum: kinds },
    text: str(300, { description: '사실을 한 문장으로 적는다.' }),
    value: { type: ['string', 'number', 'boolean'], description: '매장 수와 SV 인원은 정수, 대표 색상은 #RRGGBB, 나머지는 원문 표기의 짧은 텍스트' },
    source_url: str(500, { pattern: '^https?://\\S+$' }),
    quote: str(400, { description: '출처에서 그대로 복사한 짧은 문장' }),
    collected_at: str(40, { format: 'date-time' }),
    as_of_date: str(10, { format: 'date', description: '수치의 기준일' }),
  }, ['id', 'kind', 'text', 'source_url', 'quote', 'collected_at']);
  const lens = record({ verdict: { type: 'string', enum: ['pass', 'repair', 'hold'] }, notes: list(str(300), 10) });
  const reviewLenses = record({ industry: lens, concept: lens, customer: lens, image: lens }, sixPage ? ['concept'] : ['industry', 'concept', 'customer', 'image']);
  const draft = record({
    subject: str(60), summary: list(str(90), 3, 3), pilot_line: str(120), call_to_action: str(30),
    followup_subject: str(60), followup_opening: str(160),
  });
  const segment = record({ industry_id: str(40), entity_role: { type: 'string', enum: ['independent_business', 'franchise_headquarters', 'franchisee'] }, size_band: str(4), subsegment_id: str(40) }, ['industry_id']);
  // The two changes Hermes may make to the composed draft (see save_booklet_ir).
  const headline = list(str(60), 2, 1);
  const changes = record({
    headlines: record({ cover: headline, pain: headline, workflow: headline }, []),
    scene_adjustments: list(record({ target: { type: 'string', enum: [...ADJUSTABLE_TARGETS] }, text: str(200), evidence_ids: list(str(4, { pattern: '^F\\d{1,3}$' }), 5, 1) }), ADJUSTABLE_TARGETS.length),
  }, []);

  const tools = [
    {
      name: 'next_work', title: '처리할 업체 가져오기', annotations: write,
      description: '준비 단계(research, classify, orchard_analysis, booklet_write, render, review, outreach)의 업체를 가져오고 처리권을 발급한다. 처리권마다 단계 예산을 예약한다. 다른 도구는 이 처리권이 있어야 쓸 수 있다.',
      inputSchema: record({ stage: { type: 'string', enum: [...HERMES_STAGES] }, limit: { type: 'integer', minimum: 1, maximum: 5 } }, []),
      handler: async ({ stage = null, limit = 1 }) => {
        const result = await prep.nextWork({ stage, limit });
        if (!result.claims.length && result.budget_exhausted) throw Object.assign(new Error('The stage budget is exhausted; no claim was issued'), { code: 'BUDGET_EXHAUSTED' });
        if (!result.claims.length && result.not_ready) throw Object.assign(new Error(`The frozen batch is not ready: ${result.not_ready.join('; ')}`), { code: 'READINESS_FAILED', details: result.not_ready.map(issue => ({ message: issue })) });
        return result;
      },
    },
    {
      name: 'get_account', title: '업체 상태 읽기', annotations: read,
      description: '처리권 업체의 사실, 세그먼트, 책자 계획, 최신 책자 버전과 검토 기록, 메일 초안을 읽는다. booklet_write 단계면 책자 형식에 맞는 고객 정보 또는 IR 초안을 함께 준다.',
      inputSchema: record({ claim_id: claimId }),
      handler: async ({ claim_id }) => {
        const view = await prep.view({ claim_id });
        if (view.stage !== 'booklet_write') return view;
        if (sixPage) return { ...view, booklet: view.booklet && { ...view.booklet, ir: undefined }, draft: await prep.draftProfile({ claim_id }) };
        const { ir, previous_version, repair, allowed_changes, review_criteria } = await prep.draftIr({ claim_id });
        return { ...view, booklet: view.booklet && { ...view.booklet, ir: undefined }, draft: { ir, previous_version, repair, allowed_changes, review_criteria } };
      },
    },
    {
      name: 'get_master', title: '승인된 마스터 콘텐츠 읽기', annotations: read,
      description: '이 캠페인 모드에서 쓸 수 있는 헌장 규칙, 기능, 카드, 세그먼트 모델, 파일럿 조건을 읽는다. 쓰기 도구는 없다.',
      inputSchema: record({ section: { type: 'string', enum: ['rules', 'features', 'cards', 'segments', 'pilot'] } }, []),
      handler: async ({ section }) => {
        const cards = sixPage && (!section || section === 'cards') ? (await prep.campaignCards(config)).map(card => ({
          id: card.id, version: card.version, status: card.status, industry_id: card.industry_id, segment_id: card.segment_id,
          segment_variants: card.segment_variants ?? [], perspective: card.perspective, features_used: card.features_used, slots: card.slots, card_ref: card.card_ref,
        })) : undefined;
        return masterView(await prep.master(), config.mode, section, cards);
      },
    },
    {
      name: 'record_facts', title: '조사 사실 기록', annotations: write,
      description: 'research 처리권으로 공식 자료에서 확인한 사실을 기록한다. 여러 번 나눠 보낼 수 있고, 마지막 호출에 final=true를 넣으면 research 단계가 끝난다.',
      inputSchema: record({ claim_id: claimId, facts: list(fact, 40), final: { type: 'boolean' }, claim_next: claimNext }, ['claim_id', 'facts']),
      handler: args => prep.recordFacts(args),
    },
    {
      name: 'classify', title: '세그먼트 분류', annotations: write,
      description: 'classify 처리권으로 세부 업종을 제안한다. 역할과 규모 구간은 앱이 사실로 계산한다. 판단할 수 없으면 업체는 사용자 검토 대기로 간다.',
      inputSchema: record({ claim_id: claimId, subsegment_id: str(40), claim_next: claimNext }, ['claim_id']),
      handler: args => prep.classify(args),
    },
    {
      name: 'run_orchard', title: 'Orchard 책자 계획 실행', annotations: { ...write, openWorldHint: true },
      description: 'orchard_analysis 처리권으로 원본 Orchard를 실행해 booklet_plan(대표 카드, 보조 카드, 개인화 값, 메일 첫 문장)을 만든다. 앱이 예산을 예약하고 결과를 검사한다. 다음 처리권이 있으면 책자 IR 초안을 함께 준다.',
      inputSchema: record({ claim_id: claimId, claim_next: claimNext }, ['claim_id']),
      handler: async args => {
        const result = await prep.runOrchard(args);
        if (result.next_claim?.stage !== 'booklet_write') return result;
        if (sixPage) return { ...result, draft: await prep.draftProfile({ claim_id: result.next_claim.claim_id }) };
        const { ir, allowed_changes, review_criteria } = await prep.draftIr({ claim_id: result.next_claim.claim_id });
        return { ...result, draft: { ir, allowed_changes, review_criteria } };
      },
    },
    {
      name: 'save_booklet_ir', title: '책자 IR 저장', annotations: write,
      description: 'booklet_write 처리권으로 책자를 저장한다. 초안 IR 전체(ir)나 허용된 변경만(changes: 제목 줄바꿈 headlines, 장면 조정 전체 목록 scene_adjustments) 보낸다. changes를 보내면 앱이 계획과 변경으로 IR을 조합한다. 앱이 스키마, 기능 ID, 금지 표현, 숫자 출처, 잠금 필드를 검사하고, 실패하면 details가 수정 지시다.',
      inputSchema: record({ claim_id: claimId, ir: { type: 'object' }, changes, claim_next: claimNext }, ['claim_id']),
      handler: args => prep.saveBookletIr(args),
    },
    {
      name: 'render_booklet', title: '책자 렌더링', annotations: write,
      description: 'render 처리권으로 최신 책자 버전을 렌더링하고 레이아웃을 검사한다. 쪽별 PNG 경로를 준다. 레이아웃 문제가 있으면 수정 지시와 함께 booklet_write 단계로 돌아간다.',
      inputSchema: record({ claim_id: claimId, claim_next: claimNext }, ['claim_id']),
      handler: args => prep.renderBooklet(args),
    },
    {
      name: 'record_review', title: '책자 검토 기록', annotations: write,
      description: sixPage ? 'review 처리권으로 6쪽 책자의 업종, 컨셉, 고객, 이미지 관점을 기록한다. 처음 두 번의 검토에는 네 관점이 모두 필요하다. 두 번째 수정 뒤에는 get_account의 profile_diff만 컨셉 관점으로 재확인한다. 최신 렌더링 버전과 2쪽 사실, 5쪽 안심 주제를 앱이 다시 검사한다.' : 'review 처리권으로 업종, 컨셉, 고객, 이미지 네 관점의 판단을 기록한다. 검토한 책자 버전이 최신 렌더링 버전과 다르면 거부한다. pass는 앱이 두 기준(2쪽에 고객사 사실 1개 이상, 6쪽 자주 받는 질문 4개 주제)을 다시 확인하고, 맞지 않으면 REVIEW_CRITERIA로 거부한다. repair는 수정 지시가 필요하고, 두 번째 검토에서도 통과하지 못하면 사용자 검토 대기로 간다.',
      inputSchema: record({ claim_id: claimId, booklet_version: { type: 'integer', minimum: 1 }, verdict: { type: 'string', enum: ['pass', 'repair', 'hold'] }, lenses: reviewLenses, instructions: list(str(300), 10), claim_next: claimNext }, ['claim_id', 'booklet_version', 'verdict', 'lenses']),
      handler: args => prep.recordReview(args),
    },
    {
      name: 'save_email_draft', title: '메일 초안 저장', annotations: write,
      description: 'outreach 처리권으로 메일 초안을 저장한다. 첫 문장은 책자 계획의 email_hook을 앱이 넣는다. 링크와 수신 거부 문구도 앱이 붙이므로 본문에 주소를 쓰지 않는다.',
      inputSchema: record({ claim_id: claimId, draft }),
      handler: args => prep.saveEmailDraft(args),
    },
    {
      name: 'mark_ready', title: '발송 준비 완료', annotations: write,
      description: 'outreach 처리권으로 통과한 검토, 렌더링 파일, 메일 초안이 같은 책자 버전인지 확인하고 게시와 발송 대기로 넘긴다. 발송 자격과 한도는 앱의 발송 단계가 따로 검사한다.',
      inputSchema: record({ claim_id: claimId }),
      handler: args => prep.markReady(args),
    },
    {
      name: 'propose_improvement', title: '개선 제안 기록', annotations: write,
      description: '카드, 문구, 조사 방식의 개선 제안을 근거와 함께 제안함에 남긴다. 마스터 콘텐츠는 바뀌지 않고, 사용자가 검토한다.',
      inputSchema: record({
        source: { type: 'string', enum: [...PROPOSAL_SOURCES] }, card_id: str(16, { pattern: CARD_ID.source }), segment,
        card_ref: record({ release_id: str(100), card_version: { type: 'integer', minimum: 1 }, pack_content_hash: str(64, { pattern: '^[a-f0-9]{64}$' }) }),
        proposal: record({ summary: str(200), change: str(1000), reason: str(1000) }),
        evidence: list(record({ kind: { type: 'string', enum: ['metric', 'review', 'reply', 'fact'] }, ref: str(200), note: str(300) }, ['kind', 'ref']), 10, 1),
      }, ['source', 'proposal', 'evidence']),
      handler: async proposal => recordProposal(db, { campaignId: config.campaign_id, master: await prep.master(), ...(sixPage ? { cards: await prep.proposalCards(config) } : {}), now: new Date(clock()), proposal }),
    },
    {
      name: 'status', title: '캠페인 진행 현황', annotations: read,
      description: '이 캠페인의 배치별 업체 상태, 단계별 작업 수, 사용자 검토 대기 업체, 최근 회신, 대표 카드 사용 현황, 열린 개선 제안 수, 대표 카드·세그먼트·개발 예정 기능별 성과, 초기 사용자 확인 현황과 사용자가 거절한 사유를 읽는다.',
      inputSchema: record({ batch_id: str(80) }, []),
      handler: ({ batch_id = null }) => campaignStatus(db, { campaignId: config.campaign_id, mode: config.mode, batchId: batch_id, config }),
    },
  ];
  if (sixPage) {
    const profileTool = {
      name: 'save_booklet_profile', title: '고객 정보 저장', annotations: write,
      description: 'booklet_write 처리권으로 근거 ID가 있는 고객 정보를 저장한다. 앱이 기록된 사실과 공식 브랜드 색을 확인하고 승인된 업종 카드로 IR을 다시 조립한다. 저장할 때마다 새 책자 버전을 만든다.',
      inputSchema: record({ claim_id: claimId, profile: { type: 'object', description: 'cal-booklet-profile/v0.1 고객 정보' }, claim_next: claimNext }, ['claim_id', 'profile']),
      handler: args => prep.saveBookletProfile(args),
    };
    return tools.map(tool => tool.name === 'save_booklet_ir' ? profileTool : tool);
  }
  return tools;
}
