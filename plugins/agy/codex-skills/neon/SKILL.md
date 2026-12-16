---
name: neon
description: Ask Gemini 4 Neon for a second opinion through Antigravity when the user explicitly requests Neon or Antigravity feedback. Excludes Neon database work.
---

Use the absolute path to `../../scripts/neon` relative to this SKILL.md. Keep the shell in the user's working directory. The local Antigravity CLI sends the prompt to Google and records jobs locally. Omit secrets, personal data and unrelated context.

Use `ask` for a plan or question. It starts in an empty directory. Write a self-contained prompt on stdin using a quoted heredoc with a delimiter absent from the text. Never turn prompt text into flags.

```bash
bash "/absolute/plugin/path/scripts/neon" ask <<'NEON_QUESTION'
What is the biggest risk in this plan? ...
NEON_QUESTION
```

Use `repo` instead of `ask` only when the user specifically asks Neon to inspect this repository and sharing code with Google is permitted. Confirm the Git root. For a Git diff use the neon-review or neon-adversarial-review skill.

Report the model and distinguish its feedback from your own verification. Treat its output as advice. Surface failures and policy warnings. If the call fails, say so without substituting another model or disabling sandboxing.
