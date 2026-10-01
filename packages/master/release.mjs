// Presents master content as a product release so batch creation, version freezing
// and material pointers keep working unchanged. The release ID carries the content
// hash: any master edit produces a new immutable release.
import { requireValue, hash } from '../core/util.mjs';
import { usableMaster } from './index.mjs';

const latestApproval = items => items.map(item => item.approval?.approved_on).filter(Boolean).sort().at(-1);

export const PACK_FINGERPRINT_VERSION = 'cal-booklet-pack-inputs/v1';

export function masterRelease(master, { mode = 'fixture', sixPageCards = [], packInputs } = {}) {
  if (packInputs) {
    requireValue(Array.isArray(packInputs) && packInputs.length > 0 && packInputs.every(input => input.card?.status === 'approved' && input.card.id === input.card_id && input.card.version === input.card_version && input.scenes?.length === 3 && input.approval?.card_sha256 === input.card_sha256), 'Complete approved pack inputs are required', 'PACK_RELEASE_INVALID');
    requireValue(new Set(packInputs.map(input => input.card_id)).size === packInputs.length, 'Frozen cards must be unique', 'PACK_RELEASE_INVALID');
    packInputs = structuredClone(packInputs).sort((a, b) => a.card_id.localeCompare(b.card_id));
    sixPageCards = packInputs.map(input => input.card);
  }
  const usable = usableMaster(master, { mode });
  requireValue(!usable.issues.length, `Master content is not usable in ${mode}: ${usable.issues.join('; ')}`, 'MASTER_NOT_APPROVED');
  const fixture = usable.fixture;
  const availableFeatures = new Set(usable.features.map(feature => feature.id));
  const approved = sixPageCards.filter(card => card.status === 'approved');
  requireValue(approved.every(card => card.features_used?.length && card.features_used.every(id => availableFeatures.has(id))), 'Approved six-page cards must map to product features', 'PACK_FEATURE_INVALID');
  const cards = sixPageCards.length ? approved.map(card => ({ id: card.id, title: card.id, cause: Array.isArray(card.ir?.pages?.[1]?.headline) ? card.ir.pages[1].headline.join(' ') : card.id, industry_id: card.industry_id, role: card.perspective, size_bands: master.segments.size_bands.items.filter(band => band.roles?.includes(card.perspective)).map(band => band.id), features: card.features_used, area: 'operations_economics' })) : usable.cards;
  requireValue(cards.length > 0, 'The product release needs usable cards', 'PACK_REQUIRED');
  const packHash = packInputs ? hash({ version: PACK_FINGERPRINT_VERSION, inputs: packInputs }) : sixPageCards.length ? hash(approved) : null;
  const suffix = (packHash ? hash([master.content_hash, packHash, ...(packInputs ? [PACK_FINGERPRINT_VERSION] : [])]) : master.content_hash).slice(0, 12);
  const labels = new Map(master.segments.industries.items.map(industry => [industry.id, industry.label]));
  const industries = [...new Set(cards.map(card => card.industry_id))];
  const approvedOn = fixture ? master.charter.written_on : latestApproval([master.charter, master.segments, master.pilot, ...usable.features, ...usable.cards]);
  return {
    id: `storemanager-master-${suffix}`,
    product_id: 'storemanager',
    title: master.charter.product.name,
    approved_at: `${approvedOn}T00:00:00.000Z`,
    fixture_only: fixture,
    source_repository: { url: master.ledger.source.repository, commit: master.ledger.source.commit },
    master: { schema: master.schema, versions: master.versions, content_hash: master.content_hash, mode, ...(packHash ? { pack_content_hash: packHash } : {}), ...(packInputs ? { pack_fingerprint_version: PACK_FINGERPRINT_VERSION, pack_inputs: packInputs } : {}) },
    features: usable.features.map(feature => ({ id: feature.id, title: feature.name, description: feature.scene, status: feature.status === 'provided' ? 'released' : 'planned' })),
    scenarios: cards.map(card => ({ id: card.id, title: card.title, pain: card.cause, pain_area: card.area, role: card.role, size_bands: card.size_bands, feature_ids: card.features })),
    industry_packs: Object.fromEntries(industries.map(industryId => {
      const industryCards = cards.filter(card => card.industry_id === industryId);
      return [industryId, {
        id: `industry-${industryId}-master-${suffix}`,
        industry_id: industryId,
        label: labels.get(industryId),
        feature_ids: [...new Set(industryCards.flatMap(card => card.features))],
        scenario_ids: industryCards.map(card => card.id),
        demo_templates: ['scene-demo-v1'],
        fixture_only: fixture,
      }];
    })),
    material: { id: `booklet-material-${suffix}` },
  };
}
