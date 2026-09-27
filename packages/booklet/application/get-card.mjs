import { PROFILE_SCHEMA } from '../domain/profile.mjs';

// The profile shape that validate_profile and preview_booklet accept, for an agent that builds a profile from its research.
const PROFILE_FORMAT = Object.freeze({
  schema: PROFILE_SCHEMA,
  is_fictional: 'true면 가상 고객 예시, false면 실제 고객사',
  facts: '[{id, text, source_url}] 공식 자료에서 확인한 사실. 값과 색의 근거는 이 id로 지정한다.',
  values: '{항목: {value, fact_ids, text}} 카드가 읽는 항목의 값. text는 인용 문장이 필요한 항목(needs_text)에만 작성한다.',
  brand_design: '{colors: [{hex, role, fact_ids, where}]} 공식 자료에서 확인한 색. hex는 #RRGGBB, role은 primary 1개와 secondary 0개 이상이다.',
});

// Port: packs.loadCard(cardId) -> { pack, card, assets }
// Returns what a profile needs for this card: the values it reads, the site noun of its pack and the profile format.
export async function getCard({ card_id }, { packs }) {
  const { pack, card } = await packs.loadCard(card_id);
  return {
    card: {
      id: card.id, industry_id: card.industry_id, segment_id: card.segment_id, perspective: card.perspective,
      status: card.status, version: card.version, features_used: [...(card.features_used ?? [])],
    },
    pack: { industry_id: pack.industry_id, label: pack.label, site_noun: pack.site_nouns?.[card.perspective] ?? null, descriptor_noun: pack.descriptor_noun ?? null, count_unit: pack.count_unit ?? null },
    slots: Object.entries(card.slots ?? {}).map(([key, spec]) => ({
      key, label: spec.label ?? key, required: spec.required === true, type: spec.type ?? 'text', requires: [...(spec.requires ?? [])], needs_text: spec.needs_text === true,
    })),
    profile_format: PROFILE_FORMAT,
  };
}
