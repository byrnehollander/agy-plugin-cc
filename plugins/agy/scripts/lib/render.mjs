// Markdown rendering for everything the companion prints.

import { formatDuration } from "./args.mjs";
import { OUTCOMES, lastLines, parseAvailableModels } from "./classify.mjs";

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

function fmtTokens(n) {
  if (n == null) return "?";
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

/** Render the compact metadata footer appended to task, review, and failure reports. */
export function footer({ job, envelope, durationMs }) {
  const u = envelope?.usage ?? {};
  const bits = [
    `job \`${job.id}\``,
    `\`${job.model}\``,
    job.policyLabel,
    formatDuration(durationMs ?? (envelope?.duration_seconds != null ? envelope.duration_seconds * 1000 : null)),
    u.total_tokens != null
      ? `${fmtTokens(u.total_tokens)} tokens${u.cache_read_tokens ? ` + ${fmtTokens(u.cache_read_tokens)} cached input` : ""} (${fmtTokens(u.output_tokens)} out, ${fmtTokens(u.thinking_tokens)} thinking)`
      : null,
    job.signIn?.authMethod === "gcp" && job.signIn.quotaProject ? `quota project \`${job.signIn.quotaProject}\`` : null,
    envelope?.conversation_id ? `conversation \`${envelope.conversation_id}\`` : null
  ].filter(Boolean);
  return `\n---\n<sub>${bits.join(" · ")}</sub>\n`;
}

function hintFor(outcome, job, classified) {
  switch (outcome) {
    case "auth":
      return "Sign in once interactively: open the Antigravity app, or run `! agy` in this session and complete the Google login, then retry. `/agy:setup` checks the state.";
    case "quota":
      if (job.signIn?.authMethod === "gcp") {
        return `A quota, rate limit or spend limit was hit on your Google Cloud sign-in${job.signIn.quotaProject ? ` (project \`${job.signIn.quotaProject}\`)` : ""}. Check the project's quotas, budget and billing account in the Cloud console, wait and retry, or use a cheaper model (\`--effort low\`, \`--model hydrogen\`). \`/agy:usage --account\` shows the plan's included quota where the project reports it.`;
      }
      return "The Antigravity plan's quota or rate limit was hit. Wait and retry, or use a cheaper model (`--effort low`, `--model hydrogen`). Run `agy` interactively and use `/usage` to see remaining quota.";
    case "blocked":
      return "Add the host to `AGY_COMPANION_MODEL_HOSTS` (comma-separated, for example in the `env` block of `~/.claude/settings.json` so every session gets it), then run `/agy:setup` to check. Please also open an issue naming the host so it can be allowed by default.";
    case "timeout":
      return job.background || job.long
        ? "Retry with a longer `--timeout`, or narrow the task."
        : "Retry with `--background` (no 10-minute limit) and/or a longer `--timeout`, or narrow the task.";
    case "model_unavailable": {
      const avail = parseAvailableModels(`${classified.envelope?.error ?? ""}\n${classified.stderr ?? ""}`);
      const list = avail.length ? `\nAvailable on this account:\n${avail.map((m) => `- ${m}`).join("\n")}` : "";
      return `Pick another model with \`--model\` (aliases: neon, argon, hydrogen, flash, orchestrator; effort via \`--effort low|medium|high|xhigh\`).${list}`;
    }
    case "denied":
      if (job.mode === "shell" && job.allowCommands?.length) {
        return "The model needed a command outside the `--allow-command` list, or a write outside the workspace / into a protected path. Add the command prefix (if you trust it) or narrow the task.";
      }
      return job.mode === "write" || job.mode === "shell"
        ? "The model tried to write outside the workspace or into a protected path (.git, .claude, ...), which ends the run. Narrow the task or make that change yourself."
        : "The model needed a permission the read-only policy does not grant. If edits were intended, rerun with `--write` (edit files) or `--shell` (edit files and run commands in the sandbox).";
    case "not_installed":
      return "Run `/agy:setup` to install and verify the Antigravity CLI.";
    case "empty":
      return "Retry once; if it repeats, check the stderr excerpt below and `/agy:setup`.";
    case "invalid_output":
      return "Retry the review; if it repeats, try `--effort high` or another model.";
    case "filtered":
      return "Rephrase the request in neutral terms (e.g. describe the code's behaviour rather than an attack), then retry.";
    default:
      return "See the stderr excerpt below. `/agy:setup` verifies the installation.";
  }
}

/** Render a failed agy run with diagnosis, next step, optional partial output, and stderr tail. */
export function renderFailure({ job, classified, stderr, durationMs, changes }) {
  const label = OUTCOMES[classified.outcome]?.label ?? classified.outcome;
  const lines = [`## agy run failed: ${label}`, "", classified.error ?? "Unknown error.", "", `**Next step:** ${hintFor(classified.outcome, job, { ...classified, stderr })}`];
  if (classified.partial && classified.response?.trim()) {
    lines.push("", "<details><summary>Partial response (incomplete; do not rely on it)</summary>", "", classified.response.trim(), "", "</details>");
  }
  if (changes && changes.files.length) lines.push("", renderChanges(changes));
  const tail = lastLines(stderr, 8);
  if (tail && !["model_unavailable", "cancelled"].includes(classified.outcome)) {
    lines.push("", "<details><summary>stderr (last lines)</summary>", "", "```", tail, "```", "", "</details>");
  }
  if (classified.warnings?.length) {
    lines.push("", ...classified.warnings.map((w) => `> ⚠️ ${w}`));
  }
  lines.push(footer({ job, envelope: classified.envelope, durationMs }));
  return lines.join("\n");
}

/** Render a completed task run report. */
export function renderTask({ job, classified, durationMs, changes }) {
  const out = [];
  out.push(`## ${job.modelLabel ?? job.model} (via Antigravity)`);
  out.push("");
  out.push(classified.response.trim() || "_(no text response)_");
  if (classified.warnings.length) {
    out.push("", ...classified.warnings.map((w) => `> ⚠️ ${w}`));
  }
  if ((job.mode === "write" || job.mode === "shell")) out.push("", renderChanges(changes));
  out.push(footer({ job, envelope: classified.envelope, durationMs }));
  return out.join("\n");
}

/** Render the post-run changed-files audit section for write-mode jobs. */
export function renderChanges(changes) {
  if (!changes) return "";
  const sensitiveSet = new Set(changes.sensitive);
  const lines = ["### Files changed by this run"];
  if (!changes.files.length) {
    lines.push("", "_No files changed._");
  } else {
    lines.push("");
    for (const f of changes.files) {
      const flag = sensitiveSet.has(f.file) ? " ⚠️ **protected path**" : "";
      lines.push(`- \`${f.file}\` (${f.change})${flag}`);
    }
  }
  if (changes.incomplete) lines.push("", "> ⚠️ The change scan hit its time budget; the list may be incomplete. Check `git status`.");
  if (changes.sensitive.length) {
    lines.push("", "> ⚠️ **A protected path changed** (" + changes.sensitive.map((f) => `\`${f}\``).join(", ") + "). Inspect it before running anything in this repo, especially git hooks.");
  }
  lines.push("", changes.shell ? "Review with `git diff` before keeping these changes." : "Review with `git diff` before keeping these changes. The model could not run tests or builds.");
  return lines.join("\n");
}

/** Render a structured (or fallback raw) review or adversarial-review report. */
export function renderReview({ job, classified, durationMs, target, context }) {
  const s = classified.structured;
  const out = [];
  const title = job.kind === "adversarial-review" ? "Adversarial review" : "Review";
  if (!s || typeof s !== "object" || !Array.isArray(s.findings)) {
    out.push(`## ${title} by ${job.modelLabel ?? job.model}`, "", "> ⚠️ The model did not return structured output; showing its raw response.", "", classified.response.trim() || "_(empty)_");
    out.push(footer({ job, envelope: classified.envelope, durationMs }));
    return out.join("\n");
  }
  const verdict = s.verdict === "approve" ? "✅ approve" : "⚠️ needs attention";
  out.push(`## ${title} by ${job.modelLabel ?? job.model}: ${verdict}`);
  out.push("", `**Target:** ${target.label}${context?.truncated ? " _(diff truncated; the model read files directly for the rest)_" : ""}`);
  out.push("", s.summary);
  const findings = [...s.findings].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) || (b.confidence ?? 0) - (a.confidence ?? 0)
  );
  if (!findings.length) {
    out.push("", "No material findings.");
  } else {
    out.push("", `### Findings (${findings.length})`);
    findings.forEach((f, i) => {
      const loc =
        f.line_start == null
          ? f.file
          : f.line_end && f.line_end !== f.line_start
            ? `${f.file}:${f.line_start}-${f.line_end}`
            : `${f.file}:${f.line_start}`;
      out.push(
        "",
        `**${i + 1}. [${String(f.severity ?? "unknown").toUpperCase()}] ${f.title}**  `,
        `\`${loc}\` · confidence ${Number(f.confidence ?? 0).toFixed(2)}`,
        "",
        f.body ?? "",
        "",
        f.recommendation ? `**Recommendation:** ${f.recommendation}` : ""
      );
    });
  }
  if (Array.isArray(s.next_steps) && s.next_steps.length) {
    out.push("", "### Next steps", ...s.next_steps.map((n) => `- ${n}`));
  }
  if (classified.warnings.length) out.push("", ...classified.warnings.map((w) => `> ⚠️ ${w}`));
  out.push(footer({ job, envelope: classified.envelope, durationMs }));
  return out.join("\n");
}

/** Render a Markdown status table for workspace jobs. */
export function renderStatus(jobs, { all = false } = {}) {
  const shown = all ? jobs : jobs.slice(0, 10);
  if (!shown.length) return "No agy jobs recorded for this workspace yet.";
  const rows = [
    "| Job | Kind | Status | Model | Mode | Started | Duration | Summary |",
    "|---|---|---|---|---|---|---|---|"
  ];
  for (const j of shown) {
    const started = j.startedAt ?? j.createdAt;
    const startedMs = started ? Date.parse(started) : Number.NaN;
    const startedLabel = Number.isFinite(startedMs) ? new Date(startedMs).toLocaleString() : "-";
    const dur = j.finishedAt
      ? formatDuration(Date.parse(j.finishedAt) - startedMs)
      : j.status === "running"
        ? `${formatDuration(Date.now() - startedMs)} (running)`
        : "-";
    const summary = String(j.summary ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 70);
    rows.push(
      `| \`${j.id}\` | ${j.kind} | ${statusIcon(j.status, j.outcome)} | ${j.model ?? "-"} | ${j.mode ?? "-"} | ${startedLabel} | ${dur} | ${summary} |`
    );
  }
  const lines = [rows.join("\n")];
  if (!all && jobs.length > shown.length) lines.push("", `_${jobs.length - shown.length} older job(s) hidden; use \`--all\`._`);
  lines.push("", "Full output: `/agy:result <job>` · Stop a running job: `/agy:cancel <job>`");
  return lines.join("\n");
}

function statusIcon(status, outcome) {
  if (status === "completed") return "✅ completed";
  if (status === "failed") return `❌ ${OUTCOMES[outcome]?.label ?? "failed"}`;
  if (status === "cancelled") return "⏹ cancelled";
  if (status === "running") return "⏳ running";
  if (status === "queued") return "⏳ queued";
  if (status === "lost") return "❓ lost";
  return status;
}

function fmtCount(n) {
  if (n == null) return "?";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  return fmtTokens(n);
}

function usageRow(label, t) {
  return `| ${label} | ${t.runs} | ${fmtCount(t.input)} | ${fmtCount(t.cached)} | ${fmtCount(t.output)} | ${fmtCount(t.thinking)} |`;
}

/** Render `usage`: token totals by model and by day, as agy reported them. */
export function renderUsage(summary, { maxDays = 14 } = {}) {
  const head = ["| | Runs | Uncached input | Cached input | Output | Thinking |", "|---|--:|--:|--:|--:|--:|"];
  const lines = [`## agy usage: last ${summary.days} days`, ""];
  if (!summary.total.runs) {
    lines.push("No runs recorded in this window.");
    return lines.join("\n");
  }
  lines.push(...head, usageRow("**All runs**", summary.total), "", "### By model", "", ...head, ...summary.byModel.map(([m, t]) => usageRow(`\`${m}\``, t)));
  const days = summary.byDay.slice(0, maxDays);
  lines.push("", `### By day${summary.byDay.length > days.length ? ` (latest ${days.length})` : ""}`, "", ...head, ...days.map(([d, t]) => usageRow(d, t)));
  lines.push("");
  if (summary.projects.length) {
    lines.push(
      `Runs on a Google Cloud sign-in used quota project ${summary.projects.map((p) => `\`${p}\``).join(", ")}. \`/agy:usage --account\` shows all use on that project (every user, machine and app), split into included quota and overage. Spend is in the project's Cloud Billing reports.`
    );
  }
  lines.push(
    "Counts are as agy reported them, for runs this plugin started on this machine, in every repository, including failed and cancelled runs. agy reports no cost, and doesn't say which runs used included quota, so no prices are shown. Use of agy or the Antigravity app outside this plugin is not included."
  );
  if (summary.oldest) lines.push("", `<sub>Oldest record: ${summary.oldest.slice(0, 10)}. Sources: \`usage.jsonl\` in the plugin's state folder, plus job folders still on disk.</sub>`);
  return lines.join("\n");
}

function localTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtPct(n) {
  return `${(n * 100).toFixed(n >= 0.95 && n < 1.1 ? 1 : 0)}%`;
}

function accountRow(label, t) {
  return `| ${label} | ${t.calls} | ${t.included} | ${t.overage} | ${fmtCount(t.uncached)} | ${fmtCount(t.cached)} | ${fmtCount(t.output)} | ${fmtCount(t.thinking)} |`;
}

/** Render `usage --account`: project-wide use from Cloud Logging and Monitoring. */
export function renderAccountUsage(r, { maxDays = 14 } = {}) {
  const s = r.summary;
  const lines = [`## agy usage on project \`${r.project}\`: last ${r.days} days`, ""];
  if (Array.isArray(r.quota) && r.quota.length) {
    lines.push("**Included quota** (Cloud Monitoring):");
    for (const q of r.quota) {
      const pct = q.limit ? q.used / q.limit : 0;
      lines.push(
        `- \`${q.limitName}\`${q.windowSize ? ` (${q.windowSize} window${q.location ? `, ${q.location}` : ""})` : ""}: ${fmtCount(q.used)} of ${fmtCount(q.limit)} used (${fmtPct(pct)})${q.resetsAt ? `, resets ${localTime(q.resetsAt)}` : ""}${pct >= 1 ? ". **Included quota is used up**: until the reset, calls are billed as overage or refused, depending on the plan." : ""}`
      );
    }
    lines.push("");
  } else if (r.quota?.error) {
    lines.push(`Included quota: not available (${r.quota.error})`, "");
  } else {
    lines.push("Included quota: the project reports no included-quota metrics.", "");
  }
  if (!s.total.calls) {
    lines.push(
      `No \`businessaicode.googleapis.com/inference_response\` log entries in this project for the window. This view needs those logs; \`/agy:usage\` without \`--account\` still shows this plugin's runs.`
    );
    return lines.join("\n");
  }
  const head = ["| | Calls | Included | Overage | Uncached input | Cached input | Output | Thinking |", "|---|--:|--:|--:|--:|--:|--:|--:|"];
  lines.push(...head, accountRow("**All calls**", s.total), "", "### By model", "", ...head, ...s.byModel.map(([m, t]) => accountRow(`\`${m}\``, t)));
  lines.push("", "### By client", "", ...head, ...s.byClient.map(([c, t]) => accountRow(`\`${c}\``, t)));
  const days = s.byDay.slice(0, maxDays);
  lines.push("", `### By day${s.byDay.length > days.length ? ` (latest ${days.length})` : ""}`, "", ...head, ...days.map(([d, t]) => accountRow(d, t)));
  lines.push(
    "",
    `Every model call logged on the project: all users (${s.users}), machines and clients, including this plugin (\`antigravity_cli\`). "Included" calls used the plan's included quota; "Overage" calls were billed beyond it. No prices are shown; spend is in the project's Cloud Billing reports.${s.total.errors ? ` ${s.total.errors} ${s.total.errors === 1 ? "call" : "calls"} ended in an error.` : ""}`
  );
  if (r.truncated) lines.push("", "> ⚠️ Stopped after 20,000 calls; older calls in the window are not counted. Use a shorter `--days`.");
  if (s.oldest) lines.push("", `<sub>Oldest logged call in the window: ${String(s.oldest).slice(0, 10)}. Log retention depends on the project's logging settings.</sub>`);
  return lines.join("\n");
}
