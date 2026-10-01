---
name: client-acquisition-loop
description: Run and inspect the installed headless multi-company acquisition workflow using its durable worker.
---
<!-- cal-owned:client-acquisition-loop -->

Booklet work contract 3 uses CAL MCP for research, classify, Orchard, writing, rendering, review and outreach. The worker owns enrichment, publication, Outbox and Inbox; it does not replace Hermes by completing its claimed stages. Agent schedules recover classify separately and count distinct customers, not stage transitions. For booklet-6p, save only the grounded customer profile; reuse approved pack inputs and the fixed ten-page PDF. Feedback aggregates observations and records approval-inbox proposals, never automatic six-page material experiments. Read status.preparation_readiness to distinguish shared-input failures from customer-profile repairs.

Use the installed profile scripts, with the Hermes profile Python interpreter:

- `python scripts/client-acquisition-workflow.py` enqueues the current acquisition batch. The installed launchd worker processes company jobs with bounded specialist role agents and deterministic publication/delivery gates.
- `python scripts/client-acquisition-research-monthly.py` collects approved monthly source snapshots, classifies and scores the pool, and prepares category research. Repeated calls reuse the durable month run.
- `python scripts/client-acquisition-research-scores.py` inspects research scores and evidence coverage.
- `python scripts/client-acquisition-research-rescore.py` recalculates scores from saved observations and the configured scoring policy without collecting again.
- `python scripts/client-acquisition-research-briefs.py` inspects category pain hypotheses and evidence.
- `python scripts/client-acquisition-status.py` reports durable batch/job state.
- `python scripts/client-acquisition-trace.py --batch-id ID` inspects a batch trace.
- `python scripts/client-acquisition-pause.py` sets the operator pause.
- `python scripts/client-acquisition-resume.py` clears only the operator pause.

Resolve scripts relative to this active Hermes profile home, not the Git checkout. Run workflow once per requested batch; the durable queue owns retries and deduplication. Do not run git pull, reinstall Hermes, edit this profile's model/auth files, change policies, or send customer messages from chat. Starting a workflow never grants permission to alter send eligibility. Read trace/status to explain held work; repair released inputs or transient failures through the installed application. Never add a per-company approval gate. Schedules are no-agent enqueue triggers; generation happens in the installed worker's role-agent pipeline. Code updates use the operator's explicit update command, separate from batches.

When monthly research is enabled, weekly workflow consumes the completed monthly pool. Research commands never imply contact authorization. Missing evidence or uncertain classification holds production preparation. Monthly research defaults to day 1 at 00:10 Asia/Seoul. Monthly and weekly runs do not pull Git.
