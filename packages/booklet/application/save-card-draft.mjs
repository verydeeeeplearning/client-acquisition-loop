import { BookletError } from '../domain/errors.mjs';
import { validateCardDraft } from '../domain/card-draft.mjs';

// Ports: drafts.get/save, policy(), featureLedger.ids(), packs.allCards(), assets.shared.
export async function saveCardDraft({ draft_id, expected_version, pack, card, profiles, assets = {} }, { drafts, policy, featureLedger, packs, assets: shared = {} }) {
  if (card?.status !== 'draft') throw new BookletError('CARD_APPROVAL_FORBIDDEN', 'Only the operator CLI can approve a card');
  if (card.reviewed_phrases !== undefined) throw new BookletError('CARD_REVIEW_FORBIDDEN', 'Only the operator CLI can record reviewed phrases');
  const prior = draft_id ? await drafts.get(draft_id) : null;
  const rules = await policy();
  const result = validateCardDraft({ pack, card }, {
    profiles,
    assets: { ...assets, shared: shared.shared ?? assets.shared ?? {} },
    usableFeatureIds: await featureLedger.ids('docs/master/feature-ledger-v0.1.md'),
    forbiddenPhrases: rules.forbiddenPhrases,
    withheldPhrases: rules.withheldPhrases,
    otherCards: await packs.allCards(),
  });
  const unsafe = result.errors.filter(error => ['CARD_SCENE_PATH', 'CARD_ID', 'CARD_INDUSTRY'].includes(error.code));
  if (unsafe.length) throw new BookletError(unsafe[0].code, 'Card identifiers and scenes must stay in the pack folder', { errors: unsafe });
  const validation = { ok: result.ok, errors: result.errors, warnings: result.warnings };
  const stored = await drafts.save({ draft_id, expected_version, pack, card, profiles, assets, validation, scenes: prior?.scenes ?? {} });
  return { draft_id: stored.draft_id, version: stored.version, validation };
}
