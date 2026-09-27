import { BookletError } from '../domain/errors.mjs';

// Port: runs.get(runId) -> run record or null
export async function getRun({ run_id }, { runs }) {
  const run = await runs.get(run_id);
  if (!run) throw new BookletError('RUN_NOT_FOUND', `Unknown booklet run: ${run_id}`, { run_id });
  return run;
}
