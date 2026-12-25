#!/usr/bin/env node
// ============================================================================
// ARCTOS — operational metrics and security alerts
//
// [ARCTOS-FULL-2026-08-31 / WP10 · S13-11, S13-12; ADR-017]
//
// STARTING POINT
//
// S13-11: A complete search across `apps/web/src`, `apps/worker/src`,
// `packages/*/src`, `deploy`, `scripts`, `.github` and both compose files for
// `healthchecks.io|alertmanager|prometheus|promtail|loki|sentry|
// opentelemetry|statsd|datadog` returned ZERO hits. No client in any
// package.json, no exporter in any compose file, no heartbeat in deploy/ or
// scripts/, no `schedule:` workflow that calls a health endpoint. ADR-017 had
// been at "Proposed" for 4.5 months and scheduled phase 1 for "week 1". The
// platform was unobserved; an outage was discovered through a user report.
// The RTO of 5 min promised in the DR playbook starts by definition at
// "Incident Confirmed" — there was no mechanism that confirms an incident.
//
// S13-12: There was no alert on a single security-relevant event. The data
// was there (`access_log`, `data_export_log`, `audit_log`, `job_run`), nobody
// read it. The 20+ "alert" hits in the worker are business notifications of
// the GRC model for end users, not operational alerts.
//
// WHAT THIS PROGRAM DOES
//
//  1. Structured metrics in the Prometheus text format under
//     `GET /metrics` — the basis of every scraper (Prometheus, Grafana
//     Agent, Alloy, VictoriaMetrics) and of every simple graph.
//  2. `GET /healthz`  — liveness of the exporter itself.
//  3. `GET /readyz`   — DB reachable, last evaluation fresh.
//  4. An evaluation run every `OPS_INTERVAL_SECONDS` (default 60 s) that
//     checks the four event classes required by the audit brief and raises
//     an ALERT when a threshold is exceeded:
//       * failed logins / credential stuffing
//       * mass exports
//       * break of the audit hash chain (incl. rejected write attempts)
//       * failed jobs
//     plus the operational events: failed backup, stale off-site backup,
//     overdue DR drill, schema drift.
//  5. Alert delivery via `ALERT_WEBHOOK_URL` (Slack/Teams/Mattermost/
//     Alertmanager all accept JSON via POST) and/or `HEALTHCHECKS_URL`
//     (dead man's switch: if the ping stops, the service raises the alarm).
//     Without either, the program writes the alerts in structured form to
//     stderr — then at least log evaluation applies, and the state is
//     honestly visible instead of silently absent.
//
// Why a separate process and not `/api/v1/metrics` in the web app: the
// evaluation needs cross-org read access (chain verification across all
// scopes, `access_log` of all tenants). The web app deliberately runs as
// `grc_app` under RLS (#S01-10) and must not do that. This process connects
// as `grc_worker` (BYPASSRLS, no SUPERUSER) and is NOT publicly exposed — it
// listens on 127.0.0.1 or only in the Docker network.
//
// Usage:
//   DATABASE_URL=… node scripts/ops-metrics.mjs            # server mode
//   DATABASE_URL=… node scripts/ops-metrics.mjs --once     # one run, exit
//   DATABASE_URL=… node scripts/ops-metrics.mjs --check    # exit 1 on alert
// ============================================================================
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// Database access: preferably the `postgres` client (postgres-js), which is
// in the worker image anyway — then this image needs NO postgresql-client
// package (#S08-11: minimal images). If the import fails (workstation
// without installed dependencies), it falls back to `psql`.
let sqlClient = null;
try {
  const { default: postgres } = await import("postgres");
  if (process.env.DATABASE_URL) {
    sqlClient = postgres(process.env.DATABASE_URL, {
      max: 2,
      idle_timeout: 30,
      connect_timeout: 10,
      // Evaluation only — nothing is written.
      prepare: false,
      onnotice: () => {},
    });
  }
} catch {
  sqlClient = null;
}

const ONCE = process.argv.includes("--once");
const CHECK = process.argv.includes("--check");
const PORT = Number(process.env.OPS_METRICS_PORT ?? 9105);
const HOST = process.env.OPS_METRICS_HOST ?? "0.0.0.0";
const INTERVAL_S = Number(process.env.OPS_INTERVAL_SECONDS ?? 60);
const BACKUP_DIR = process.env.BACKUP_DIR ?? "/opt/arctos/backups";
const DATABASE_URL = process.env.DATABASE_URL;

// ── Thresholds. Deliberately overridable via env, with justified defaults. ─
const T = {
  // 20 failed logins in 5 min across the whole instance. A single user with
  // typos does not reach that; a spray across many accounts does — and that
  // is exactly what fail2ban does NOT see in the Caddy log, because it lacks
  // the application semantics (#S13-12).
  failedLogins5m: Number(process.env.ALERT_FAILED_LOGINS_5M ?? 20),
  // A single account: 10 failed attempts in 5 min = targeted attack.
  failedLoginsPerAccount5m: Number(
    process.env.ALERT_FAILED_LOGINS_ACCOUNT_5M ?? 10,
  ),
  // Mass export: >50,000 records in 1 h by ONE user. The insider described
  // in S13-12 exported spread over a week — hence a daily budget as well.
  exportRows1h: Number(process.env.ALERT_EXPORT_ROWS_1H ?? 50000),
  exportRows24h: Number(process.env.ALERT_EXPORT_ROWS_24H ?? 200000),
  // Chain break: ZERO tolerance. Cf. #S13-08d.
  chainErrors: 0,
  // Failed jobs in 1 h.
  jobFailures1h: Number(process.env.ALERT_JOB_FAILURES_1H ?? 3),
  // Backup older than 26 h (ADR-015:92 names exactly this value).
  backupAgeSeconds: Number(process.env.ALERT_BACKUP_AGE_SECONDS ?? 26 * 3600),
  offsiteAgeSeconds: Number(process.env.ALERT_OFFSITE_AGE_SECONDS ?? 26 * 3600),
  // DR drill: promised monthly, 40 days of grace.
  drillAgeSeconds: Number(process.env.ALERT_DRILL_AGE_SECONDS ?? 40 * 86400),
};

const state = {
  lastRunAt: 0,
  lastRunOk: false,
  metrics: {},
  alerts: [],
  lastError: null,
};

// ── Query: postgres-js, otherwise psql ───────────────────────────────────
async function q(sql) {
  if (!DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (sqlClient) {
    const rows = await sqlClient.unsafe(sql);
    if (!rows.length) return "";
    const first = rows[0];
    const key = Object.keys(first)[0];
    return first[key] === null ? "" : String(first[key]);
  }
  const out = execFileSync(
    "psql",
    [DATABASE_URL, "-tAc", sql.replace(/\s+/g, " ")],
    {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    },
  );
  return out.trim();
}
const qNum = async (sql) => {
  const v = Number(await q(sql));
  return Number.isFinite(v) ? v : 0;
};

function fileAgeSeconds(path) {
  try {
    return Math.round((Date.now() - statSync(path).mtimeMs) / 1000);
  } catch {
    return null;
  }
}
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// ── Alert delivery ───────────────────────────────────────────────────────
const sent = new Map(); // key -> last delivery (anti-flapping)
const RESEND_AFTER_MS =
  Number(process.env.ALERT_RESEND_AFTER_SECONDS ?? 3600) * 1000;

async function deliver(alert) {
  const last = sent.get(alert.key) ?? 0;
  if (Date.now() - last < RESEND_AFTER_MS) return;
  sent.set(alert.key, Date.now());

  // Always to the log in structured form — even if no channel is configured.
  // That is the honest minimum state: visible instead of absent.
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: alert.severity === "critical" ? "error" : "warn",
      service: "arctos-ops-metrics",
      alert: alert.key,
      severity: alert.severity,
      message: alert.message,
      value: alert.value,
      threshold: alert.threshold,
      finding: alert.finding,
    }),
  );

  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        // Slack/Mattermost read `text`, Teams `text`, Alertmanager `alerts`.
        text: `[ARCTOS ${alert.severity.toUpperCase()}] ${alert.message}`,
        alerts: [
          {
            labels: {
              alertname: alert.key,
              severity: alert.severity,
              service: "arctos",
              finding: alert.finding ?? "",
            },
            annotations: { description: alert.message },
            startsAt: new Date().toISOString(),
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "error",
        service: "arctos-ops-metrics",
        message: "Alert delivery failed",
        error: String(e?.message ?? e),
      }),
    );
  }
}

async function pingHeartbeat(ok) {
  const url = process.env.HEALTHCHECKS_URL;
  if (!url) return;
  try {
    await fetch(ok ? url : `${url}/fail`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    /* The dead man's switch raises the alarm precisely when this fails. */
  }
}

// ── The evaluation run ───────────────────────────────────────────────────
async function collect() {
  const m = {};
  const alerts = [];
  const add = (key, severity, message, value, threshold, finding) => {
    alerts.push({ key, severity, message, value, threshold, finding });
  };

  // 1. Failed logins (#S13-12, row 1 of the table)
  m.arctos_failed_logins_5m = await qNum(`
    SELECT count(*) FROM access_log
    WHERE event_type IN ('login_failed','mfa_failed')
      AND created_at > now() - interval '5 minutes'`);
  if (m.arctos_failed_logins_5m > T.failedLogins5m) {
    add(
      "failed_logins_burst",
      "critical",
      `${m.arctos_failed_logins_5m} failed sign-ins in 5 minutes ` +
        `(threshold ${T.failedLogins5m}). Pattern: credential stuffing across many accounts — ` +
        `fail2ban on the Caddy log does not see this, because it lacks the application semantics.`,
      m.arctos_failed_logins_5m,
      T.failedLogins5m,
      "S13-12",
    );
  }

  const worstAccount = await q(`
    SELECT coalesce(max(c)::text, '0') FROM (
      SELECT count(*) AS c FROM access_log
      WHERE event_type IN ('login_failed','mfa_failed')
        AND created_at > now() - interval '5 minutes'
        AND email_attempted IS NOT NULL
      GROUP BY email_attempted
    ) t`);
  m.arctos_failed_logins_per_account_5m = Number(worstAccount) || 0;
  if (m.arctos_failed_logins_per_account_5m > T.failedLoginsPerAccount5m) {
    add(
      "failed_logins_single_account",
      "critical",
      `One account with ${m.arctos_failed_logins_per_account_5m} failed attempts in 5 minutes ` +
        `(threshold ${T.failedLoginsPerAccount5m}) — a targeted attack on a single account.`,
      m.arctos_failed_logins_per_account_5m,
      T.failedLoginsPerAccount5m,
      "S13-12",
    );
  }
  m.arctos_account_lockouts_1h = await qNum(`
    SELECT count(*) FROM access_log
    WHERE event_type = 'account_locked' AND created_at > now() - interval '1 hour'`);

  // 2. Mass exports (#S13-12, row 2)
  m.arctos_export_rows_1h = await qNum(`
    SELECT coalesce(max(s), 0) FROM (
      SELECT sum(coalesce(record_count,0)) AS s FROM data_export_log
      WHERE created_at > now() - interval '1 hour' GROUP BY user_id
    ) t`);
  m.arctos_export_rows_24h = await qNum(`
    SELECT coalesce(max(s), 0) FROM (
      SELECT sum(coalesce(record_count,0)) AS s FROM data_export_log
      WHERE created_at > now() - interval '24 hours' GROUP BY user_id
    ) t`);
  m.arctos_exports_personal_data_24h = await qNum(`
    SELECT count(*) FROM data_export_log
    WHERE contains_personal_data AND created_at > now() - interval '24 hours'`);
  if (m.arctos_export_rows_1h > T.exportRows1h) {
    add(
      "mass_export_hourly",
      "critical",
      `One user exported ${m.arctos_export_rows_1h} records in one hour ` +
        `(threshold ${T.exportRows1h}). data_export_log records the operation — until 2026-08-31 ` +
        `nobody read the table.`,
      m.arctos_export_rows_1h,
      T.exportRows1h,
      "S13-12",
    );
  }
  if (m.arctos_export_rows_24h > T.exportRows24h) {
    add(
      "mass_export_daily",
      "warning",
      `One user exported ${m.arctos_export_rows_24h} records in 24 hours ` +
        `(threshold ${T.exportRows24h}). That is the pattern of an insider export spread ` +
        `over days, which a purely hourly threshold does not see.`,
      m.arctos_export_rows_24h,
      T.exportRows24h,
      "S13-12",
    );
  }

  // 3. Break of the audit hash chain (#S13-12, row 3; WP4/S03-12)
  try {
    m.arctos_audit_chain_errors = await qNum(`
      SELECT coalesce(sum(
        (v->>'rowMismatches')::int + (v->>'chainMismatches')::int
        + (v->>'commitmentMismatches')::int + (v->>'redactionUnproven')::int), 0)
      FROM (
        SELECT audit_chain_verify(s) AS v
        FROM (SELECT DISTINCT previous_hash_scope AS s FROM audit_log
              WHERE previous_hash_scope IS NOT NULL) x(s)
      ) t`);
  } catch (e) {
    m.arctos_audit_chain_errors = -1;
    add(
      "audit_chain_unverifiable",
      "critical",
      `The audit chain cannot be verified: ${String(e?.message ?? e).slice(0, 200)}. ` +
        `A chain that cannot be verified is no proof.`,
      -1,
      0,
      "S13-12",
    );
  }
  if (m.arctos_audit_chain_errors > T.chainErrors) {
    add(
      "audit_chain_broken",
      "critical",
      `${m.arctos_audit_chain_errors} error(s) in the audit hash chain. The product ` +
        `sells tamper evidence; a break is an integrity incident, not an operational detail.`,
      m.arctos_audit_chain_errors,
      T.chainErrors,
      "S13-12",
    );
  }

  // Rejected write attempts on audit_log (WP4 hand-over): every row is an
  // ATTEMPT to alter the audit trail.
  try {
    m.arctos_audit_write_attempts_24h = await qNum(`
      SELECT count(*) FROM audit_log_write_attempt
      WHERE attempted_at > now() - interval '24 hours'`);
    if (m.arctos_audit_write_attempts_24h > 0) {
      add(
        "audit_write_attempt",
        "critical",
        `${m.arctos_audit_write_attempts_24h} rejected write attempt(s) on the ` +
          `audit trail in 24 h. The guard prevented them — but someone tried.`,
        m.arctos_audit_write_attempts_24h,
        0,
        "S13-12",
      );
    }
  } catch {
    m.arctos_audit_write_attempts_24h = -1;
  }

  // 4. Job failures (#S13-12, row 4; WP9 hand-over)
  try {
    m.arctos_job_failures_1h = await qNum(`
      SELECT count(*) FROM job_run
      WHERE status IN ('failed','partial') AND started_at > now() - interval '1 hour'`);
    m.arctos_job_runs_1h = await qNum(`
      SELECT count(*) FROM job_run WHERE started_at > now() - interval '1 hour'`);
    // A scheduler that no longer starts anything at all is as bad as one with
    // failures — and previously went entirely unnoticed (#S13-14).
    m.arctos_job_runs_24h = await qNum(`
      SELECT count(*) FROM job_run WHERE started_at > now() - interval '24 hours'`);
    if (m.arctos_job_failures_1h > T.jobFailures1h) {
      add(
        "job_failures",
        "warning",
        `${m.arctos_job_failures_1h} failed or partial job(s) in one ` +
          `hour (threshold ${T.jobFailures1h}). Affected are, among others, retention (Art. 17 GDPR), ` +
          `deadline monitoring (Art. 33 GDPR, HinSchG) and the audit anchoring.`,
        m.arctos_job_failures_1h,
        T.jobFailures1h,
        "S13-12",
      );
    }
    if (m.arctos_job_runs_24h === 0) {
      add(
        "scheduler_silent",
        "critical",
        `NO job was run in 24 hours. The scheduler has stopped — so neither ` +
          `deletion periods nor deadline monitoring nor the daily anchoring ` +
          `of the audit chain run (#S13-14).`,
        0,
        1,
        "S13-14",
      );
    }
  } catch {
    m.arctos_job_failures_1h = -1;
  }

  // 5. Backup, off-site, DR drill (#S13-12, rows 5-6; ADR-015:92)
  const backupStamp = readJson(join(BACKUP_DIR, ".last-run.json"));
  const backupAge = fileAgeSeconds(join(BACKUP_DIR, ".last-run.json"));
  m.arctos_backup_age_seconds = backupAge ?? -1;
  m.arctos_backup_last_status = backupStamp?.status === "ok" ? 1 : 0;
  m.arctos_backup_encrypted = backupStamp?.encrypted ? 1 : 0;
  m.arctos_backup_includes_objects = backupStamp?.objects ? 1 : 0;
  if (backupAge === null) {
    add(
      "backup_missing",
      "critical",
      `There is no backup stamp (${BACKUP_DIR}/.last-run.json). Either the backup ` +
        `does not run, or a version without a stamp is in use.`,
      -1,
      T.backupAgeSeconds,
      "S13-12",
    );
  } else if (backupAge > T.backupAgeSeconds) {
    add(
      "backup_stale",
      "critical",
      `The last backup is ${Math.round(backupAge / 3600)} h old (threshold ` +
        `${Math.round(T.backupAgeSeconds / 3600)} h). The stamp used to be written ` +
        `but read by nothing.`,
      backupAge,
      T.backupAgeSeconds,
      "S13-12",
    );
  } else if (backupStamp?.status !== "ok") {
    add(
      "backup_failed",
      "critical",
      `The last backup run ended with status "${backupStamp?.status}".`,
      0,
      1,
      "S13-12",
    );
  }
  if (backupStamp && backupStamp.encrypted === false) {
    add(
      "backup_unencrypted",
      "warning",
      `The backups are UNENCRYPTED (#S13-07). ADR-015 §1 promises encryption.`,
      0,
      1,
      "S13-07",
    );
  }
  if (backupStamp && backupStamp.objects === false) {
    add(
      "backup_without_objects",
      "critical",
      `The backup does NOT contain the DMS object store (#S13-06). After losing ` +
        `the host the document rows with hashes would remain — and the files would be gone.`,
      0,
      1,
      "S13-06",
    );
  }

  const offsiteStamp = readJson(join(BACKUP_DIR, ".offsite-last-run.json"));
  const offsiteAge = fileAgeSeconds(join(BACKUP_DIR, ".offsite-last-run.json"));
  m.arctos_offsite_backup_age_seconds = offsiteAge ?? -1;
  m.arctos_offsite_last_status = offsiteStamp?.summary?.status === "ok" ? 1 : 0;
  if (offsiteAge === null || offsiteAge > T.offsiteAgeSeconds) {
    add(
      "offsite_stale",
      "warning",
      `The off-site backup ${offsiteAge === null ? "has never run" : "is " + Math.round(offsiteAge / 3600) + " h old"} ` +
        `(threshold ${Math.round(T.offsiteAgeSeconds / 3600)} h). ADR-015:92 had provided for exactly this ` +
        `metric and it was not implemented.`,
      offsiteAge ?? -1,
      T.offsiteAgeSeconds,
      "S13-23",
    );
  } else if (offsiteStamp?.summary?.status !== "ok") {
    add(
      "offsite_failed",
      "warning",
      `The last off-site sync ended with status "${offsiteStamp?.summary?.status}". ` +
        `Previously it ended in the same situation with exit 0 and "uploaded":0.`,
      0,
      1,
      "S13-23",
    );
  }

  const drillStamp = readJson(join(BACKUP_DIR, ".dr-drill-last-run.json"));
  const drillAge = fileAgeSeconds(join(BACKUP_DIR, ".dr-drill-last-run.json"));
  m.arctos_dr_drill_age_seconds = drillAge ?? -1;
  m.arctos_dr_drill_last_status = drillStamp?.status === "ok" ? 1 : 0;
  if (drillAge === null || drillAge > T.drillAgeSeconds) {
    add(
      "dr_drill_overdue",
      "warning",
      `The DR restore drill ${drillAge === null ? "has never run" : "is " + Math.round(drillAge / 86400) + " days old"} ` +
        `(promised monthly, grace ${Math.round(T.drillAgeSeconds / 86400)} days). ` +
        `A backup without a tested restore is a promise, not proof.`,
      drillAge ?? -1,
      T.drillAgeSeconds,
      "S13-08",
    );
  } else if (drillStamp?.status !== "ok") {
    add(
      "dr_drill_failed",
      "critical",
      `The last DR drill FAILED.`,
      0,
      1,
      "S13-08",
    );
  }

  // 6. Schema drift (ADR-014 deploy gate) and runtime role (#S13-10)
  try {
    m.arctos_migrations_applied = await qNum(
      `SELECT count(*) FROM _arctos_migrations WHERE status IN ('applied','adopted')`,
    );
    m.arctos_migrations_failed = await qNum(
      `SELECT count(*) FROM _arctos_migrations WHERE status NOT IN ('applied','adopted')`,
    );
    if (m.arctos_migrations_failed > 0) {
      add(
        "migrations_failed",
        "critical",
        `${m.arctos_migrations_failed} migration(s) are NOT 'applied' in the ledger. ` +
          `The instance runs on an incomplete schema.`,
        m.arctos_migrations_failed,
        0,
        "S13-03",
      );
    }
  } catch {
    m.arctos_migrations_applied = -1;
  }

  m.arctos_rls_policies = await qNum(
    `SELECT count(*) FROM pg_policies WHERE schemaname='public'`,
  );
  m.arctos_rls_tables_without_rls = await qNum(`
    SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity
      AND c.relname NOT LIKE '\\_%'`);

  state.metrics = m;
  state.alerts = alerts;
  state.lastRunAt = Date.now();
  state.lastRunOk = true;
  state.lastError = null;

  for (const a of alerts) await deliver(a);
  // Dead man's switch: only ping if NOTHING critical is open.
  await pingHeartbeat(!alerts.some((a) => a.severity === "critical"));
  return alerts;
}

function renderPrometheus() {
  const lines = [];
  const help = {
    arctos_failed_logins_5m: "Failed sign-ins in the last 5 minutes (#S13-12)",
    arctos_failed_logins_per_account_5m:
      "Maximum failed attempts of a single account in 5 minutes",
    arctos_account_lockouts_1h: "Account lockouts in the last hour",
    arctos_export_rows_1h:
      "Largest single-user export in the last hour, in records",
    arctos_export_rows_24h: "Largest single-user export in the last 24 hours",
    arctos_exports_personal_data_24h:
      "Exports containing personal data in 24 hours",
    arctos_audit_chain_errors:
      "Errors in the audit hash chain across all scopes (-1 = cannot be verified)",
    arctos_audit_write_attempts_24h:
      "Rejected write attempts on the audit trail",
    arctos_job_failures_1h: "Failed or partial jobs in the last hour",
    arctos_job_runs_1h: "Job runs in the last hour",
    arctos_job_runs_24h:
      "Job runs in the last 24 hours (0 = scheduler stopped, #S13-14)",
    arctos_backup_age_seconds: "Age of the last backup in seconds",
    arctos_backup_last_status: "1 = last backup ok",
    arctos_backup_encrypted: "1 = backups are encrypted (#S13-07)",
    arctos_backup_includes_objects:
      "1 = backup contains the DMS object store (#S13-06)",
    arctos_offsite_backup_age_seconds:
      "Age of the off-site copy in seconds (ADR-015 §92)",
    arctos_offsite_last_status: "1 = last off-site sync ok",
    arctos_dr_drill_age_seconds:
      "Age of the last DR restore drill in seconds (#S13-08)",
    arctos_dr_drill_last_status: "1 = last DR drill passed",
    arctos_migrations_applied:
      "Applied migrations according to _arctos_migrations",
    arctos_migrations_failed: "Migrations not applied in the ledger",
    arctos_rls_policies: "Number of RLS policies in schema public",
    arctos_rls_tables_without_rls: "Tables without active ROW LEVEL SECURITY",
  };
  for (const [k, v] of Object.entries(state.metrics)) {
    if (help[k]) lines.push(`# HELP ${k} ${help[k]}`);
    lines.push(`# TYPE ${k} gauge`);
    lines.push(`${k} ${v}`);
  }
  lines.push(
    "# HELP arctos_ops_last_collect_timestamp_seconds Time of the last evaluation",
  );
  lines.push("# TYPE arctos_ops_last_collect_timestamp_seconds gauge");
  lines.push(
    `arctos_ops_last_collect_timestamp_seconds ${Math.floor(state.lastRunAt / 1000)}`,
  );
  lines.push(
    "# HELP arctos_ops_active_alerts Currently open alerts by severity",
  );
  lines.push("# TYPE arctos_ops_active_alerts gauge");
  for (const sev of ["critical", "warning"]) {
    lines.push(
      `arctos_ops_active_alerts{severity="${sev}"} ${state.alerts.filter((a) => a.severity === sev).length}`,
    );
  }
  return lines.join("\n") + "\n";
}

// ── Single run / check mode ──────────────────────────────────────────────
if (ONCE || CHECK) {
  try {
    const alerts = await collect();
    if (CHECK) {
      if (alerts.length === 0) {
        console.log("ops-metrics: no open alerts.");
        process.exit(0);
      }
      console.error(`ops-metrics: ${alerts.length} open alert(s):`);
      for (const a of alerts)
        console.error(`  [${a.severity}] ${a.key}: ${a.message}`);
      process.exit(1);
    }
    process.stdout.write(renderPrometheus());
    process.exit(0);
  } catch (e) {
    console.error(`ops-metrics: evaluation failed: ${e?.message ?? e}`);
    process.exit(2);
  }
}

// ── Server mode ──────────────────────────────────────────────────────────
const server = createServer((req, res) => {
  const url = (req.url ?? "/").split("?")[0];
  if (url === "/metrics") {
    res.writeHead(200, {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
    });
    res.end(renderPrometheus());
    return;
  }
  if (url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  if (url === "/readyz") {
    const fresh = Date.now() - state.lastRunAt < INTERVAL_S * 3000;
    const ok = state.lastRunOk && fresh;
    res.writeHead(ok ? 200 : 503, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        status: ok ? "ok" : "degraded",
        lastCollectAt: state.lastRunAt
          ? new Date(state.lastRunAt).toISOString()
          : null,
        lastError: state.lastError,
        activeAlerts: state.alerts.length,
      }),
    );
    return;
  }
  if (url === "/alerts") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ alerts: state.alerts }, null, 2));
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found\n");
});

async function tick() {
  try {
    await collect();
  } catch (e) {
    state.lastRunOk = false;
    state.lastError = String(e?.message ?? e);
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "error",
        service: "arctos-ops-metrics",
        message: "Evaluation failed",
        error: state.lastError,
      }),
    );
  }
}

server.listen(PORT, HOST, () => {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "info",
      service: "arctos-ops-metrics",
      message: `Metrics at http://${HOST}:${PORT}/metrics, evaluation every ${INTERVAL_S}s`,
      alertWebhook: process.env.ALERT_WEBHOOK_URL
        ? "configured"
        : "NOT configured (alerts to the log only)",
      heartbeat: process.env.HEALTHCHECKS_URL ? "configured" : "NOT configured",
    }),
  );
});
void tick();
setInterval(() => void tick(), INTERVAL_S * 1000);
