import { validateProfile } from '../domain/profile.mjs';

// Port: packs.loadCard(cardId). Checks a customer profile against the card without composing or storing anything.
export async function validateCustomerProfile({ card_id, profile }, { packs }) {
  const { card } = await packs.loadCard(card_id);
  return validateProfile(profile, card);
}
