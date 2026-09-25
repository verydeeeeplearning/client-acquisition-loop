// Presents master content as a product release so batch creation, version freezing
// and material pointers keep working unchanged. The release ID carries the content
// hash: any master edit produces a new immutable release.
import { requireValue } from '../core/util.mjs';
import { usableMaster } from './index.mjs';

const latestApproval = items => items.map(item => item.approval?.approved_on).filter(Boolean).sort().at(-1);

export function masterRelease(master, { mode = 'fixture' } = {}) {
  const usable = usableMaster(master, { mode });
  requireValue(!usable.issues.length, `Master content is not usable in ${mode}: ${usable.issues.join('; ')}`, 'MASTER_NOT_APPROVED');
  const fixture = usable.fixture;
  const suffix = master.content_hash.slice(0, 12);
  const labels = new Map(master.segments.industries.items.map(industry => [industry.id, industry.label]));
  const industries = [...new Set(usable.cards.map(card => card.industry_id))];
  const approvedOn = fixture ? master.charter.written_on : latestApproval([master.charter, master.segments, master.pilot, ...usable.features, ...usable.cards]);
  return {
    id: `storemanager-master-${suffix}`,
    product_id: 'storemanager',
    title: master.charter.product.name,
    approved_at: `${approvedOn}T00:00:00.000Z`,
    fixture_only: fixture,
    source_repository: { url: master.ledger.source.repository, commit: master.ledger.source.commit },
    master: { schema: master.schema, versions: master.versions, content_hash: master.content_hash, mode },
    features: usable.features.map(feature => ({ id: feature.id, title: feature.name, description: feature.scene, status: feature.status === 'provided' ? 'released' : 'planned' })),
    scenarios: usable.cards.map(card => ({ id: card.id, title: card.title, pain: card.cause, pain_area: card.area, role: card.role, size_bands: card.size_bands, feature_ids: card.features })),
    industry_packs: Object.fromEntries(industries.map(industryId => {
      const cards = usable.cards.filter(card => card.industry_id === industryId);
      return [industryId, {
        id: `industry-${industryId}-master-${suffix}`,
        industry_id: industryId,
        label: labels.get(industryId),
        feature_ids: [...new Set(cards.flatMap(card => card.features))],
        scenario_ids: cards.map(card => card.id),
        demo_templates: ['scene-demo-v1'],
        fixture_only: fixture,
      }];
    })),
    material: { id: `booklet-material-${suffix}` },
  };
}
