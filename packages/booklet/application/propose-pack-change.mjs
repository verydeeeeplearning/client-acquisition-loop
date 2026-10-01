import { BookletError } from '../domain/errors.mjs';
import { CARD_ID } from '../domain/card-draft.mjs';

export async function proposePackChange({ card_id, summary, change, reason, evidence }, { proposals }) {
  if (!CARD_ID.test(card_id ?? '') || ![summary, change, reason].every(value => typeof value === 'string' && value.trim() && value.length <= 1000) || !Array.isArray(evidence) || !evidence.length || evidence.length > 10 || !evidence.every(item => typeof item?.ref === 'string' && item.ref.trim() && item.ref.length <= 300)) {
    throw new BookletError('PACK_PROPOSAL_INVALID', 'A pack change needs a card, summary, change, reason and evidence references');
  }
  return proposals.add({ card_id, summary, change, reason, evidence });
}
