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
      async cards({ segment, config, account, product }) { return sixPage.approvedCards({ segment, product, industryIds: config.audience?.industry_ids, approvedCardIds: config.booklet?.approved_cards?.[account.industry_id] }); },
      criteria(ir) { return reviewSixPageCriteria(ir); },
      emailNumbers({ version, member, content, config }) {
        return allowedNumbers({ master: content, mode: config.mode, cardIds: [], slotValues: [version.ir.pages, ...Object.values(version.profile?.values ?? {}).map(value => value.value)], facts: member.research?.facts ?? [] });
      },
      validateReady({ latest, files, member, config }) {
        requireValue(latest.checks?.ok === true && files.filter(file => file.kind === 'booklet_page').length === 6 && files.filter(file => file.kind === 'booklet_pdf').length === 1, 'The six-page booklet needs a passing check, six page images and one PDF', 'VERSION_CONFLICT');
        requireValue(files.filter(file => file.kind === 'booklet_page').every((file, index) => file.mime === 'image/png' && new RegExp(`^(?:booklet-)?page-0${index + 1}\\.png$`).test(file.name)) && files.find(file => file.kind === 'booklet_pdf').mime === 'application/pdf' && latest.render?.pdf_pages === 6, 'The six-page files need ordered PNG pages and one six-page PDF', 'ARTIFACT_INVALID');
        requireValue(files.filter(file => file.kind === 'catalogue_pdf').every(file => file.mime === 'application/pdf') && files.filter(file => file.kind === 'catalogue_html').every(file => /^text\/html(?:;|$)/.test(file.mime)), 'The common guide file types do not match their roles', 'ARTIFACT_INVALID');
        if (config.booklet?.product_brochure_version) requireValue(latest.render?.catalogue?.format === 'product-brochure-10p' && latest.render.catalogue.version === config.booklet.product_brochure_version && files.filter(file => file.kind === 'catalogue_pdf').length === 1 && files.filter(file => file.kind === 'catalogue_html').length === 1, 'The ready pack needs the pinned common product brochure', 'PRODUCT_BROCHURE_REQUIRED');
        if (config.booklet?.product_brochure_version) requireValue(files.find(file => file.kind === 'catalogue_pdf').sha256 === config.booklet.product_brochure_sha256, 'The ready brochure differs from the frozen campaign digest', 'PRODUCT_BROCHURE_VERSION_CHANGED');
        const sender = latest.ir.sender ?? {};
        requireValue(['company', 'contact'].every(key => typeof sender[key] === 'string' && sender[key].trim() && !sender[key].includes('[')), 'The sender company and contact must be filled before outreach', 'SENDER_REQUIRED');
        const base = String(env.CAL_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
        requireValue(Boolean(base), 'The public material URL is required before outreach', 'CONFIG_REQUIRED');
        const expectedUrl = `${base}/p/${packIdentity(member, config).token}`;
        requireValue(latest.ir.pages?.[5]?.qr?.url === expectedUrl && latest.ir.pages?.[5]?.link?.url === expectedUrl, 'The QR and material link must target this account pack', 'MATERIAL_LINK_INVALID');
      },
      manifestFields({ ir, product }) {
        const used = [...new Set(ir.features_used ?? [])];
        const planned = new Set(product?.features.filter(feature => feature.status === 'planned').map(feature => feature.id) ?? []);
        return { supporting_card_ids: [], features_used: used, planned_feature_ids: used.filter(id => planned.has(id)) };
      },
    },
  };
}
