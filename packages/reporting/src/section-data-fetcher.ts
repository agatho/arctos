// Sprint 30: Section data fetcher — resolves data for each report section
// Each section type (table/chart/kpi) fetches from existing DB tables

import { db } from "@grc/db";
import { sql } from "drizzle-orm";

export interface FetchContext {
  orgId: string;
  /**
   * ── [N-2 · Wave 6a] FINDING: this field is read by NO data source. ────
   *
   * Measured on 2026-09-07:
   *
   *   $ grep -c "parameters" packages/reporting/src/section-data-fetcher.ts
   *   1        (exactly this declaration)
   *
   * I came across the finding via `noUnusedLocals`: the file imported
   * `eq, and, gte, lte, count` from drizzle and used not a single one of
   * them — the operators for exactly the filters that are missing here.
   *
   * Why this is more than dead code: five of the standard templates declare
   * a parameter `period` of type `daterange`
   * (`default-templates.ts:61,147,212,263,321,351`), and THREE of them write
   * it into the report text:
   *
   *   "Report generated on {{report.date}}. Period: {{period.label}}."
   *   "Audit summary report for {{period.label}}. Generated {{report.date}}."
   *   "Sustainability and ESG compliance report for {{period.label}}. …"
   *
   * `generator.ts:90-94` fills these variables and passes the same
   * parameters on as `FetchContext.parameters` — and none of the 16 data
   * sources below looks at them. A generated report thus NAMES a reporting
   * period and shows numbers that do not respect it. `fetchRiskTrend` even
   * hard-wires its own window (`interval '12 months'`), independent of any
   * parameter.
   *
   * Why it is NOT fixed here: the 16 sources fall into stock figures (risk
   * register, control inventory, average CES: the state TODAY — a period
   * filter on `created_at` would hide existing risks and make the report
   * wrong) and event figures (new additions, incidents in the period). Which
   * source belongs to which class and which date column it filters on is a
   * subject-matter decision; guessing it in passing would silently change
   * the numbers of EVERY existing report. The finding is therefore recorded
   * here and in `docs/UMSETZUNG-WELLE-6A.md` §5, instead of being half
   * fixed.
   */
  parameters: Record<string, unknown>;
}

export interface TableData {
  headers: string[];
  rows: Array<Record<string, unknown>>;
}

export interface ChartData {
  labels: string[];
  datasets: Array<{
    label: string;
    data: number[];
  }>;
}

export interface KPIData {
  value: number | string;
  label: string;
  trend?: "up" | "down" | "stable";
  previousValue?: number | string;
}

// Data source registry — maps data source identifiers to query functions
const TABLE_DATA_SOURCES: Record<
  string,
  (ctx: FetchContext) => Promise<TableData>
> = {
  "erm.risk_register": fetchRiskRegisterTable,
  "ics.control_effectiveness": fetchControlEffectivenessTable,
  "isms.incidents": fetchIncidentsTable,
  "isms.threats": fetchThreatsTable,
  "isms.vulnerabilities": fetchVulnerabilitiesTable,
};

const KPI_DATA_SOURCES: Record<
  string,
  (ctx: FetchContext) => Promise<KPIData>
> = {
  "erm.risk_count": fetchRiskCount,
  "erm.high_risk_count": fetchHighRiskCount,
  "ics.avg_ces": fetchAvgCES,
  "ics.control_count": fetchControlCount,
  "isms.incident_count": fetchIncidentCount,
  "isms.threat_count": fetchThreatCount,
  "isms.posture_score": fetchPostureScore,
};

const CHART_DATA_SOURCES: Record<
  string,
  (ctx: FetchContext) => Promise<ChartData>
> = {
  "erm.risk_by_category": fetchRiskByCategory,
  "erm.risk_trend": fetchRiskTrend,
  "ics.ces_distribution": fetchCESDistribution,
  "isms.incident_by_severity": fetchIncidentBySeverity,
};

/**
 * Fetch table data for a section
 */
export async function fetchTableData(
  dataSource: string | undefined,
  ctx: FetchContext,
): Promise<TableData> {
  if (!dataSource) return { headers: [], rows: [] };
  const fetcher = TABLE_DATA_SOURCES[dataSource];
  if (!fetcher) return { headers: [], rows: [] };
  return fetcher(ctx);
}

/**
 * Fetch chart data for a section
 */
export async function fetchChartData(
  dataSource: string | undefined,
  ctx: FetchContext,
): Promise<ChartData> {
  if (!dataSource) return { labels: [], datasets: [] };
  const fetcher = CHART_DATA_SOURCES[dataSource];
  if (!fetcher) return { labels: [], datasets: [] };
  return fetcher(ctx);
}

/**
 * Fetch KPI value for a section
 */
export async function fetchKPIValue(
  dataSource: string | undefined,
  ctx: FetchContext,
): Promise<KPIData> {
  if (!dataSource) return { value: 0, label: "N/A" };
  const fetcher = KPI_DATA_SOURCES[dataSource];
  if (!fetcher) return { value: 0, label: "N/A" };
  return fetcher(ctx);
}

// ──────────────────────────────────────────────────────────────
// ERM data sources
// ──────────────────────────────────────────────────────────────

async function fetchRiskRegisterTable(ctx: FetchContext): Promise<TableData> {
  const rows = await db.execute(sql`
    SELECT w.element_id, r.title, r.risk_category, r.inherent_likelihood,
           r.inherent_impact, r.residual_likelihood, r.residual_impact, r.status
    FROM risk r
    -- [OP-349] The element id lives on the work item, not on the risk.
    LEFT JOIN work_item w ON w.id = r.work_item_id
    WHERE r.org_id = ${ctx.orgId}
      AND r.deleted_at IS NULL
    ORDER BY (r.inherent_likelihood * r.inherent_impact) DESC NULLS LAST
    LIMIT 200
  `);
  return {
    headers: [
      "ID",
      "Title",
      "Category",
      "Inherent L",
      "Inherent I",
      "Residual L",
      "Residual I",
      "Status",
    ],
    rows: rows as unknown as Array<Record<string, unknown>>,
  };
}

// Aggregate-row helper — Postgres always returns one row from COUNT(*),
// AVG(...), etc., but the unit-test mock short-circuits db.execute to
// resolve [] (so we don't need a live DB). Rather than tighten the
// mock, treat a missing row as zero — production code is then also
// defensive against any future query shape that *can* return zero rows.
function readNumeric(result: unknown, field: string, fallback = 0): number {
  if (!result || typeof result !== "object") return fallback;
  const v = (result as Record<string, unknown>)[field];
  if (v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function fetchRiskCount(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT count(*)::int as cnt FROM risk
    WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
  `);
  return {
    value: readNumeric(result, "cnt"),
    label: "Total Risks",
  };
}

async function fetchHighRiskCount(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT count(*)::int as cnt FROM risk
    WHERE org_id = ${ctx.orgId}
      AND deleted_at IS NULL
      AND (inherent_likelihood * inherent_impact) >= 15
  `);
  return {
    value: readNumeric(result, "cnt"),
    label: "High Risks",
    trend: "stable",
  };
}

async function fetchRiskByCategory(ctx: FetchContext): Promise<ChartData> {
  const rows = await db.execute(sql`
    SELECT risk_category as category, count(*)::int as cnt
    FROM risk
    WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
    GROUP BY risk_category
    ORDER BY cnt DESC
    LIMIT 10
  `);
  const data = rows as unknown as Array<{ category: string; cnt: number }>;
  return {
    labels: data.map((r) => r.category || "Uncategorized"),
    datasets: [
      {
        label: "Risks",
        data: data.map((r) => r.cnt),
      },
    ],
  };
}

async function fetchRiskTrend(ctx: FetchContext): Promise<ChartData> {
  const rows = await db.execute(sql`
    SELECT to_char(created_at, 'YYYY-MM') as month, count(*)::int as cnt
    FROM risk
    WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
      AND created_at >= now() - interval '12 months'
    GROUP BY month
    ORDER BY month
  `);
  const data = rows as unknown as Array<{ month: string; cnt: number }>;
  return {
    labels: data.map((r) => r.month),
    datasets: [
      {
        label: "New Risks",
        data: data.map((r) => r.cnt),
      },
    ],
  };
}

// ──────────────────────────────────────────────────────────────
// ICS data sources
// ──────────────────────────────────────────────────────────────

async function fetchControlEffectivenessTable(
  ctx: FetchContext,
): Promise<TableData> {
  const rows = await db.execute(sql`
    SELECT w.element_id, c.title, ces.score AS effectiveness_score, c.status,
           c.frequency AS test_frequency, ces.last_test_at AS last_test_date
    FROM control c
    -- [OP-349] control has none of element_id, effectiveness_score,
    -- test_frequency or last_test_date. The score and the last test are in
    -- control_effectiveness_score (ces-recompute), the id on the work item.
    LEFT JOIN work_item w ON w.id = c.work_item_id
    LEFT JOIN control_effectiveness_score ces
      ON ces.control_id = c.id AND ces.org_id = c.org_id
    WHERE c.org_id = ${ctx.orgId}
      AND c.deleted_at IS NULL
    ORDER BY ces.score ASC NULLS LAST
    LIMIT 200
  `);
  return {
    headers: ["ID", "Title", "CES", "Status", "Test Frequency", "Last Test"],
    rows: rows as unknown as Array<Record<string, unknown>>,
  };
}

async function fetchAvgCES(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT coalesce(round(avg(ces.score)::numeric, 1), 0) as avg_ces
    FROM control c
    JOIN control_effectiveness_score ces
      ON ces.control_id = c.id AND ces.org_id = c.org_id
    WHERE c.org_id = ${ctx.orgId} AND c.deleted_at IS NULL
  `);
  return {
    value: readNumeric(result, "avg_ces"),
    label: "Avg. Control Effectiveness",
  };
}

async function fetchControlCount(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT count(*)::int as cnt FROM control
    WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
  `);
  return {
    value: readNumeric(result, "cnt"),
    label: "Total Controls",
  };
}

async function fetchCESDistribution(ctx: FetchContext): Promise<ChartData> {
  const rows = await db.execute(sql`
    SELECT
      CASE
        WHEN ces.score >= 80 THEN 'Effective'
        WHEN ces.score >= 60 THEN 'Partially Effective'
        WHEN ces.score >= 40 THEN 'Needs Improvement'
        ELSE 'Ineffective'
      END as bucket,
      count(*)::int as cnt
    FROM control c
    JOIN control_effectiveness_score ces
      ON ces.control_id = c.id AND ces.org_id = c.org_id
    WHERE c.org_id = ${ctx.orgId} AND c.deleted_at IS NULL
    GROUP BY bucket
    ORDER BY cnt DESC
  `);
  const data = rows as unknown as Array<{ bucket: string; cnt: number }>;
  return {
    labels: data.map((r) => r.bucket),
    datasets: [{ label: "Controls", data: data.map((r) => r.cnt) }],
  };
}

// ──────────────────────────────────────────────────────────────
// ISMS data sources
// ──────────────────────────────────────────────────────────────

async function fetchIncidentsTable(ctx: FetchContext): Promise<TableData> {
  const rows = await db.execute(sql`
    SELECT si.element_id, si.title, si.severity, si.status,
           -- [OP-349] There is no category column; the incident type is the
           -- category this table shows.
           si.detected_at, si.incident_type AS category
    FROM security_incident si
    WHERE si.org_id = ${ctx.orgId}
    ORDER BY si.detected_at DESC NULLS LAST
    LIMIT 200
  `);
  return {
    headers: ["ID", "Title", "Severity", "Status", "Detected", "Category"],
    rows: rows as unknown as Array<Record<string, unknown>>,
  };
}

async function fetchThreatsTable(ctx: FetchContext): Promise<TableData> {
  const rows = await db.execute(sql`
    SELECT t.code, t.title, t.threat_category, t.likelihood_rating
    FROM threat t
    WHERE t.org_id = ${ctx.orgId}
    ORDER BY t.likelihood_rating DESC NULLS LAST
    LIMIT 200
  `);
  return {
    headers: ["Code", "Title", "Category", "Likelihood"],
    rows: rows as unknown as Array<Record<string, unknown>>,
  };
}

async function fetchVulnerabilitiesTable(
  ctx: FetchContext,
): Promise<TableData> {
  // [OP-462] vulnerability has no cvss_score. The score comes from the CVE
  // feed (cve_feed_item.cvss_score) for vulnerabilities that carry a CVE id
  // in cve_reference; any other row shows no score.
  const rows = await db.execute(sql`
    SELECT v.title, v.severity, v.status, cfi.cvss_score
    FROM vulnerability v
    LEFT JOIN cve_feed_item cfi ON cfi.cve_id = v.cve_reference
    WHERE v.org_id = ${ctx.orgId}
    ORDER BY cfi.cvss_score DESC NULLS LAST
    LIMIT 200
  `);
  return {
    headers: ["Title", "Severity", "Status", "CVSS"],
    rows: rows as unknown as Array<Record<string, unknown>>,
  };
}

async function fetchIncidentCount(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT count(*)::int as cnt FROM security_incident
    WHERE org_id = ${ctx.orgId}
      AND status NOT IN ('closed', 'lessons_learned')
  `);
  return {
    value: readNumeric(result, "cnt"),
    label: "Open Incidents",
  };
}

async function fetchThreatCount(ctx: FetchContext): Promise<KPIData> {
  const [result] = await db.execute(sql`
    SELECT count(*)::int as cnt FROM threat
    WHERE org_id = ${ctx.orgId}
  `);
  return {
    value: readNumeric(result, "cnt"),
    label: "Total Threats",
  };
}

// ── [N-2 · Wave 6a] FINDING: an invented KPI in the report ─────────────
//
// Found via the same feedback loop as the rest of N-2 — the lint ratchet
// reported `ctx` as an unused argument. A data source that does not touch
// its context reads nothing; the function returned `value: 0`,
// `label: "Security Posture Score"`, `trend: "stable"`, with the comment
// "return placeholder if no data" — and without ever having asked for data.
//
// As a result, every generated ISMS report contained a security rating of 0
// with a stable trend, indistinguishable from a measured one. That is the
// same class of defect as `auditSlaCompliance: 0 // Placeholder` from
// `executive-kpi-snapshot.ts`, which `no-fabricated-evidence.test.ts` lists
// by name.
//
// Throwing is wrong here — it would abort the whole report instead of making
// one section honest. `KPIData.value` is `number | string`; the KPI
// therefore reports that it is not computed, and `trend` is left out,
// because there is none.
async function fetchPostureScore(): Promise<KPIData> {
  return {
    value: "n/a",
    label: "Security Posture Score (not computed)",
  };
}

async function fetchIncidentBySeverity(ctx: FetchContext): Promise<ChartData> {
  const rows = await db.execute(sql`
    SELECT severity, count(*)::int as cnt
    FROM security_incident
    WHERE org_id = ${ctx.orgId}
    GROUP BY severity
    ORDER BY cnt DESC
  `);
  const data = rows as unknown as Array<{ severity: string; cnt: number }>;
  return {
    labels: data.map((r) => r.severity),
    datasets: [{ label: "Incidents", data: data.map((r) => r.cnt) }],
  };
}

/**
 * Get list of available data sources for the template builder.
 */
export function getAvailableDataSources(): {
  tables: string[];
  charts: string[];
  kpis: string[];
} {
  return {
    tables: Object.keys(TABLE_DATA_SOURCES),
    charts: Object.keys(CHART_DATA_SOURCES),
    kpis: Object.keys(KPI_DATA_SOURCES),
  };
}
