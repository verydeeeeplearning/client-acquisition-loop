import { requireValue } from '../core/util.mjs';
import { allowedCards } from '../booklet/compose.mjs';
import { allowedNumbers, reviewCriteria } from '../booklet/checks.mjs';
import { reviewSixPageCriteria } from '../booklet/domain/review-criteria.mjs';

export function createBookletFormatHandlers({ sixPage, env, packIdentity }) {
  return {
    'booklet-v1': {
      async cards({ content, segment, config }) { return allowedCards(content, segment, { mode: config.mode }); },
      criteria(ir, { content, config }) { return reviewCriteria(ir, { master: content, mode: config.mode }); },
      emailNumbers({ version, member, content, config }) {
        return allowedNumbers({ master: content, mode: config.mode, cardIds: [version.ir.cards.hero, ...version.ir.cards.supporting], slotValues: version.ir.slots.map(slot => slot.value), facts: member.research?.facts ?? [] });
      },
      validateReady() {},
      manifestFields({ plan, ir }) { return { supporting_card_ids: plan.supporting_card_ids, planned_feature_ids: ir.planned_feature_ids }; },
    },
    'booklet-6p': {
      async cards({ segment, config, account }) { return sixPage.approvedCards({ segment, approvedCardIds: config.booklet?.approved_cards?.[account.industry_id] }); },
      criteria(ir) { return reviewSixPageCriteria(ir); },
      emailNumbers({ version, member, content, config }) {
        return allowedNumbers({ master: content, mode: config.mode, cardIds: [], slotValues: [version.ir.pages, ...Object.values(version.profile?.values ?? {}).map(value => value.value)], facts: member.research?.facts ?? [] });
      },
      validateReady({ latest, files, member, config }) {
        requireValue(latest.checks?.ok === true && files.filter(file => file.kind === 'booklet_page').length === 6 && files.filter(file => file.kind === 'booklet_pdf').length === 1, 'The six-page booklet needs a passing check, six page images and one PDF', 'VERSION_CONFLICT');
        const sender = latest.ir.sender ?? {};
        requireValue(['company', 'contact'].every(key => typeof sender[key] === 'string' && sender[key].trim() && !sender[key].includes('[')), 'The sender company and contact must be filled before outreach', 'SENDER_REQUIRED');
        const base = String(env.CAL_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
        requireValue(Boolean(base), 'The public material URL is required before outreach', 'CONFIG_REQUIRED');
        const expectedUrl = `${base}/p/${packIdentity(member, config).token}`;
        requireValue(latest.ir.pages?.[5]?.qr?.url === expectedUrl && latest.ir.pages?.[5]?.link?.url === expectedUrl, 'The QR and material link must target this account pack', 'MATERIAL_LINK_INVALID');
      },
      manifestFields({ ir }) { return { supporting_card_ids: [], planned_feature_ids: ir.features_used }; },
    },
  };
}
