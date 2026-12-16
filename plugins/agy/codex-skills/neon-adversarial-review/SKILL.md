---
name: neon-adversarial-review
description: Ask Gemini Neon to challenge a Git change for failure modes only when the user explicitly requests an adversarial Antigravity or Neon review.
---

Follow the scope, privacy and reporting instructions in `../neon-review/SKILL.md`. Use `adversarial-review` in place of `review`. Send optional focus text on stdin with a quoted heredoc and a delimiter absent from the text, or redirect stdin from /dev/null for no focus.

```bash
bash "/absolute/plugin/path/scripts/neon" adversarial-review --base origin/main <<'NEON_FOCUS'
Check the rollback path.
NEON_FOCUS
```
