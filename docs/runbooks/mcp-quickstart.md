# CAL MCP Quick Start

Node 24 (`.node-version`) and npm are required. Windows, macOS and Linux use the
same source entry. Linux also needs Chromium's system libraries. Hermes itself
and its model authentication are supplied by the host, not this package.

Fresh installation/rendering was verified on Windows with Node 24.21.0. macOS
and Linux use the same source path but were not executed on physical hosts in
this work. External asset/browser overrides are the operator's responsibility.

## First Installation

Use the `claude/cal-booklet-mcp` branch, not the repository's default branch:

```sh
git clone --branch claude/cal-booklet-mcp https://github.com/verydeeeeplearning/client-acquisition-loop.git
cd client-acquisition-loop
npm ci --ignore-scripts
npm run mcp:setup
```

For an existing checkout already on this branch, use `git pull --ff-only`, then
the same two npm commands. Preserve local edits before switching branches.
For a downloaded source package or this branch's GitHub ZIP, extract into an
empty folder and run only the two npm commands from that folder.

Setup installs Chromium if missing, checks the packaged font/R6/approved PDF,
prepares seven synthetic customers, and verifies the real stdio MCP contract.
It makes no model calls or external deliveries. The first ten sends still need
an explicit user decision, even for this prepared fixture.

Generated files:

- `runtime/mcp-local/mcp-client.json`: generic MCP client's `mcpServers.cal` block.
- `runtime/mcp-local/hermes-mcp.yaml`: Hermes's `mcp_servers.cal` block.
- `runtime/mcp-local/manifest.json`: frozen fixture inputs and state locations.

Register the generated `cal` block in the client's existing configuration and
restart that connection. Do not replace the entire existing configuration.
Use the generated direct Node command, not `npm run mcp` as the client's command:
npm's banner is not MCP protocol output. Generated arguments handle paths with
spaces and do not rely on the client's working directory.

To install the existing ten CAL Skills into an already-created Hermes home:

```sh
npm run mcp:setup -- --hermes-home /absolute/path/to/hermes-home
```

This writes only CAL-owned Skills. Foreign Skills, Hermes config, authentication,
model settings and schedules are preserved. Register the generated YAML block
separately. Windows can use its existing `C:/Users/USER/hermes-cal` home.

## Check And Update

Close the client's CAL connection before running doctor; the fixture database
has one owner at a time.

```sh
npm run mcp:doctor
```

Doctor checks browser launch, assets, fixed PDF, 22 tools and frozen cards. It
does not claim work or approve reviews. Repeating setup preserves existing
customers, state and connection files. It does not reset or overwrite them.

If a pull changes approved master/card inputs, an old frozen campaign may fail
validation. Preserve it and prepare a new state directory:

```sh
npm run mcp:setup -- --data-dir runtime/mcp-local-next
```

Use that directory's newly generated connection block. Do not re-pin or rewrite
the old release to hide a mismatch. `--case GCAF,CR1` selects a smaller fixture;
`--skip-browser` skips the download only and still requires a working browser.
`CAL_BROWSER_EXECUTABLE` and `CAL_STOREMANAGER_ROOT` remain explicit overrides.

## Source Package

```sh
npm run mcp:pack
```

The resulting `runtime/packages/cal-mcp-*/cal-mcp-source.tar.gz` includes source,
lockfile, approved cards/history/scenes, font/R6 and the fixed product PDF with
verification metadata. Secrets, `.env`, DBs, local configuration, model logs,
node_modules and large preview outputs are excluded. Every extracted input is
checked against `release-manifest.json`. Extract into an empty folder, run
`npm ci --ignore-scripts`, then `npm run mcp:setup` as above.

The source archive is distinct from Git publication, npm registry publication
and Mac service deployment. Git updates use the branch named above; the default
branch is not changed by publishing this MCP implementation branch.

## Real Operation

Quick-start is deliberately fixture-only. The original `scripts/mcp-server.mjs`
still accepts explicit `--config`, `--release`, `--accounts`, `--data-dir` for
configured operation. Real sender identity, channel eligibility, approvals,
database/storage, provider credentials and worker setup remain separate.
MCP does not send mail itself. The actual Hermes complete-workflow acceptance
is still incomplete; connection/packaging success does not resolve that gate.
See [two-material loop](coldcall-two-materials.md) and
[implementation plan](../plans/PLAN_v0.8_cal-mcp.md).
