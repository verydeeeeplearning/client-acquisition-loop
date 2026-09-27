import { composeBooklet } from '../domain/compose.mjs';
import { checkRenderedBooklet } from './check-booklet.mjs';
import { renderBooklet } from './render-booklet.mjs';

export const RUN_SCHEMA = 'cal-booklet-run/v0.1';

// Ports: packs.loadCard, renderer.render and renderer.fingerprint (content of the files a render reads), featureLedger.ids,
// runs.get/stage/discard/commit, hash(value) -> hex, codeVersion() -> version of the compose, render and check code,
// clock() -> Date. assets.shared names the shared files (the mascot) and sender the configured sender.
// The run ID covers everything that decides the stored result, so the same input returns the stored run without rendering
// again, while a changed card state, profile, image file, code or feature ledger gives a new run.
export async function previewBooklet({ card_id, profile, draft_id, draft_version }, { packs, renderer, featureLedger, runs, hash, codeVersion, clock = () => new Date(), assets = {}, sender = {} }) {
  const { pack, card, assets: cardAssets } = await packs.loadCard(card_id);
  const { ir, fallbacks, unused } = composeBooklet({ pack, card, profile, assets: { ...cardAssets, shared: assets.shared ?? {} }, sender });
  const input = {
    schema: RUN_SCHEMA,
    code: await codeVersion(),
    card: { id: card.id, version: card.version, status: card.status },
    ...(draft_id ? { draft: { id: draft_id, version: draft_version } } : {}),
    ledger: await featureLedger.ids(ir.master.feature_ledger),
    files: await renderer.fingerprint(ir),
    profile,
    ir,
  };
  const runId = `run-${hash(input).slice(0, 24)}`;
  const existing = await runs.get(runId);
  if (existing) return { ...existing, reused: true };

  const outDir = await runs.stage(runId);
  let record;
  try {
    const rendered = await renderBooklet({ ir, outDir }, { renderer });
    const check = await checkRenderedBooklet({ ir, rendered }, { featureLedger });
    record = {
      schema: RUN_SCHEMA,
      run_id: runId,
      ...(draft_id ? { draft_id, draft_version } : {}),
      created_at: new Date(clock()).toISOString(),
      card: { id: card.id, industry_id: card.industry_id, version: card.version, status: card.status },
      customer: { name: ir.company?.name ?? null, is_fictional: profile.is_fictional },
      title: rendered.title,
      check,
      fallbacks,
      unused,
      files: rendered.files,
    };
  } catch (error) {
    await runs.discard(runId, outDir);
    throw error;
  }
  return { ...(await runs.commit(runId, outDir, { record, ir, profile })), reused: false };
}
