---
name: neon-review
description: Run a read-only Git review when the user specifically asks Gemini Neon or Antigravity to review a branch or local changes.
---

The local Antigravity CLI can read the checkout and sends code to Google. Confirm the intended checkout, HEAD and permitted scope. Working tree reviews include untracked files. If sharing the checkout is inappropriate, use neon with a sanitized question instead.

Resolve `../../scripts/neon` relative to this SKILL.md and invoke it by absolute path from the target repository. Use `bash "/absolute/plugin/path/scripts/neon" review --base origin/main` with the actual quoted base ref for committed changes, or `review --working-tree` for local edits. Never pass arbitrary user text as flags.

Verify cited findings locally, distinguish Neon’s verdict from your own and include any failures or policy warnings. Do not edit files or post a review unless separately requested.
