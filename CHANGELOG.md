# Changelog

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
