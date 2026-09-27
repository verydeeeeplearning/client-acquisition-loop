import { BookletError } from './errors.mjs';
import { renderTemplate, OMIT } from './template.mjs';
import { evaluateDerived } from './derive.mjs';
import { validateProfile } from './profile.mjs';

// Sender placeholders stay visible until the operator configures the sender profile; checks flag them before sending.
export const DEFAULT_SENDER = Object.freeze({
  company: '[발신 회사명]',
  product: '마이파이소',
  product_en: 'MyPAISO',
  tagline: 'MY PIE, MY BUSINESS',
  contact: '[담당자 이름] · [연락처]',
});

const RESERVED = new Set(['card', 'pack', 'sender', 'assets', 'is_fictional', 'facts', 'brand_colors', 'slots']);

// Builds the booklet IR from an approved (or previewed) card and a customer profile. Card wording lives in the card;
// this function only fills customer values, derives screen data and applies the card's conditions.
export function composeBooklet({ pack, card, profile, assets = {}, sender = {} }) {
  const check = validateProfile(profile, card);
  if (!check.ok) throw new BookletError('PROFILE_INVALID', `Profile does not satisfy card ${card.id}`, { errors: check.errors });
  const siteDefault = pack.site_nouns?.[card.perspective];
  if (!siteDefault) throw new BookletError('PACK_SITE_NOUN_MISSING', `Pack ${pack.industry_id} has no site noun for ${card.perspective}`, { perspective: card.perspective });

  const slots = {};
  const scope = {
    card: { id: card.id, industry_id: card.industry_id, segment_id: card.segment_id, perspective: card.perspective, features_used: [...(card.features_used ?? [])] },
    pack: { industry_id: pack.industry_id, count_unit: pack.count_unit, site_default: siteDefault, descriptor_noun: pack.descriptor_noun },
    sender: { ...DEFAULT_SENDER, ...sender },
    assets: { scenes: { ...(assets.scenes ?? {}) }, shared: { ...(assets.shared ?? {}) } },
    is_fictional: profile.is_fictional,
    facts: structuredClone(profile.facts),
    brand_colors: profile.brand_design?.colors?.map(color => ({
      hex: color.hex,
      role: color.role,
      evidence_ids: [...color.fact_ids],
      ...(color.where === undefined ? {} : { where: color.where }),
    })) ?? null,
    slots,
  };
  for (const key of Object.keys(card.slots ?? {})) {
    if (RESERVED.has(key)) throw new BookletError('CARD_SLOT_RESERVED', `Card ${card.id} uses the reserved slot name ${key}`, { slot: key });
    const entry = profile.values[key];
    scope[key] = entry ? entry.value : null;
    if (entry) slots[key] = structuredClone(entry);
  }

  const ir = renderTemplate(card.ir, evaluateDerived(card.derive ?? {}, scope));
  if (ir === OMIT || ir === null || typeof ir !== 'object' || Array.isArray(ir)) throw new BookletError('TEMPLATE_SYNTAX', `Card ${card.id} ir must render to an object`);
  return { ir, fallbacks: check.fallbacks, unused: check.unused };
}
