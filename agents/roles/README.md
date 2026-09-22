# Versioned Hermes roles

Each v1 prompt is loaded from this directory and sent as JSON over stdin by `packages/agents/index.mjs`. Prompt versions are recorded in runner results. These roles generate advisory structured outputs; they cannot authorize sending, publish artifacts, or change releases.

Hermes invocation uses a configured profile/model and role overrides, one turn, no tools, and `--ignore-rules` to suppress project rules, memory and preloaded skills. No `--skills` are loaded: the versioned role instructions travel in the input itself.

Protocol source checked 2026-09-22: https://github.com/NousResearch/hermes-agent/blob/main/website/docs/reference/cli-commands.md . Official documentation defines `--query-file -`, `--format stream-json`, `--max-turns`, `--ignore-rules`, and the terminal result event with exit_code, text, tokens and session_id.

Validation checks shape, references, subject headers, unsupported numerical/URL additions and credential-like output. It cannot prove the semantic truth of arbitrary prose. The review role and application claim/eligibility gates remain required. Fixtures are explicitly simulated and do not establish live Hermes/provider readiness.
