import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/isms/assets/:id/audit-summary — Get latest audit date/result
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: assetId } = await params;

  // Query latest audit involving this asset. This is a computed view — no
  // dedicated table needed.
  //
  // [OP-462] The query walked work_item_link to asset.work_item_id, finding
  // .source_entity_id and audit.end_date; none of these columns exist. An
  // asset carries no work item, so the link now runs through the audit
  // universe: audit.audit_plan_item_id -> audit_plan_item.universe_entry_id ->
  // audit_universe_entry.entity_id = asset. Findings belong to the audit via
  // finding.audit_id; the audit date is audit.actual_end.
  const result = await db.execute(
    sql`SELECT
          a.id as audit_id,
          a.title as audit_title,
          a.actual_end as last_audit_date,
          a.status as audit_status,
          COALESCE(
            (SELECT COUNT(*) FROM finding f
             WHERE f.audit_id = a.id
               AND f.org_id = ${ctx.orgId}
               AND f.severity IN ('major_nonconformity','significant_nonconformity')),
            0
          ) as major_findings,
          CASE
            WHEN a.status = 'completed' AND NOT EXISTS (
              SELECT 1 FROM finding f
              WHERE f.audit_id = a.id
                AND f.org_id = ${ctx.orgId}
                AND f.severity IN ('major_nonconformity','significant_nonconformity','minor_nonconformity','insignificant_nonconformity')
            ) THEN 'conformity'
            WHEN a.status = 'completed' AND EXISTS (
              SELECT 1 FROM finding f
              WHERE f.audit_id = a.id
                AND f.org_id = ${ctx.orgId}
                AND f.severity IN ('major_nonconformity','significant_nonconformity')
            ) THEN 'major_non_conformity'
            WHEN a.status = 'completed' THEN 'minor_non_conformity'
            ELSE 'not_audited'
          END as audit_result
        FROM audit a
        JOIN audit_plan_item api ON api.id = a.audit_plan_item_id
        JOIN audit_universe_entry aue ON aue.id = api.universe_entry_id
        WHERE aue.entity_id = ${assetId}
          AND a.org_id = ${ctx.orgId}
          AND a.deleted_at IS NULL
          AND aue.deleted_at IS NULL
        ORDER BY a.actual_end DESC NULLS LAST
        LIMIT 1`,
  );

  const row = result[0];
  if (!row) {
    return Response.json({
      data: {
        lastAuditDate: null,
        lastAuditResult: "not_audited",
        auditId: null,
        auditTitle: null,
        majorFindings: 0,
      },
    });
  }

  return Response.json({
    data: {
      lastAuditDate: row.last_audit_date,
      lastAuditResult: row.audit_result,
      auditId: row.audit_id,
      auditTitle: row.audit_title,
      majorFindings: Number(row.major_findings),
    },
  });
});
