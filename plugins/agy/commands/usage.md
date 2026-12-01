---
description: Show tokens used by this plugin's runs, or with --account all use on the Google Cloud billing project
argument-hint: "[--days <n>] [--account [--project <id>]]"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run exactly one Bash call (no other tools; Bash `timeout: 120000`). The arguments go on stdin through a quoted heredoc, so nothing in them reaches the shell:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" usage --args-stdin <<'AGY_ARGS_EOF_7Q2'
$ARGUMENTS
AGY_ARGS_EOF_7Q2
```

Show the output as-is (it is already Markdown). Do not estimate prices or add commentary: agy reports tokens, not cost.
