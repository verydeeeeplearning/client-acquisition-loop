// Port: packs.listPacks() -> [{ industry_id, label, cards: [{ id, segment_id, perspective, status, version }] }]
export async function listPacks({ packs }) {
  return { packs: await packs.listPacks() };
}
