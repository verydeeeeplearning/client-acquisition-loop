import { BookletError } from '../domain/errors.mjs';
import { composeBooklet } from '../domain/compose.mjs';
import { validateProfile } from '../domain/profile.mjs';
import { loadApprovedCard } from './draft-profile.mjs';

// Ports: packs.loadCard and assets.shared. The authoritative facts come from the member record,
// so facts supplied inside a profile cannot authorize a value or a brand color.
export async function composeRecordedProfile({ account, segment, facts = [], plan, profile, sender = {}, publicUrl = null, is_fictional = Boolean(account?.is_fictional), approved_card_ids }, { packs, assets = {} }) {
  const { pack, card, assets: cardAssets } = await loadApprovedCard({ account, segment, plan, approved_card_ids }, { packs });
  const canonical = { ...structuredClone(profile), is_fictional, facts: structuredClone(facts) };
  const checked = validateProfile(canonical, card);
  if (!checked.ok) throw new BookletError('PROFILE_INVALID', `Profile does not satisfy card ${card.id}`, { errors: checked.errors });
  if (canonical.values.brand?.value !== account.name) throw new BookletError('PROFILE_BRAND_MISMATCH', 'The brand slot must match the recorded account name', { account: account.name });
  const byId = new Map(facts.map(fact => [fact.id, fact]));
  for (const [key, spec] of Object.entries(card.slots ?? {})) {
    const entry = canonical.values[key];
    if (!entry || spec.type !== 'integer') continue;
    const value = String(entry.value);
    if (!entry.fact_ids.some(id => {
      const fact = byId.get(id);
      return fact?.value === entry.value || new RegExp(`(^|\\D)${value}(?!\\d)`).test(fact?.text ?? '');
    })) throw new BookletError('PROFILE_VALUE_UNRECORDED', `Integer slot ${key} is not supported by the cited facts`, { slot: key, value: entry.value });
  }
  for (const color of canonical.brand_design?.colors ?? []) {
    if (!color.fact_ids.every(id => {
      const fact = byId.get(id);
      return fact?.kind === 'brand_color' && String(fact.value).toLowerCase() === color.hex.toLowerCase();
    })) throw new BookletError('PROFILE_COLOR_UNRECORDED', `Color ${color.hex} does not match the cited brand_color facts`, { hex: color.hex, fact_ids: color.fact_ids });
  }
  const composed = composeBooklet({ pack, card, profile: canonical, assets: { ...cardAssets, shared: assets.shared ?? {} }, sender });
  if (publicUrl) {
    const url = new URL(publicUrl);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) throw new BookletError('PUBLIC_URL_INVALID', 'The material URL must be HTTPS or loopback HTTP');
    composed.ir.pages[5].qr ??= { label: '자료 열기' };
    composed.ir.pages[5].link ??= { label: '기능 설명 자료' };
    composed.ir.pages[5].qr.url = url.href;
    composed.ir.pages[5].link.url = url.href;
    composed.ir.pages[5].link.text = '자료 열기';
    delete composed.ir.pages[5].qr.placeholder;
    delete composed.ir.pages[5].link.placeholder;
  }
  return { ...composed, profile: canonical, card };
}
