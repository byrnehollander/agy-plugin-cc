// Project-wide usage for Google Cloud (Gemini Enterprise) sign-ins, read from
// the billing project itself, so it covers every user, machine and client on
// that project (agy CLI, the Antigravity app, this plugin), not just this
// plugin's runs.
//
// Sources (read-only):
//   - Cloud Logging: businessaicode.googleapis.com/inference_response, one
//     entry per model call with token counts and quotaType (REGULAR_QUOTA =
//     plan's included quota, OVERAGE_QUOTA = billed beyond it). Metadata only.
//   - Cloud Monitoring: discoveryengine.googleapis.com/quota/ratev2/agentic_wtu*
//     limit and net_usage, i.e. the plan's included quota window. Metric names
//     carry the tier, so they are discovered by prefix, never hardcoded.
//
// Auth: an access token from the user's own `gcloud` CLI on PATH. Never agy's
// credentials (Google's terms forbid reusing them). The token is never
// printed or stored.

import { spawnSync } from "node:child_process";

export const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const LOG_ID = "businessaicode.googleapis.com%2Finference_response";
const QUOTA_PREFIX = "discoveryengine.googleapis.com/quota/ratev2/agentic_wtu";
const LOGGING_URL = "https://logging.googleapis.com/v2/entries:list";
const MONITORING_URL = "https://monitoring.googleapis.com/v3/projects";
const MAX_LOG_PAGES = 20; // 20k calls; more is reported as truncated

export class CloudError extends Error {}

/** Access token from `gcloud` on PATH (user credentials, then application-default). */
export function gcloudAccessToken({ spawn = spawnSync, env = process.env } = {}) {
  const tries = [
    ["auth", "print-access-token", "--quiet"],
    ["auth", "application-default", "print-access-token", "--quiet"]
  ];
  let sawGcloud = false;
  for (const args of tries) {
    const r = spawn("gcloud", args, { encoding: "utf8", timeout: 30_000, env, stdio: ["ignore", "pipe", "pipe"] });
    if (r.error?.code === "ENOENT") break;
    sawGcloud = true;
    const tok = String(r.stdout ?? "").trim();
    if (r.status === 0 && /^[A-Za-z0-9._~+/=-]{20,}$/.test(tok)) return tok;
  }
  throw new CloudError(
    sawGcloud
      ? "`gcloud` couldn't print an access token. Sign in with `gcloud auth login` (or `gcloud auth application-default login`) as someone who can read the billing project's logs and metrics, then retry."
      : "The project-wide view reads the billing project's Cloud Logging and Cloud Monitoring through your own `gcloud` CLI, which isn't on PATH. Install the Google Cloud CLI and run `gcloud auth login`, or use `/agy:usage` without `--account` for this plugin's runs."
  );
}

async function requestJson(fetchFn, url, token, init = {}) {
  let res;
  try {
    res = await fetchFn(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  } catch (e) {
    throw new CloudError(`Couldn't reach Google Cloud (${e?.cause?.code ?? e?.message ?? e}).`);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

function httpError(what, project, status, body) {
  const msg = body?.error?.message ? `: ${String(body.error.message).slice(0, 200)}` : "";
  if (status === 401 || status === 403) {
    return new CloudError(
      `Google Cloud refused to read ${what} for project \`${project}\` (HTTP ${status}${msg}). The \`gcloud\` account needs Logs Viewer and Monitoring Viewer (or similar) on that project.`
    );
  }
  return new CloudError(`Reading ${what} for project \`${project}\` failed (HTTP ${status}${msg}).`);
}

/** Inference log entries between two dates, newest first, with a page cap. */
export async function fetchInferenceEntries({ project, start, end, token, fetchFn = fetch, maxPages = MAX_LOG_PAGES }) {
  const filter = `logName="projects/${project}/logs/${LOG_ID}" AND timestamp >= "${start.toISOString()}" AND timestamp <= "${end.toISOString()}"`;
  const entries = [];
  let pageToken;
  for (let page = 0; page < maxPages; page += 1) {
    const body = { resourceNames: [`projects/${project}`], filter, orderBy: "timestamp desc", pageSize: 1000, ...(pageToken ? { pageToken } : {}) };
    const r = await requestJson(fetchFn, LOGGING_URL, token, { method: "POST", body: JSON.stringify(body) });
    if (r.status !== 200) throw httpError("Cloud Logging", project, r.status, r.body);
    entries.push(...(Array.isArray(r.body?.entries) ? r.body.entries : []));
    pageToken = r.body?.nextPageToken;
    if (!pageToken) return { entries, truncated: false };
  }
  return { entries, truncated: true };
}

/**
 * The plan's included-quota windows from Cloud Monitoring. One row per
 * limit that reports a value; empty when the project has none.
 * @returns {Promise<{limitName: string, windowSize: string|null, location: string|null, limit: number, used: number, resetsAt: string|null}[]>}
 */
export async function fetchIncludedQuota({ project, token, fetchFn = fetch, now = new Date() }) {
  const descUrl = `${MONITORING_URL}/${project}/metricDescriptors?${new URLSearchParams({ filter: `metric.type = starts_with("${QUOTA_PREFIX}")` })}`;
  const d = await requestJson(fetchFn, descUrl, token);
  if (d.status !== 200) throw httpError("Cloud Monitoring", project, d.status, d.body);
  const types = (d.body?.metricDescriptors ?? []).map((m) => m.type).filter((t) => typeof t === "string" && t.endsWith("/limit"));
  const start = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const series = async (type) => {
    const q = new URLSearchParams({ filter: `metric.type = "${type}"`, "interval.startTime": start, "interval.endTime": now.toISOString(), pageSize: "50" });
    const r = await requestJson(fetchFn, `${MONITORING_URL}/${project}/timeSeries?${q}`, token);
    return r.status === 200 && Array.isArray(r.body?.timeSeries) ? r.body.timeSeries : [];
  };
  const int = (p) => Number(p?.value?.int64Value ?? p?.value?.doubleValue ?? 0);
  const rows = [];
  for (const limitType of types) {
    const limits = await series(limitType);
    if (!limits.length) continue;
    const usage = await series(limitType.replace(/\/limit$/, "/net_usage"));
    for (const lim of limits) {
      const labels = lim.metric?.labels ?? {};
      const limit = int(lim.points?.[0]);
      if (!limit) continue;
      // Several net_usage series can exist (one per window start). Take the
      // largest one whose window is still open.
      let best = null;
      for (const u of usage) {
        const ul = u.metric?.labels ?? {};
        if (ul.limit_name !== labels.limit_name || (labels.regional_location && ul.regional_location !== labels.regional_location)) continue;
        const ws = Number(ul.window_start_time);
        const days = Number.parseInt(String(ul.window_size ?? labels.window_size ?? "7d"), 10) || 7;
        if (Number.isFinite(ws) && ws > 0 && (ws + days * 86_400) * 1000 < now.getTime()) continue;
        const v = int(u.points?.[0]);
        if (!best || v > best.used) best = { used: v, resetsAt: Number.isFinite(ws) && ws > 0 ? new Date((ws + days * 86_400) * 1000).toISOString() : null };
      }
      rows.push({
        limitName: labels.limit_name ?? limitType.split("/").slice(-2, -1)[0],
        windowSize: labels.window_size ?? null,
        location: labels.regional_location ?? null,
        limit,
        used: best?.used ?? 0,
        resetsAt: best?.resetsAt ?? null
      });
    }
  }
  return rows;
}

const zero = () => ({ calls: 0, included: 0, overage: 0, errors: 0, uncached: 0, cached: 0, output: 0, thinking: 0 });

function localDay(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "unknown";
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Totals from inference log entries: overall, by model, by client, by day. */
export function summarizeInference(entries) {
  const total = zero();
  const byModel = new Map();
  const byClient = new Map();
  const byDay = new Map();
  const users = new Set();
  let oldest = null;
  const bucket = (map, key) => map.get(key) ?? map.set(key, zero()).get(key);
  for (const e of entries) {
    const jp = e?.jsonPayload ?? {};
    const md = jp.metadata ?? {};
    const n = (k) => Number(md[k] ?? 0) || 0;
    const ts = md.callStartTime ?? e?.timestamp;
    if (ts && (!oldest || ts < oldest)) oldest = ts;
    const prompt = n("promptTokenCount");
    const cached = Math.min(n("cachedContentTokenCount"), prompt);
    const row = {
      calls: 1,
      included: md.quotaType === "REGULAR_QUOTA" ? 1 : 0,
      overage: md.quotaType === "OVERAGE_QUOTA" ? 1 : 0,
      errors: md.status && md.status !== "OK" ? 1 : 0,
      uncached: prompt - cached,
      cached,
      output: n("candidatesTokenCount"),
      thinking: n("thoughtsTokenCount")
    };
    const model = String(jp.experience ?? e?.labels?.model ?? "unknown");
    const client = String(e?.labels?.client_name ?? "unknown");
    if (e?.labels?.user_id) users.add(e.labels.user_id);
    for (const acc of [total, bucket(byModel, model), bucket(byClient, client), bucket(byDay, localDay(ts))]) {
      for (const k of Object.keys(row)) acc[k] += row[k];
    }
  }
  const sorted = (m) => [...m.entries()].sort((a, b) => b[1].calls - a[1].calls);
  return { total, byModel: sorted(byModel), byClient: sorted(byClient), byDay: [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])), users: users.size, oldest };
}

/** Everything the project-wide view needs. */
export async function accountUsage({ project, days, token, fetchFn = fetch, now = new Date() }) {
  if (!PROJECT_ID_RE.test(project)) throw new CloudError(`Not a valid Google Cloud project ID: ${JSON.stringify(project).slice(0, 80)}`);
  const start = new Date(now.getTime() - days * 86_400_000);
  const [logs, quota] = await Promise.all([
    fetchInferenceEntries({ project, start, end: now, token, fetchFn }),
    fetchIncludedQuota({ project, token, fetchFn, now }).catch((e) => ({ error: e.message }))
  ]);
  return { project, days, summary: summarizeInference(logs.entries), truncated: logs.truncated, quota };
}
