# agy-plugin-cc

Ask Google's Gemini 4 Neon for a second opinion through the [Antigravity CLI](https://antigravity.google/docs/cli/reference) (`agy`). [Codex](#codex) and [Claude Code](#claude-code) share the same companion, macOS sandbox and network allowlist. Both support read-only questions and Git reviews. Claude Code also supports delegated edits and commands.

> **Google's terms.** Google's [Antigravity terms](https://antigravity.google/terms) (clause 6) allow "running the unmodified Antigravity harness through its supported interfaces", including "calling it as a tool or subagent from another harness". That is what this plugin does. It runs Google's own `agy` CLI in headless mode, using only `agy`'s own flags. It never reads or reuses your Antigravity sign-in: `agy` loads its own credentials. The macOS sandbox limits what `agy` can read, write and reach. It doesn't change `agy` itself.
>
> The terms still forbid using Antigravity credentials, such as OAuth tokens, directly in third-party software. They also forbid modifying or bypassing the runtime, using it as a raw model proxy, and sharing or reselling access. A violation can suspend your Antigravity access, with a way to appeal. It doesn't affect the rest of your Google account. Nothing here is legal advice; read the [terms](https://antigravity.google/terms) and the [FAQ](https://antigravity.google/docs/faq) yourself.

## Requirements

- macOS, Node.js 22 or later, Git, and either Codex CLI or Claude Code with plugin support.
- Antigravity CLI on your PATH, signed in. Run `agy` in a terminal to sign in. Claude Code's `/agy:setup` can also install it.
- Outside macOS, only the Claude Code read-only mode is available, with `AGY_COMPANION_ALLOW_UNSANDBOXED=1`.

## Codex

```sh
codex plugin marketplace add byrnehollander/agy-plugin-cc
codex plugin add agy@agy-plugin-cc
```

Start a new session. Ask in plain language or name a skill directly.

| Example | What Neon sees |
|---|---|
| `$agy:neon Challenge this plan` | A standalone prompt in an empty working directory |
| `$agy:neon Inspect this repository and explain how retries work` | The prompt and the repository file list, with read access |
| `$agy:neon-review Review my branch against origin/main` | Committed changes since the merge base and repository context |
| `$agy:neon-adversarial-review Challenge my local changes, especially rollback` | Staged, unstaged and untracked changes, plus the focus and repository context |
| `$agy:neon-usage Show usage for the last seven days` | No model call. Reads the shared local ledger for both hosts |

**Check what you share.** Google receives the prompt and anything Neon reads. An empty directory omits the project file list but does not provide filesystem isolation. See the [read limits](SECURITY.md). The companion saves jobs locally. The Codex skills select Neon High and support read-only work. Claude Code's slash commands, write and shell modes remain separate.

If Codex blocks the companion's state directory or macOS refuses a nested sandbox, review the individual command before granting permission to run outside the outer sandbox. Keep the companion's own sandbox enabled.

## Claude Code

```text
/plugin marketplace add byrnehollander/agy-plugin-cc
/plugin install agy@agy-plugin-cc
/reload-plugins
/agy:setup
```

`/agy:setup` checks Node, the sandbox, `agy` and your sign-in. If `agy` is missing it offers Google's installer. To sign in, open the Antigravity app once or run `! agy` in Claude Code. To update, run `/plugin marketplace update agy-plugin-cc` and then `/reload-plugins`.

### Use in Claude Code

```text
/agy:rescue how does the retry backoff work? cite file:line
/agy:review
/agy:adversarial-review --base main focus on retry safety
/agy:rescue --shell --allow-command "npm test" fix the failing date test and make it pass
```

Neon can't see your Claude conversation, so write tasks that stand alone: the exact error, the paths, and what you have already ruled out. You can also ask Claude to "ask Neon" or "get a Gemini second opinion"; it delegates through the `agy-rescue` subagent, which stays read-only unless your request contains `--write` or `--shell`.

| Mode | Neon can | Use it for |
|---|---|---|
| read (default) | Read files and search the web | Questions, investigations, reviews |
| `--write` | Also edit files in the repo (no commands) | Small edits you will test yourself |
| `--shell` (experimental) | Also run commands in the repo | "Fix this and make the tests pass" |

`--write` and `--shell` need a git repository, so every change shows up in `git diff`. Web search works in every mode; it runs at Google. Commands in `--shell` reach only Google's model endpoints and localhost unless you add a host.

| Command | What it does |
|---|---|
| `/agy:rescue [flags] <task>` | Send a question or task; shows Neon's answer verbatim. |
| `/agy:review` / `/agy:adversarial-review [focus]` | Review uncommitted changes, or the branch against its base. Returns a verdict and findings. |
| `/agy:status`, `/agy:result [job]`, `/agy:cancel [job]` | Track, read and stop jobs. |
| `/agy:usage [--days <n>] [--account]` | Tokens used by this plugin's runs on this machine, by model and day. With `--account`: all use on your Google Cloud billing project. |
| `/agy:setup [--set-model <m>]` | Check the install, your sign-in and its billing route, and set the default model. |

| Flag | Meaning |
|---|---|
| `--write`, `--shell` | Allow edits, or edits and commands (see above). |
| `--allow-command "<prefix>"` | With `--shell`, repeatable: only these command prefixes may run. Scoping, not a security boundary. |
| `--allow-host <host>` | With `--shell`, repeatable: also let commands reach this host over HTTPS, e.g. `registry.npmjs.org` for installs. |
| `--web` | With `--shell`: let commands reach any web host. |
| `--model <m>`, `--effort <e>` | `neon` (default), `hydrogen`, `carbon`, `argon`, `flash`, or a slug from `agy models`. Which models you get depends on how you sign in; `agy models` lists yours. Effort `low`/`medium`/`high`/`xhigh`. |
| `--background`, `--timeout <d>` | Run in the background; foreground runs stop at 7 minutes. |
| `--resume`, `--fresh` | Continue the last Neon conversation in this repo, or start a new one. |
| `--base <ref>`, `--scope auto\|working-tree\|branch` | What a review covers. |

**Choosing a model.** The default is `gemini-4-neon-high`; change it with `/agy:setup --set-model <model>`. In one small comparison, Hydrogen matched Neon on a code review and a code-tracing question in about half the time; see "Choosing a model" in [`plugins/agy/skills/agy-runtime/SKILL.md`](plugins/agy/skills/agy-runtime/SKILL.md).

## Gemini Enterprise and other Google Cloud sign-ins

The plugin works with business sign-ins such as Gemini Enterprise Plus. `agy` handles the sign-in and the billing; the plugin only has to let `agy` reach the endpoints your sign-in uses, and it tells you where runs are billed.

- **Endpoints.** Enterprise sign-ins load their admin controls from `businessaicode.<region>.rep.googleapis.com`, which is allowed by default. `/agy:setup` runs a zero-token `agy` command inside the sandbox, so if your sign-in needs another Google host it fails there and names the host to add to `AGY_COMPANION_MODEL_HOSTS`. Set that variable in the `env` block of `~/.claude/settings.json` so every Claude Code session gets it; a value in `~/.zshrc` only reaches sessions started from a new shell.
- **Billing.** `/agy:setup` shows the sign-in type and its Google Cloud quota project. Gemini Enterprise uses your plan's included quota first. On plans that allow overage, the rest is billed to that project, and `agy` doesn't warn you when that starts. Every report's footer names the project.
- **Quota.** On these sign-ins `agy`'s own `/usage` shows 100% with no reset date, so it says nothing about the included quota.
- **This plugin's tokens.** `/agy:usage` totals the uncached input, cached input, output and thinking tokens `agy` reported for this plugin's runs on this machine, by model and day, including failed and cancelled runs.
- **All use on the project.** `/agy:usage --account [--project <id>]` reads the billing project directly, so it covers every user, machine and client (the `agy` CLI, the Antigravity app, this plugin). It shows the plan's included-quota window from Cloud Monitoring, and calls and tokens from the `businessaicode.googleapis.com/inference_response` log, split into included and overage. It needs the Google Cloud CLI (`gcloud`) on PATH, signed in as someone who can read the project's logs and metrics. It uses your `gcloud` sign-in, never `agy`'s. If the project has no such log entries, it says so.
- **No prices.** Neither view prices anything: rates vary by plan, region and contract. Spend is in the project's Cloud Billing reports; set a budget there for alerts. The default model is `gemini-4-neon-high`; `--effort low` or `--model hydrogen` use fewer tokens.

## Safety in brief

- A Seatbelt kernel sandbox, built on the deny-by-default policy from OpenAI's Codex CLI, confines every run. In read and write modes nothing but `agy` can execute. Writes go only to the repo (in write modes) and temp folders; `.git`, `.vscode` and `.idea` at any depth, `.claude`, `.github/workflows`, `.husky`, `.envrc`, `.mcp.json` and similar paths stay read-only. Credential stores such as `~/.ssh`, `~/.aws` and `~/.config/gh` are unreadable.
- All remote traffic goes through a local proxy that allows only Google's model and sign-in hosts (including Gemini Enterprise's regional endpoints), plus what you add in `--shell`. `agy`'s own MCP servers can't connect from plugin runs.
- Credential-looking environment variables (`*_TOKEN`, `*_SECRET`, `*_API_KEY`, `SSH_AUTH_SOCK`, …) never reach `agy`. Name one in `AGY_COMPANION_KEEP_ENV` if a command really needs it.
- After `--write` and `--shell` runs, the report lists every changed file and warns if a protected path changed. It reports; it doesn't revert.

These are limits, not a guarantee. **Google sees everything Neon reads**, and in `--shell` your login keychain is readable. Use `--shell` only on repositories you trust. [SECURITY.md](SECURITY.md) has the threat model and the full list of limitations.

## Where things are kept

Each run is a job under `~/.agy-plugin-cc/state/workspaces/<repo>-<hash>/jobs/<id>/`: `report.md`, the exact `prompt.txt` sent to `agy` (for reviews this includes the diff), `agy`'s raw output and logs, `egress.log` (hosts allowed and refused) and the `sandbox.sb` profile. The last 50 jobs per repository are kept. Token counts for every run also go to `~/.agy-plugin-cc/state/usage.jsonl` (no prompts or email addresses), which `/agy:usage` reads. Delete everything with `rm -rf ~/.agy-plugin-cc`. `agy` keeps its own history under `~/.gemini/antigravity-cli/`.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `authentication required` | Open the Antigravity app or run `! agy` to sign in, then `/agy:setup`. |
| `model unavailable` | `/agy:setup` lists your models; pick one with `--model`. |
| `stopped by permission policy` | Neon tried something the mode forbids, which ends the run. Use a wider mode or make that change yourself. |
| `sign-in endpoint blocked by the plugin's network policy` | Your sign-in needs a Google host the allowlist lacks. Add the host the report names to `AGY_COMPANION_MODEL_HOSTS`, run `/agy:setup`, and please open an issue so it can be allowed by default. |
| `Network blocked by the egress policy: <host>` | Non-Google hosts, such as `agy`'s own MCP servers, are blocked by design. In `--shell`, add `--allow-host <host>` if the task needs one. Avoid putting non-Google hosts in `AGY_COMPANION_MODEL_HOSTS`: they become reachable in every mode, and `/agy:setup` warns about them. |
| `quota / rate limit` on a Google Cloud sign-in | Check the billing project's quotas, budget and billing account in the Cloud console. `/agy:usage --account` shows the included quota where the project reports it. |
| A command is missing an environment variable | It looked like a credential; name it in `AGY_COMPANION_KEEP_ENV`. |
| `timed out` | Use `--background` or a narrower task. |

## Verified versions

`agy` 1.5.21 on macOS (Apple silicon) with a Gemini Enterprise Plus sign-in, 2026-12-01, offline and live test suites. 1.5.20 was verified with a consumer sign-in the same day (first verified on 1.5.12, 2026-11-19). `agy` changes quickly; `/agy:setup` warns when yours is newer than the last verified version.

## Credits

Command layout and review schema follow OpenAI's [codex-plugin-cc](https://github.com/openai/codex-plugin-cc). The Seatbelt base policies in `plugins/agy/sandbox-vendor/` come from [openai/codex](https://github.com/openai/codex) (Apache-2.0; see the LICENSE and NOTICE there). Prior art: [yuting0624/antigravity-for-claude-code](https://github.com/yuting0624/antigravity-for-claude-code) and [btli/antigravity-plugin-cc](https://github.com/btli/antigravity-plugin-cc).

MIT licensed, © agy-plugin-cc contributors. Not affiliated with Google, Anthropic or OpenAI. Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md).
