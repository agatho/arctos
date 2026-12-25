import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { pgArray } from "../../../_lib/pg-array";
import { auditorDashboardQuerySchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

/**
 * Days per `timeRange`. The default `quarter` is 90 days, the figure the
 * evidence metric used to hard-code.
 */
const TIME_RANGE_DAYS: Record<"month" | "quarter" | "year", number> = {
  month: 30,
  quarter: 90,
  year: 365,
};

/**
 * "Open" in the auditor's sense. The list is not invented here: the same
 * values are used by `audit-mgmt/audit-impact-kris`, `audit-mgmt/audits/
 * [id]/report`, `controls/[id]/audit-impact`, `risks/[id]/audit-impact` and
 * `risks/audit-impact-summary`.
 */
const OPEN_FINDING_STATUSES = ["identified", "in_remediation"];

// GET /api/v1/role-dashboards/data/auditor — Auditor Dashboard data
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  // [OP-176] Both parameters take effect. `timeRange` bounds the findings
  // raised in the window and the "recent evidence" figure. `status` takes
  // `finding_status` values (comma-separated) and restricts the findings
  // breakdown to them. The age staging below is by definition the open
  // findings and keeps its own status set.
  const { timeRange, status } = auditorDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const windowDays = TIME_RANGE_DAYS[timeRange];
  const statusFilter = status
    ? sql`AND status = ANY(${pgArray(status, "finding_status[]")})`
    : sql``;

  // Findings overview: the findings raised in the window.
  const findingsOverview = await db.execute(sql`
    SELECT
      severity,
      status,
      count(*)::int as count
    FROM finding
    WHERE org_id = ${ctx.orgId}
      AND created_at > now() - make_interval(days => ${windowDays})
      ${statusFilter}
    GROUP BY severity, status
    ORDER BY severity, status
  `);

  // Evidence quality metrics. `recent_evidence` is the window `timeRange`
  // names; `total_evidence` and `with_attachment` are stock figures and stay
  // unbounded.
  const [evidenceQuality] = await db.execute(sql`
    SELECT
      count(*)::int as total_evidence,
      count(*) FILTER (WHERE file_path IS NOT NULL)::int as with_attachment,
      count(*) FILTER (WHERE created_at > now() - make_interval(days => ${windowDays}))::int as recent_evidence
    FROM evidence WHERE org_id = ${ctx.orgId}
  `);

  // Open audit findings by age.
  //
  // [OP-182] This used to read `AND status = 'open'`, which is not a value of
  // the enum `finding_status`; the query failed on every call and the route
  // answered 500. The age staging is a stock picture of the OPEN findings and
  // stays unbounded by `timeRange`; its buckets are its own time axis.
  const findingsByAge = await db.execute(sql`
    SELECT
      CASE
        WHEN created_at > now() - interval '30 days' THEN 'under_30d'
        WHEN created_at > now() - interval '90 days' THEN '30_90d'
        ELSE 'over_90d'
      END as age_bucket,
      count(*)::int as count
    FROM finding
    WHERE org_id = ${ctx.orgId}
      AND status = ANY(${pgArray(OPEN_FINDING_STATUSES, "finding_status[]")})
    GROUP BY 1
  `);

  return Response.json({
    data: {
      findingsOverview,
      evidenceQuality,
      findingsByAge,
      timeRange,
      status: status ?? null,
      generatedAt: new Date().toISOString(),
    },
  });
});
