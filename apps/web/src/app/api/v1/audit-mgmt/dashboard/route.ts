import { db, audit, auditUniverseEntry, finding } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, count, sql, lte, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/audit-mgmt/dashboard — KPIs
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const today = new Date().toISOString().split("T")[0];

  const auditBase = and(eq(audit.orgId, ctx.orgId), isNull(audit.deletedAt));

  const universeBase = and(
    eq(auditUniverseEntry.orgId, ctx.orgId),
    isNull(auditUniverseEntry.deletedAt),
  );

  const [
    [{ value: totalAudits }],
    [{ value: plannedAudits }],
    [{ value: inProgressAudits }],
    [{ value: completedAudits }],
    [{ value: overdueAudits }],
    [{ value: universeTotal }],
    [{ value: universeNeverAudited }],
    [{ value: universeOverdue }],
    findingsBySeverity,
  ] = await Promise.all([
    // Total audits
    db.select({ value: count() }).from(audit).where(auditBase),
    // Planned
    db
      .select({ value: count() })
      .from(audit)
      .where(and(auditBase, eq(audit.status, "planned"))),
    // In progress (preparation + fieldwork + reporting + review)
    db
      .select({ value: count() })
      .from(audit)
      .where(
        and(
          auditBase,
          inArray(audit.status, [
            "preparation",
            "fieldwork",
            "reporting",
            "review",
          ]),
        ),
      ),
    // Completed
    db
      .select({ value: count() })
      .from(audit)
      .where(and(auditBase, eq(audit.status, "completed"))),
    // Overdue (planned end < today and status not completed/cancelled)
    db
      .select({ value: count() })
      .from(audit)
      .where(
        and(
          auditBase,
          lte(audit.plannedEnd, today),
          sql`${audit.status} NOT IN ('completed', 'cancelled')`,
        ),
      ),
    // Universe total
    db.select({ value: count() }).from(auditUniverseEntry).where(universeBase),
    // Universe never audited
    db
      .select({ value: count() })
      .from(auditUniverseEntry)
      .where(and(universeBase, isNull(auditUniverseEntry.lastAuditDate))),
    // Universe overdue
    db
      .select({ value: count() })
      .from(auditUniverseEntry)
      .where(and(universeBase, lte(auditUniverseEntry.nextAuditDue, today))),
    // [OP-446] Open findings by severity, from every source. This counted
    // only `source = 'audit'` findings of any status, while the KPI bar above
    // it and the audit-impact KRIs count open findings of every source: the
    // page said "3 open findings" next to a severity tile of zeros.
    db
      .select({
        severity: finding.severity,
        count: count(),
      })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, ctx.orgId),
          isNull(finding.deletedAt),
          inArray(finding.status, ["identified", "in_remediation"]),
        ),
      )
      .groupBy(finding.severity),
  ]);

  const universeCoverage =
    universeTotal > 0
      ? Math.round(
          ((universeTotal - universeNeverAudited) / universeTotal) * 100,
        )
      : 0;

  return Response.json({
    data: {
      totalAudits,
      plannedAudits,
      inProgressAudits,
      completedAudits,
      overdueAudits,
      universe: {
        total: universeTotal,
        neverAudited: universeNeverAudited,
        overdue: universeOverdue,
        coveragePercent: universeCoverage,
      },
      findingsBySeverity: findingsBySeverity.reduce(
        (acc, row) => {
          acc[row.severity] = row.count;
          return acc;
        },
        {} as Record<string, number>,
      ),
    },
  });
});
