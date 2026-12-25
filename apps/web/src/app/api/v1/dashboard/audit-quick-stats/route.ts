import {
  db,
  audit,
  auditChecklistItem,
  auditChecklist,
  finding,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, inArray, lt, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/dashboard/audit-quick-stats
//
// Aggregates the numbers the audit team usually needs most urgently —
// "what is due today? what is on fire?" Used in the audit module
// navigation and possibly on the dashboard.
//
// Response:
//   {
//     openAudits:       count — Audits in status planned/preparation/fieldwork/reporting/review
//     openNonconformities: count — checklist_items with result in (major, minor, nonconforming legacy)
//     overdueRemediations: count — checklist_items with remediation_deadline < today
//     openFindings:     count — finding.status in (identified, in_remediation)
//     dueSoonFindings:  count — finding.remediation_due_date <= today + 30d
//   }
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const today = new Date().toISOString().slice(0, 10);
  const in30DaysIso = new Date(Date.now() + 30 * 86400000)
    .toISOString()
    .slice(0, 10);

  // Parallelised for fast responses — typical dashboards query this.
  const [
    [{ c: openAuditsCount }],
    [{ c: openNonconformitiesCount }],
    [{ c: overdueRemediationsCount }],
    [{ c: openFindingsCount }],
    [{ c: dueSoonFindingsCount }],
  ] = await Promise.all([
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(audit)
      .where(
        and(
          eq(audit.orgId, ctx.orgId),
          isNull(audit.deletedAt),
          inArray(audit.status, [
            "planned",
            "preparation",
            "fieldwork",
            "reporting",
            "review",
          ]),
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(auditChecklistItem)
      .leftJoin(
        auditChecklist,
        eq(auditChecklistItem.checklistId, auditChecklist.id),
      )
      .where(
        and(
          eq(auditChecklistItem.orgId, ctx.orgId),
          inArray(auditChecklistItem.result, [
            "major_nonconformity",
            "minor_nonconformity",
            "nonconforming",
          ]),
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(auditChecklistItem)
      .where(
        and(
          eq(auditChecklistItem.orgId, ctx.orgId),
          // Only count NC items with a deadline in the past
          inArray(auditChecklistItem.result, [
            "major_nonconformity",
            "minor_nonconformity",
            "nonconforming",
          ]),
          lt(auditChecklistItem.remediationDeadline, today),
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, ctx.orgId),
          isNull(finding.deletedAt),
          inArray(finding.status, ["identified", "in_remediation"]),
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, ctx.orgId),
          isNull(finding.deletedAt),
          inArray(finding.status, ["identified", "in_remediation"]),
          lt(finding.remediationDueDate, in30DaysIso),
        ),
      ),
  ]);

  return Response.json({
    data: {
      openAudits: openAuditsCount,
      openNonconformities: openNonconformitiesCount,
      overdueRemediations: overdueRemediationsCount,
      openFindings: openFindingsCount,
      dueSoonFindings: dueSoonFindingsCount,
      today,
    },
  });
});
