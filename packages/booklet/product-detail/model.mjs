import { createHash } from 'node:crypto';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const KINDS = ['cover','flywheel','decision','standards','schedule','economics','cases','opportunities','status','adoption'];
const DIAGRAMS = ['architecture','loop','swimlane','handoff','timeline','dataflow','lifecycle','boundary',null,'adoption'];
const NODE_COUNTS = {architecture:3,loop:6,swimlane:4,handoff:3,timeline:4,adoption:5};
const strings = value => Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.trim());
export const productFingerprint = input => createHash('sha256').update(JSON.stringify(input)).digest('hex');

export function productDetailModel({ content, ledger }) {
  assert(content.schema === 'cal.product-detail/v1', 'Unknown product content schema');
  assert(!('customer' in content) && !('company' in content) && !('brand_colors' in content), 'Common guide does not accept personalization');
  assert(content.pages.length === 10 && content.pages.every((p, i) => p.number === i + 1), 'Invalid fixed page order');
  assert(content.pages[1].scope === 'design_partial', 'Agentic loop must retain design_partial scope');
  assert(content.source_commit === ledger.source.commit, 'Product source commit differs from feature ledger');
  const featureById = new Map(ledger.features.map(feature => [feature.id, feature]));
  const pageByFeature = new Map();
  for (const [index, page] of content.pages.entries()) {
    assert(page.kind===KINDS[index],`Invalid fixed page kind at ${index+1}`);
    assert(typeof page.title==='string'&&page.title.trim()&&typeof page.summary==='string'&&page.summary.trim(),`Missing title or summary at ${index+1}`);
    assert(Array.isArray(page.features)&&Array.isArray(page.screens),`Missing feature or screen array at ${index+1}`);
    if(index!==8) {
      const d=page.diagram;
      assert(d?.type===DIAGRAMS[index]&&typeof d.title==='string',`Invalid diagram at ${index+1}`);
      if(NODE_COUNTS[d.type])assert(strings(d.nodes)&&strings(d.details)&&d.nodes.length===NODE_COUNTS[d.type]&&d.details.length===d.nodes.length,`Invalid diagram nodes at ${index+1}`);
      else assert(Array.isArray(d.lanes)&&d.lanes.length===2&&d.lanes.every(lane=>typeof lane.title==='string'&&(d.type==='boundary'?typeof lane.inside==='string'&&typeof lane.outside==='string':strings(lane.nodes)&&lane.nodes.length===(d.type==='dataflow'?3:4))),`Invalid diagram lanes at ${index+1}`);
      if(index===1)assert(strings(d.hub)&&d.hub.length===2&&strings(d.status)&&d.status.length===6, 'Invalid loop diagram hub or status');
    }
    if(index>=2&&index!==8)assert(Array.isArray(page.technical)&&page.technical.length>0&&page.technical.every(item=>typeof item.title==='string'&&typeof item.body==='string'),`Missing technical explanation at ${index+1}`);
    for (const id of page.features) {
      assert(featureById.has(id), `Unknown feature ${id}`);
      assert(featureById.get(id).status === 'provided', `Feature ${id} is not provided`);
      assert(!pageByFeature.has(id), `Duplicate feature coverage ${id}`);
      pageByFeature.set(id, page.number);
    }
  }
  const status = { provided: [], planned: [] };
  for (const feature of ledger.features) {
    assert(feature.status in status, `Unsupported feature status ${feature.status}`);
    if (feature.status === 'provided') assert(pageByFeature.has(feature.id), `Missing feature coverage ${feature.id}`);
    assert(content.status_notes[feature.id], `Missing status note ${feature.id}`);
    status[feature.status].push({ id: feature.id, name: feature.name, note: content.status_notes[feature.id], page: pageByFeature.get(feature.id) ?? null });
  }
  assert(status.provided.length === 16 && status.planned.length === 13, 'Feature ledger changed; review the fixed status page');
  return { ...structuredClone(content), status };
}
