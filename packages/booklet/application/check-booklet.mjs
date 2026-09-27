import { checkBooklet } from '../domain/rules/check.mjs';

// Port: featureLedger.ids(file) -> feature IDs of the ledger that the IR names in master.feature_ledger.
export async function checkRenderedBooklet({ ir, rendered }, { featureLedger }) {
  const ledgerIds = await featureLedger.ids(ir.master.feature_ledger);
  return checkBooklet({ ir, metrics: rendered.metrics, theme: rendered.theme, documentTitle: rendered.title, ledgerIds });
}
