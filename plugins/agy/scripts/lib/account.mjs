// Sign-in facts and token accounting.
//
// agy does not expose its sign-in or billing route on any interface, but its
// --log-file records them on every run (seen on 1.5.21):
//   applyAuthResult: email=…, authMethod=gcp, quotaProject=my-project
//   Fetched BAIC FetchConfigResponse: admin_controls:{…}        (business sign-ins)
// and a blocked business endpoint names the region and tier in its URL:
//   https://businessaicode.us.rep.googleapis.com/…:fetchConfig?entitlement.userTier=gcp-ge-plus-tier
// That format is internal to agy, so everything here is best-effort and fails
// silently. The email address is never parsed out or stored.
//
// Token counts come from agy's own result envelope (`usage`). The plugin does
// not price them: agy reports neither cost nor which calls fell inside a
// plan's included quota.

import fs from "node:fs";
import path from "node:path";

import { readJson, stateRoot } from "./jobs.mjs";

const LOG_SCAN_BYTES = 1024 * 1024;
const AUTH_RESULT_RE = /applyAuthResult: .*?authMethod=([A-Za-z0-9_-]+), quotaProject=([A-Za-z0-9._:-]*)/g;
const TIER_RE = /userTier=\\?"?([A-Za-z0-9_-]+)/g;
const REGION_RE = /businessaicode\.([a-z0-9-]+)\.rep\.googleapis\.com/gi;
const BUSINESS_RE = /Fetched BAIC FetchConfigResponse|admin controls refresh loop for business account|businessaicode\./i;

function lastMatch(re, text) {
  let m = null;
  for (const hit of text.matchAll(re)) m = hit;
  return m;
}

/**
 * Sign-in facts from agy's log (or error output). Returns null when nothing was recognised.
 * @returns {{authMethod: string|null, quotaProject: string|null, region: string|null, tier: string|null, business: boolean} | null}
 */
export function parseSignIn(logText) {
  const text = String(logText ?? "");
  const auth = lastMatch(AUTH_RESULT_RE, text);
  const tier = lastMatch(TIER_RE, text)?.[1] ?? null;
  const region = lastMatch(REGION_RE, text)?.[1]?.toLowerCase() ?? null;
  if (!auth && !tier && !region) return null;
  return {
    authMethod: auth?.[1] || null,
    quotaProject: auth?.[2] || null,
    region,
    tier,
    business: BUSINESS_RE.test(text) || /^gcp-/i.test(tier ?? "")
  };
}

/** The first 1 MB of a log file (agy logs its sign-in at startup), or "" when unreadable. */
export function readLogHead(logPath) {
  let fd;
  try {
    fd = fs.openSync(logPath, "r");
    const buf = Buffer.alloc(LOG_SCAN_BYTES);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

/** parseSignIn on the head of a log file. */
export function readSignIn(logPath) {
  return parseSignIn(readLogHead(logPath));
}

/** Plain-language description of a sign-in, e.g. for setup and reports. */
export function describeSignIn(s) {
  if (!s) return "unknown";
  const kind =
    s.authMethod === "gcp"
      ? s.business
        ? "Google Cloud (Gemini Enterprise / business)"
        : "Google Cloud"
      : s.authMethod === "api_key" || s.authMethod === "apikey"
        ? "Gemini API key"
        : `${s.authMethod ?? "unknown"}`;
  const bits = [kind];
  if (s.quotaProject) bits.push(`billing project \`${s.quotaProject}\``);
  if (s.tier) bits.push(`tier \`${s.tier}\``);
  if (s.region) bits.push(`region \`${s.region}\``);
  return bits.join(" · ");
}

/** True for a Gemini Enterprise (business) sign-in with a known Google Cloud quota project. */
export function billsToCloudProject(s) {
  return !!s && s.authMethod === "gcp" && !!s.quotaProject && !!s.business;
}

/**
 * agy's `/usage` buckets. On some sign-ins (seen with Gemini Enterprise) every
 * bucket reads 100% with a 1970 reset time, which means "not reported", not
 * "unused".
 * @returns {{reported: boolean, lowest: {name: string, remaining: number, resetTime: string|null} | null}}
 */
export function summarizeQuota(envelope) {
  const groups = envelope?.command?.data?.groups;
  const buckets = Array.isArray(groups) ? groups.flatMap((g) => (Array.isArray(g?.buckets) ? g.buckets : [])) : [];
  const valid = buckets.filter((b) => typeof b?.remaining_fraction === "number");
  if (!valid.length) return { reported: false, lowest: null };
  const epoch = (t) => !t || Date.parse(t) <= 0;
  if (valid.every((b) => epoch(b.reset_time))) return { reported: false, lowest: null };
  const lowest = valid.reduce((a, b) => (b.remaining_fraction < a.remaining_fraction ? b : a));
  return { reported: true, lowest: { name: lowest.name ?? lowest.id, remaining: lowest.remaining_fraction, resetTime: epoch(lowest.reset_time) ? null : lowest.reset_time } };
}

// ------------------------------------------------------------- usage ledger

export function ledgerPath(env = process.env) {
  return path.join(stateRoot(env), "usage.jsonl");
}

/** One ledger row from a finished job and its agy result envelope. */
export function ledgerEntry({ job, envelope, outcome, signIn }) {
  const u = envelope?.usage;
  if (!u || typeof u !== "object") return null;
  const n = (v) => (Number.isFinite(v) ? v : 0);
  return {
    ts: job.startedAt ?? job.createdAt ?? new Date().toISOString(),
    jobId: job.id,
    workspace: path.basename(job.workspaceRoot ?? ""),
    kind: job.kind ?? null,
    model: job.model ?? null,
    outcome: outcome ?? null,
    authMethod: signIn?.authMethod ?? null,
    quotaProject: signIn?.quotaProject ?? null,
    input: n(u.input_tokens),
    cached: n(u.cache_read_tokens),
    output: n(u.output_tokens),
    thinking: n(u.thinking_tokens),
    total: n(u.total_tokens)
  };
}

export function appendLedger(entry, env = process.env) {
  if (!entry) return;
  try {
    fs.mkdirSync(stateRoot(env), { recursive: true, mode: 0o700 });
    fs.appendFileSync(ledgerPath(env), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  } catch {
    // accounting must never fail a run
  }
}

function readLedger(env) {
  let text = "";
  try {
    text = fs.readFileSync(ledgerPath(env), "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r === "object" && r.jobId) rows.push(r);
    } catch {
      // skip a torn line
    }
  }
  return rows;
}

/** Jobs still on disk that predate the ledger (or were cut off before it was written). */
function scanJobDirs(env) {
  const root = path.join(stateRoot(env), "workspaces");
  const rows = [];
  let workspaces = [];
  try {
    workspaces = fs.readdirSync(root);
  } catch {
    return rows;
  }
  for (const ws of workspaces) {
    const jobsRoot = path.join(root, ws, "jobs");
    let ids = [];
    try {
      ids = fs.readdirSync(jobsRoot);
    } catch {
      continue;
    }
    for (const id of ids) {
      const dir = path.join(jobsRoot, id);
      const job = readJson(path.join(dir, "job.json"));
      if (!job) continue;
      let envelope = null;
      try {
        envelope = JSON.parse(fs.readFileSync(path.join(dir, "stdout.json"), "utf8"));
      } catch {
        envelope = job.usage ? { usage: job.usage } : null;
      }
      const signIn = job.signIn ?? readSignIn(path.join(dir, "agy.log"));
      const row = ledgerEntry({ job: { ...job, id: job.id ?? id }, envelope, outcome: job.outcome, signIn });
      if (row) rows.push(row);
    }
  }
  return rows;
}

/** Every recorded run: the ledger, plus older jobs still on disk. Deduplicated by job id. */
export function loadUsage(env = process.env) {
  const byId = new Map();
  for (const r of scanJobDirs(env)) byId.set(r.jobId, r);
  for (const r of readLedger(env)) byId.set(r.jobId, r); // the ledger row wins
  return [...byId.values()].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
}

function addInto(acc, r) {
  acc.runs += 1;
  acc.input += r.input;
  acc.cached += r.cached;
  acc.output += r.output;
  acc.thinking += r.thinking;
  acc.total += r.total;
  return acc;
}

const zero = () => ({ runs: 0, input: 0, cached: 0, output: 0, thinking: 0, total: 0 });

/** Local calendar day (YYYY-MM-DD) of an ISO timestamp. */
function localDay(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "unknown";
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Totals for the last `days` days: overall, by model, by day, by billing project.
 * @param {ReturnType<typeof loadUsage>} rows
 */
export function summarizeUsage(rows, { days = 30, now = Date.now() } = {}) {
  const since = now - days * 86_400_000;
  const inWindow = rows.filter((r) => Date.parse(r.ts) >= since);
  const total = zero();
  const byModel = new Map();
  const byDay = new Map();
  const projects = new Set();
  for (const r of inWindow) {
    addInto(total, r);
    addInto(byModel.get(r.model ?? "unknown") ?? byModel.set(r.model ?? "unknown", zero()).get(r.model ?? "unknown"), r);
    const day = localDay(r.ts);
    addInto(byDay.get(day) ?? byDay.set(day, zero()).get(day), r);
    if (r.authMethod === "gcp" && r.quotaProject) projects.add(r.quotaProject);
  }
  return {
    days,
    total,
    byModel: [...byModel.entries()].sort((a, b) => b[1].total - a[1].total),
    byDay: [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])),
    projects: [...projects],
    oldest: rows.length ? rows[0].ts : null
  };
}
