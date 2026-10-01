# Mac mini first installation and headless operation

After git clone, use Node 24 with the existing Hermes installation and an existing configured profile. Bootstrap is stdlib-only and requires no npm installation. It queries the official CLI, pins observed versions, writes only missing host/campaign/env.example files outside Git, and preserves existing profiles and credentials.

```sh
node scripts/mac/bootstrap.mjs --profile YOUR_EXISTING_PROFILE --runtime-root "$HOME/Library/Application Support/ClientAcquisitionLoop"
node scripts/mac/bootstrap.mjs --profile YOUR_EXISTING_PROFILE --runtime-root "$HOME/Library/Application Support/ClientAcquisitionLoop" --apply
export CAL_HOST="$HOME/Library/Application Support/ClientAcquisitionLoop/config/host.production.json"
```

Copy secrets/runtime.env.example to secrets/runtime.env and chmod 600. Fill DATABASE_URL (managed or local PostgreSQL), CAL_LINK_SECRET, CAL_RELEASE_FILE pointing to your approved product release. Bootstrap reads the existing Hermes model.default through the official CLI and copies it into a newly created campaign when available; it never selects or changes your model. If that setting cannot be read, enter the existing model in campaign.models. Configure campaign with actual industry/source, product/policy IDs, cost limits/evidence; set configuration_status to configured and enabled to true. Keep mode dry_run and publication.target local for first installation. Set the existing Hermes profile timezone to Asia/Seoul. No fabricated product claims or placeholder policies qualify as approved inputs. PGlite is only for single-process fixtures.

```sh
npm ci
npm run install:mac -- --config "$CAL_HOST" --apply
npm run doctor:mac -- --config "$CAL_HOST"
npm run status:mac -- --config "$CAL_HOST"
```

First install runs PostgreSQL migration, campaign/product initialization and readiness check before setup, immutable release validation, worker activation and Hermes sync. An existing installed release must use deploy/update so migration occurs under the deployment pause. New schedules remain paused. It requires no local website: dry_run plus publication.target local uses local artifacts and headless compatibility; live/cloud publication requires the health-checked cloud backend. Existing Hermes gateway must be running for cron; installation does not replace it.

The installed native client-acquisition-loop Hermes skill exposes workflow/status/trace/pause/resume wrappers. Weekly no-agent cron enqueues the durable batch, then the installed worker executes specialist role agents. No schedule pulls code. No per-company approval gate is added. Dry-run never sends real customer mail.

```sh
node scripts/mac/cli.mjs schedules-on --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs schedules-off --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs pause --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs resume --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs stop --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs start --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs logs --config "$CAL_HOST"
```

Stop affects only the owned worker; schedules-off also stops new scheduled intake. Operator resume preserves deployment pauses. Mutations default to plan without --apply; status/doctor/logs are read-only. All Mac operations require an Apple Silicon Mac. LaunchAgent startup requires the operating user to log in; it is not a pre-login daemon.

Code updates are separate from batches. Deploy packages the checked-out SHA without pulling. Explicit update checks a completely clean checkout, pinned origin URL and branch, then runs git pull --ff-only and deploy. A workflow, cron tick, restart or recovery never pulls.

```sh
node scripts/mac/cli.mjs update --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs recover --config "$CAL_HOST" --apply
node scripts/mac/cli.mjs rollback FULL_PREVIOUS_SHA --config "$CAL_HOST" --apply
```

Hermes CLI interfaces are based on the official [cron documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron), [profiles](https://hermes-agent.nousresearch.com/docs/user-guide/profiles), and [skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills). Foreign skills/scripts and existing profile configuration are preserved; owned skill files carry an ownership marker and update atomically.

## v0.7 booklet workflow (booklet-v1)

Switching a campaign to `releases.proposal_format: "booklet-v1"` with `summary_total_pages: 6` and `agents.executor: "hermes_mcp"` makes new batches prepare a six-page booklet, a scene demo and a role catalogue per company. Batches created before the switch finish in their original format. Settings, stages and operator commands are described in [the workflow runbook](agentic-workflow.ko.md).

- Deploy applies the additive migrations `004_booklet_pipeline.sql`, `005_calibration.sql` and `006_booklet_6p.sql`. `release.contract.json` declares work contract 3 and database schema 1–6; rollback to a release that supports only schema 3 is refused.
- Hermes sync installs nine Skills (`prospect-research`, `opportunity-match`, `brand-kit`, `booklet-build`, `booklet-review`, `outreach-plan`, `reply-triage`, `campaign-learn`, `booklet-pack-author`) and six agent crons named `client-acquisition:booklet-research`, `booklet-build`, `booklet-review`, `booklet-outreach`, `reply-triage` and `campaign-learn`. New crons are paused, as with the script-only crons.
- Sync reads `config get mcp_servers --json`. When the `cal` server block is missing or different, it prints the block and stops; it never edits the profile configuration. Paste the printed block into the profile's `config.yaml`, then run sync again. The block starts `scripts/mcp-server.mjs` from the runtime `current` release with the secrets file, the campaign config and the production worker role.
- Give the cron agents only web, browser, vision, delegation and the CAL MCP server. The MCP server has no tool that sends mail, changes limits, lifts a suppression or edits master content.
- Keep the first campaign on `delivery.initial_user_check_sends: 10`. Its first ten messages wait as `awaiting_user_check` until the operator approves or rejects each one with `calibration-list`, `calibration-approve` and `calibration-reject`.
- All master content is `draft` in this release. Dry-run and live campaigns have no usable card until the operator approves the charter, segments, pilot offer, booklet template, cards, booklet copy and scene demos (`npm run master:check`).

Verify on the target Mac before resuming the agent crons:

1. The installed Hermes version lists the CAL account and pack tools and completes one `next_work` call from a chat session. The native MCP names have no prefix; Windows Hermes 0.21.5 registered conversation names as `mcp__cal__<tool>`. Verify the same naming on the Mac before resuming schedules.
2. `cron create --skill` accepts several Skills for one job and the job runs with those Skills loaded.
3. The output format of `config get mcp_servers --json` matches what sync expects, and a one-hour tool call (the first Orchard repository analysis) is not cut off by the configured timeout.
4. The configured OpenAI model returns JSON that follows the strict `booklet_plan` schema.
5. A dry-run batch reaches `mark_ready` for one approved card, and the PDF, the page PNGs and the demo render on macOS with Pretendard.

## Six-page pack format (`booklet-6p`)

New batches can select `releases.proposal_format: "booklet-6p"`, `summary_total_pages: 6` and `agents.executor: "hermes_mcp"`. Set `booklet.approved_cards` for each target industry and `booklet.sender.company` and `booklet.sender.contact` to real operator-approved values. A draft card cannot enter this flow. `save_booklet_profile` replaces `save_booklet_ir`; the app recomposes each version from the approved card and recorded facts. `mark_ready` requires one passing review, six PNGs, one PDF, the email draft, sender information and an account-specific public link for the same version. The first ten messages remain under `delivery.initial_user_check_sends: 10` and require the existing operator check.

The default StoreManager checkout is `<runtime_root>/vendor/storemanager`. If an existing checkout is used, set the absolute path in host `assets.storemanager_root`. The Hermes `mcp_servers.cal.env.CAL_STOREMANAGER_ROOT` block is generated from that value. `doctor:mac` checks that the R6 mascot and bundled Pretendard font are readable before a six-page campaign is used. Sync prints a mismatched MCP block but never overwrites foreign Hermes configuration; review and paste it into the dedicated profile. The block must include the format-specific 13 account tools and 9 pack tools, `timeout: 3600`, `connect_timeout: 60`, `trust: full`, `sampling.enabled: false`, and disabled resources and prompts. No MCP tool sends mail, approves a card, changes a limit or edits master content.

The agent prompt tool names changed from the earlier `mcp_cal_` spelling to the installed Windows Hermes 0.21.5 spelling `mcp__cal__`. If an owned Mac agent cron already has the older prompt, sync stops on its spec digest instead of silently rewriting it. Inspect and remove only that CAL-owned cron with the command printed by sync, then run sync again to create the replacement paused. Do not remove unrelated Hermes jobs.

Booklet preview runs stay in the data folder. Inspect 30-day-old completed, staging and corrupt folders with `node scripts/cli.mjs booklet-runs-prune --data-dir <data-dir>`. Add `--apply` only after reviewing that list. The command never targets other folders. Card approval remains a separate operator command and requires preview IDs from the exact draft version, reviewed warnings and scene confirmation. A passing run from another draft or version is refused.

Windows local validation on 2026-09-28 used an isolated Hermes home and a fixture-only CAL MCP server. Hermes `v0.21.5+3698.g6f7a799` connected in about 5 seconds and discovered all 22 tools. This verifies local installation and discovery, not Mac mini deployment, model-authenticated chat, a live customer workflow or any send. The Mac version, actual chat display names, StoreManager checkout, Node 24 and production credentials must still be verified on the target host.

## Deployment safety details

# Mac mini deployment runbook

Mutation commands default to a printed plan; status, doctor and logs execute read-only inspections. Windows never installs services or schedules. `--apply` requires macOS arm64, an enabled host configuration, exact Node/npm/Hermes versions and explicit credentials. Examples below run from the source checkout; substitute the actual host config path.

```sh
npm run setup:mac -- --config /absolute/host.production.json
npm run deploy:mac -- --config /absolute/host.production.json
# On the target Mac, after configuring the requirements below:
npm run setup:mac -- --config /absolute/host.production.json --apply
npm run deploy:mac -- --config /absolute/host.production.json --apply
npm run status:mac -- --config /absolute/host.production.json --apply
npm run recover:mac -- --config /absolute/host.production.json --apply
npm run rollback:mac -- FULL_PREVIOUS_GIT_SHA --config /absolute/host.production.json --apply
```

Host configuration starts from `config/runtime.mac-mini.example.json`, in a host-owned directory outside Git. Set `enabled: true`, `configuration_status: "configured"`, the absolute checkout/runtime paths, `dependencies.node_exact_version: "24.21.0"`, `npm_exact_version: "10.9.3"`, `node_binary` to the absolute executable, `hermes.binary` to its installed absolute executable, and `hermes.required_version` to the exact output of that executable's `--version`. Keep the configured Hermes version installed independently: deployment never updates Hermes, changes its model, or overwrites its profile. Select an already configured profile and inspect `hermes profile show NAME`; setup fails if that profile cannot be resolved. Provision a new profile using the official CLI if needed, then configure its existing model connection.

The host role must be `mac_mini_production_worker`. The launcher and Hermes wrappers explicitly forward that role, the configured Hermes binary, and the profile to application commands; they override conflicting inherited values. Node's binary directory is prepended to PATH. Deployment invokes the absolute npm executable alongside Node, or an explicit absolute `dependencies.npm_binary` when npm lives elsewhere. Candidate browser QA discards inherited browser and artifact-output overrides so it uses the candidate's own browser installation and isolated test output.

Place `DATABASE_URL` and provider secrets in the configured `paths.secrets_file`, mode 0600. Use managed or local PostgreSQL. The production deployment adapter is `packages/runtime/deployment-db.mjs`; its records and fencing generation are authoritative. JSON records under runtime `state` are audit mirrors only. The worker and scheduler commands use `CAL_DATA_DIR` outside immutable releases.

Live/cloud publication web coordination requires `cloud.web_adapter_module`; dry-run/local publication uses headless compatibility and needs no website. Cloud publication requires `cloud.web_adapter_module`, an absolute path or path relative to runtime root. The bundled `scripts/mac/web-adapter.mjs` is a concrete adapter for an already prepared site: point that setting to an installed absolute module path and set `CAL_PUBLIC_BASE_URL` or `cloud.public_base_url`. It GETs `/api/health`, requires healthy Git identity, checks worker API versions and schema range, and optionally enforces `cloud.expected_web_sha` and `cloud.expected_web_mode`. Recovery verifies the saved web SHA again. HTTPS is required except localhost acceptance tests. This adapter never promotes Vercel; site preparation/promotion remains an operator or deployment-provider responsibility. An alternative adapter must export `createWebAdapter({config})` returning `ensureCompatible(manifest,{rollback})` and `verify(savedEvidence,manifest)`, with actual identity/compatibility verification or failure. Both old worker and new worker must support the web version before handoff. Evidence is saved in the deployment record.

Setup writes a stable control launcher under runtime `control` and validates an owned LaunchAgent plist. Existing different control/plist files cause an ownership review error. Setup does not start an unvalidated worker. Deploy boots out only `local.clientacquisition.worker`, confirms termination, atomically changes `current`, bootstraps the agent, and checks launchd PID against worker-reported SHA and release path. Login-session launchd requires the operating user to log in; it does not establish unattended pre-login operation. The worker launcher resolves `current` once and uses `execve`, preserving the supervised PID.

Deployment snapshots only committed Git files with `git archive`; a dirty tracked checkout is rejected. A unique staging directory receives target `npm ci --ignore-scripts`, build, browser install, fixture and browser tests with fixture data outside the release and secret environment variables stripped. Dependencies requiring lifecycle installation must be explicitly evaluated before changing that policy. All finalized files, browser files, installed dependency files and symlink targets are hashed. A finalized same-SHA directory must match hashes and runtime versions; it is reused without rebuilding. Corrupt final directories are never overwritten. Old releases are retained; automated pruning is deliberately absent.

For a `booklet-6p` campaign, doctor and candidate validation require its fixed brochure version and SHA pin. Include `fixtures/booklet/product-brochure/content.json`, `packages/booklet/product-brochure/html.mjs`, and the approved `product-brochure.pdf`, `manifest.json`, `pdf-check.json` under `output/pdf/product-brochure/`. The shared read-only validator checks source/renderer/PDF hashes and the passed 10-page record; it never regenerates an absent PDF or writes a material cache. Keep the configured StoreManager R6 and the release's Pretendard readable. A successful local render from the author's checkout is not proof that these files are committed in the release.

Fresh preparation and cached reuse validate before acquiring a deployment DB generation. Rollback validates the recorded target before acquiring it; `switching_worker`/`verified` recovery validates before reacquiring the ledger. Rejection preserves deployment rows, service/pointer and existing pause tokens. Candidate preparation can leave isolated staging/build files but never overwrites an immutable release. This relies on one deployment controller per runtime root: its live-owner local lock covers preparation, while DB singleton/fencing still guards subsequent deployment effects. Cross-host build coordination is not provided.

Windows local bundle verification (2026-10-01) is separate from a formal release. The kit explicitly records `kind: local_verification_not_git_release`, includes selected untracked required inputs and a separately copied R6, and excludes private configuration, model logs and DBs. Its clean-directory npm/build/doctor/stdio and archive SHA checks do not verify Apple Silicon, pinned target npm, launchd, cloud inbox or a real rollback drill. Commit the reviewed required files through the normal release process before using Git archive; no commit/push/deploy was performed by this verification.

The process lock is never stolen from a live owner. DB fencing is checked before each external effect and phase save. A drain timeout records an aborted deployment, retains the old service and removes only the deployment-owned pause. After a partial handoff, `recover` reads the authoritative ledger, validates the immutable release and web/schema state, then completes the candidate handoff. Ambiguous states keep the pause and require incident investigation. A crash during migration is not repaired by blindly rerunning it: recovery checks compatibility and leaves uncertain states paused. Rollback follows drain and compatibility checks but never calls database migration or restores business data. Operator pauses remain independent.

Drain includes running durable commands as well as generation jobs and dispatching messages. Expired command leases are fenced and returned to pending without executing their work during deployment. Pause updates share the application's work-claim transaction gate, preventing a new command from being claimed after the deployment pause commits.

Hermes sync uses the existing profile, writes owned Python wrappers in its `scripts` directory and calls official `cron create/edit --no-agent --script` interfaces. Names use the `client-acquisition:` prefix followed by `weekly`, `reconcile`, `feedback`, `material-improvement`, `report`, and `recover`. IDs are persisted and reconciled against the profile's cron registry after every create; duplicate names and ownership mismatches fail closed. Unrelated jobs are untouched. Newly created schedules are paused and editing preserves existing pause state. After target acceptance, enable the intended schedules explicitly with `hermes -p NAME cron resume JOB_ID`. Gateway ownership must be checked against Hermes Desktop or an existing multiplexer before using the official `hermes -p NAME gateway install`; this application never restarts another profile or installs a second gateway automatically. Schedule delivery is local, so no chat messages are sent. Recovery calls the host deployment command directly instead of waiting on a paused worker queue.

Sync reads and validates the actual campaign file and derives every calendar expression from its schedules. The example means acquisition Monday 01:00, feedback Friday 18:30, material improvement Saturday 02:00 and report Monday 09:00, all Asia/Seoul. Both feedback schedules invoke the bounded feedback command. Inbox polling remains part of worker reconciliation. Configure the existing profile explicitly using `hermes -p NAME config set timezone Asia/Seoul`; sync checks `config get timezone --json` and rejects a conflicting profile `HERMES_TIMEZONE`. Cron create/edit receives `HERMES_TIMEZONE=Asia/Seoul` through the process environment. The actual gateway must use that same zone and have no conflicting supervisor override; verify this on target before enabling schedules. No unsupported per-job timezone flag is assumed. The application owns period deduplication/catch-up. A scheduler trigger is not permission to bypass campaign, budget, suppression, or readiness gates. See [official timezone configuration](https://hermes-agent.nousresearch.com/docs/user-guide/configuration#timezone).

Persistent fixture databases are single-process resources. The adjacent `.cal-lock` directory records PID, host and an ownership nonce. A second CLI/dev process fails immediately; close the first process before opening that directory again. A crashed owner's lock can be reclaimed after the PID is confirmed gone. Reclamation has an exclusive marker so competing openers cannot delete a new owner's lock. If a process crashes during reclamation itself, an existing `reaping` marker blocks automatic recovery: inspect process ownership and the lock before manual cleanup. Initialization failure and normal close release ownership. In-memory fixtures are unaffected.

Migrations execute inside a serialized database transaction, retain SHA-256 checksums, and skip already applied matching files. Modifying or removing an applied migration is an error. Legacy schema versions without checksums are not silently adopted: recreate disposable fixtures or use a separately reviewed schema-adoption procedure for persistent data. No migration path restores business data or runs down migrations.

Verified here: Node 24 native tests with real temporary directories, real Git commits/archives, Unicode/spaced paths, same-SHA reuse and tamper rejection, fake service failure/recovery, drain timeout, rollback without migration, independent operator pause preservation, lock refusal, XML escaping, and Hermes ID reconciliation with injected CLI transport. Not verified here: actual Apple Silicon npm/native/browser/font installation, PDF appearance on macOS, launchd bootout/bootstrap/PID behavior, Hermes installed-version CLI behavior, real managed PostgreSQL fencing, Vercel compatibility/promotion, reboot/login, sleep, network loss, or real rollback drill. These are target acceptance requirements; no live-ready claim follows from the Windows tests.

Official interfaces checked 2026-09-22: [profile commands](https://hermes-agent.nousresearch.com/docs/reference/profile-commands), [scheduled tasks](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron), [script-only cron](https://hermes-agent.nousresearch.com/docs/guides/cron-script-only). Hermes runs Python wrappers with its interpreter; Node files are not registered directly as cron scripts.




Install and doctor inspect the existing Hermes chat/cron help with bounded read-only calls and reject missing workflow flags. This proves only CLI flag availability, not successful generation with the actual model account. They never upgrade Hermes automatically.
