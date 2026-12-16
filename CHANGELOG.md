# Changelog

## Unreleased

- Added four read-only Codex skills for Neon questions, Git reviews, adversarial reviews and local usage. They use the same companion as Claude Code.

## 0.3.0 — 2026-12-01

- Verified against `agy` 1.5.21 on macOS arm64, with a Gemini Enterprise Plus sign-in. The offline and live test suites pass.
- `--shell` works on Gemini Enterprise sign-ins. The plugin denied `unsandboxed(*)`, a rule consumer sign-ins ignore and business sign-ins enforce. Because `agy` runs without its own sandbox under the plugin's kernel sandbox, it counts every command as unsandboxed, so every command was refused, even `echo` (seen on 1.5.21 with a Gemini Enterprise sign-in). `--shell` no longer denies that rule; it was already ignored on consumer sign-ins. The kernel sandbox, which is what confines `--shell`, is unchanged, and read and write modes still deny the rule.
- Gemini Enterprise sign-ins work out of the box. The network allowlist now includes `businessaicode.<region>.rep.googleapis.com`, which these sign-ins need for their admin controls. Before, every run failed with `failed to fetch BAIC admin controls … Forbidden` unless the host was added to `AGY_COMPANION_MODEL_HOSTS`.
- `/agy:setup` runs a zero-token `agy /usage` inside the sandbox and egress proxy, as a real run would. If a Google host the sign-in needs is refused, setup fails and names it; other probe failures are only a warning. It also shows the sign-in type, the Google Cloud billing project, and whether `agy` reports quota for the sign-in. Before, setup could report ready while every run failed.
- A run that fails because a Google sign-in endpoint was refused now ends as `sign-in endpoint blocked by the plugin's network policy` (exit 19) and names the host. This applies in read and write modes; in `--shell` a command's own refused request could look the same, so it stays a warning there. One such run used to be reported as an empty response.
- Egress warnings now separate Google hosts from others. Non-Google hosts, such as `agy`'s own MCP servers, are blocked by design and no longer come with advice to add them to `AGY_COMPANION_MODEL_HOSTS`. `/agy:setup` warns if that variable lists a non-Google host.
- New `/agy:usage [--days <n>]`: tokens (uncached input, cached input, output, thinking) by model and day for this plugin's runs on this machine, including failed and cancelled ones. It reads a new token ledger, `usage.jsonl`, and job folders still on disk.
- New `/agy:usage --account [--project <id>]` for Google Cloud sign-ins: all use on the billing project, from every user, machine and client. It shows the included-quota window (used, limit, reset) from Cloud Monitoring, and calls and tokens by model, client and day from the `businessaicode.googleapis.com/inference_response` log, split into included and overage. It reads through the user's own `gcloud` sign-in, never `agy`'s, and needs read access to the project's logs and metrics. Quota metrics are found by prefix, so any Enterprise tier works.
- Neither usage view shows prices.
- Report footers show cached input tokens (on top of agy's total, which excludes them) and the Google Cloud quota project.
- On a Google Cloud sign-in, the quota hint points to the project's quotas, budget and billing, and to `/agy:usage --account`, instead of `agy`'s `/usage`, which doesn't report quota there. Billing-disabled errors are classified as quota.

## 0.2.2 — 2026-12-01

- Verified against `agy` 1.5.20 on macOS arm64. The offline and live test suites pass.
- New model aliases `carbon` (`gemini-4-carbon-<effort>`) and `orchestrator-carbon`. `orchestrator-argon` now points to `gemini-pro-orchestrator-argon`. On agy 1.5.20 a consumer Google sign-in offers Neon, Hydrogen and Carbon. `argon` and `flash` stay for sign-ins that offer them, such as a `GEMINI_API_KEY`. The README and the runtime skill now say that available models depend on your sign-in.
- `--resume` with a conversation that no longer exists now fails with a clear message to rerun with `--fresh`. Since agy 1.5.20 an unknown conversation ID is an error; earlier versions silently started a new conversation.

## 0.2.1 — 2026-12-01

- README and `/agy:setup` now match Google's updated Antigravity terms (clause 6). The terms allow calling the unmodified `agy` as a subagent from another harness. The old warnings, which quoted FAQ text Google has since removed, are gone.

## 0.2.0 — 2026-11-19

First public release.

- `/agy:rescue`, `/agy:review`, `/agy:adversarial-review`, `/agy:status`, `/agy:result`, `/agy:cancel` and `/agy:setup`, plus an `agy-rescue` subagent Claude can delegate to.
- Three modes: read-only (default), `--write` and `--shell`. Network access in `--shell` is opt-in per host with `--allow-host`, or for any host with `--web`. Web search works in every mode.
- Every run on macOS is confined by a Seatbelt kernel sandbox and an egress proxy. Credential-looking environment variables are removed, and a post-run report lists changed files.
- Verified against `agy` 1.5.12 on macOS arm64.
