import { composeBooklet } from './compose.mjs';
import { crossIndustryPhrases } from './rules/cross-industry.mjs';
import { ID_KEYS, walk } from './rules/strings.mjs';

export const CARD_ID = /^[A-Z][A-Z0-9]{1,15}$/;

const PACK_SCHEMA = 'cal-booklet-pack/v0.1';
const CARD_SCHEMA = 'cal-booklet-card/v0.1';
const PERSPECTIVES = new Set(['franchise_headquarters', 'franchisee', 'independent_business']);
const TYPES = new Set(['text', 'integer']);
const SAMPLE_COUNT = 3;

// Pure validation for a card that Hermes has authored. Rendering and storage stay in the application layer.
export function validateCardDraft({ pack, card }, { profiles = [], assets = {}, usableFeatureIds = [], forbiddenPhrases = [], withheldPhrases = [], otherCards = [] } = {}) {
  const errors = [], warnings = [], irs = [];
  const fail = (code, path, rule, example, message) => errors.push({ code, path, rule, example, message });
  if (pack?.schema !== PACK_SCHEMA) fail('PACK_SCHEMA', 'pack.schema', '팩 형식', PACK_SCHEMA, `Pack schema must be ${PACK_SCHEMA}`);
  if (card?.schema !== CARD_SCHEMA) fail('CARD_SCHEMA', 'card.schema', '카드 형식', CARD_SCHEMA, `Card schema must be ${CARD_SCHEMA}`);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(pack?.industry_id ?? '') || pack?.industry_id !== card?.industry_id) fail('CARD_INDUSTRY', 'card.industry_id', '업종 일치', 'education', 'Card and pack industry IDs must match');
  if (!CARD_ID.test(card?.id ?? '')) fail('CARD_ID', 'card.id', '카드 ID', 'EB1', 'Card ID must start with a capital letter and use letters or digits');
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(card?.segment_id ?? '')) fail('CARD_SEGMENT', 'card.segment_id', '세부 업종', 'foreign_language_academy', 'Card needs a detailed segment ID');
  if (!PERSPECTIVES.has(card?.perspective) || !pack?.site_nouns?.[card?.perspective]) fail('CARD_PERSPECTIVE', 'card.perspective', '관점과 사업장 낱말', 'franchise_headquarters', 'Card needs a known perspective and a pack site noun');
  if (!['draft', 'approved'].includes(card?.status)) fail('CARD_STATUS', 'card.status', '승인 상태', 'draft', 'Card status must be draft or approved');
  if (!Number.isInteger(card?.version) || card.version < 1) fail('CARD_VERSION', 'card.version', '버전', '1', 'Card version must be a positive integer');

  const slots = card?.slots;
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) fail('CARD_SLOTS', 'card.slots', '슬롯 선언', 'brand: {label: 브랜드명, required: true}', 'Card slots must be an object');
  for (const [key, spec] of Object.entries(slots && typeof slots === 'object' && !Array.isArray(slots) ? slots : {})) {
    if (!/^[a-z][a-z0-9_]*$/.test(key) || !spec || typeof spec !== 'object' || typeof spec.label !== 'string' || !spec.label.trim() || (spec.type && !TYPES.has(spec.type)) || (spec.required !== undefined && typeof spec.required !== 'boolean') || (spec.needs_text !== undefined && typeof spec.needs_text !== 'boolean')) {
      fail('CARD_SLOT', `card.slots.${key}`, '슬롯 선언', 'site_total: {label: 사업장 수, type: integer}', 'Slot name or specification is invalid');
    }
    for (const required of spec?.requires ?? []) if (!Object.hasOwn(slots, required)) fail('CARD_SLOT_REQUIRES', `card.slots.${key}.requires`, '함께 필요한 슬롯', 'site_total requires: [count_basis, count_source]', `Unknown required slot ${required}`);
  }
  if (!Array.isArray(card?.features_used)) fail('CARD_FEATURES', 'card.features_used', '기능 목록', '[F01, N08]', 'features_used must be a list');
  else for (const id of card.features_used) if (!usableFeatureIds.includes(id)) fail('CARD_FEATURE', 'card.features_used', '기능 대장 상태', '제공 중 또는 개발 예정 기능 ID', `Feature ${id} is not usable in customer material`);
  const scenes = card?.scenes;
  if (!scenes || typeof scenes !== 'object' || Array.isArray(scenes) || Object.keys(scenes).length !== 3) fail('CARD_SCENE_COUNT', 'card.scenes', '장면 그림', 'before, after, compare 3장', 'A card needs three scenes');
  for (const [key, file] of Object.entries(scenes && typeof scenes === 'object' && !Array.isArray(scenes) ? scenes : {})) {
    const prefix = `scenes/${card?.id}/${key}`;
    const valid = /^[a-z][a-z0-9_]{0,30}$/.test(key) && typeof file === 'string' && file.startsWith(prefix) && /^(?:-[A-Za-z0-9-]+)?\.(?:png|jpe?g|webp)$/.test(file.slice(prefix.length));
    if (!valid) fail('CARD_SCENE_PATH', `card.scenes.${key}`, '카드 장면 경로', `scenes/${card?.id ?? 'EB1'}/${key}.jpg`, 'Scene must stay in its card folder');
  }

  const customerText = [...walk(card?.ir, 'card.ir'), ...walk(card?.derive, 'card.derive')].filter(([path]) => !ID_KEYS.test(path));
  for (const [path, text] of customerText) {
    for (const phrase of forbiddenPhrases) if (phrase && text.includes(phrase)) fail('FORBIDDEN_PHRASE', path, '금지 표현', '제품이 제안하고 사람이 승인합니다.', `Forbidden phrase: ${phrase}`);
    for (const phrase of withheldPhrases) if (phrase && text.includes(phrase)) fail('WITHHELD_PHRASE', path, '판매 사용 보류 문구', '근무표와 출퇴근 기록은 근로계약을 맺은 스태프에게만 적용합니다.', `Withheld phrase: ${phrase}`);
  }

  if (!Array.isArray(profiles) || profiles.length !== SAMPLE_COUNT) fail('CARD_SAMPLES', 'profiles', '가상 고객 재사용', '가상 고객 정보 3종', `Provide exactly ${SAMPLE_COUNT} fictional profiles`);
  for (const [index, profile] of (Array.isArray(profiles) ? profiles : []).entries()) {
    if (profile?.is_fictional !== true) fail('CARD_SAMPLE_FICTIONAL', `profiles[${index}].is_fictional`, '가상 고객', 'is_fictional: true', 'Only fictional profiles certify a reusable card');
    try {
      const { ir } = composeBooklet({ pack, card, profile, assets });
      irs.push(ir);
      for (const [pageIndex, page] of (ir.pages ?? []).entries()) {
        if (page.role !== 'reassure') continue;
        // YAML flow mappings split unquoted commas into extra keys that the renderer would ignore.
        for (const [field, keys] of [['qa', ['q', 'a']], ['coexist', ['kind', 'title', 'text']]]) {
          for (const [itemIndex, item] of (page[field] ?? []).entries()) {
            if (!item || typeof item !== 'object' || keys.some(key => typeof item[key] !== 'string' || !item[key].trim()) || Object.keys(item).some(key => !keys.includes(key))) {
              fail('CARD_CONTENT_FIELDS', `profiles[${index}].ir.pages[${pageIndex}].${field}[${itemIndex}]`, '고객 문구 필드', '쉼표가 포함된 YAML 문장은 따옴표로 감싼다.', `${field} entries need only ${keys.join(', ')} text fields`);
            }
          }
        }
      }
    }
    catch (error) { fail(error.code ?? 'CARD_COMPOSE', `profiles[${index}]`, '고객 정보 조립', '카드 슬롯과 템플릿을 확인', error.message); }
  }

  for (const warning of crossIndustryPhrases(card, otherCards)) {
    const reviewed = (card.reviewed_phrases ?? []).some(record => record.reviewed_by === 'operator' && record.reason?.trim() && record.where === warning.where && record.text === warning.detail.text && record.other_card === warning.detail.other_card);
    if (!reviewed) warnings.push({ code: 'CROSS_INDUSTRY', path: warning.where, rule: warning.rule, example: '업종 고유 업무로 문장을 수정하거나 운영자 검토 사유를 기록', message: warning.msg, text: warning.detail.text, other_card: warning.detail.other_card });
  }
  return { ok: errors.length === 0, errors, warnings, irs };
}
