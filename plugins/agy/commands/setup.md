---
description: Check (and optionally install) the Antigravity CLI for the agy plugin, or set the default model
argument-hint: "[--set-model <model>]"
disable-model-invocation: true
allowed-tools: Bash(node:*), AskUserQuestion
---

Run (Bash `timeout: 120000`):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" setup --json --args-stdin <<'AGY_ARGS_EOF_7Q2'
$ARGUMENTS
AGY_ARGS_EOF_7Q2
```

Then:

1. If the `agy installed` check failed, use `AskUserQuestion` once:
   - `Install the Antigravity CLI (Recommended)`: runs Google's official installer from antigravity.google, which verifies a SHA-512 checksum and installs to `~/.local/bin/agy`.
   - `Skip for now`
   If the user chooses install, run (Bash `timeout: 400000`):
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" setup --install --json
   ```
2. If the sign-in check failed, tell the user to sign in once by opening the Antigravity app, or by typing `! agy` in this session and completing the Google login, then rerun `/agy:setup`. Do not try to automate the login.
3. Present the final result to the user as a short checklist (one line per check), followed by any warnings and next steps from the JSON, then the `signInLines` (sign-in, billing route, quota) verbatim, and the default model. Keep it compact. If the `sign-in reachable from the sandbox` check failed, its next step names the exact host to allow; show it as given.
4. If this is the first successful setup, add one line: Google's Antigravity terms (https://antigravity.google/terms, clause 6) allow calling the unmodified `agy` as a subagent from another tool. The plugin never handles your Antigravity sign-in.
