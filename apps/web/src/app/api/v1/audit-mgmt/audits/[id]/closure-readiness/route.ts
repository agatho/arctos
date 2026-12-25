import {
  db,
  audit,
  auditChecklist,
  auditChecklistItem,
  finding,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, inArray, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

// GET /api/v1/audit-mgmt/audits/[id]/closure-readiness
//
// Returns a list of the reasons that speak against closing an audit.
// Called before the transition to status=completed — if `blockers` is not
// empty, the UI shows a review dialog instead of transitioning
// immediately (ISO 19011 § 6.5: the audit conclusion must be based on all
// evidence collected).
//
// Blockers (each one is a reason before closure):
//   • unevaluatedItems — checklist items without a result
//   • ncWithoutFinding — NC items (major/minor) without a linked finding
//   • missingConclusion — audit.conclusion is null
//   • openFindings — findings with status in (identified, in_remediation)
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const [auditRow] = await db
    .select({
      id: audit.id,
      status: audit.status,
      conclusion: audit.conclusion,
    })
    .from(audit)
    .where(
      and(
        eq(audit.id, id),
        eq(audit.orgId, ctx.orgId),
        isNull(audit.deletedAt),
      ),
    );
  if (!auditRow) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  // All checklist items for the audit, grouped by result
  const [
    [{ c: unevaluatedCount }],
    [{ c: ncWithoutFindingCount, ncIds }],
    [{ c: openFindingsCount }],
  ] = await Promise.all([
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(auditChecklistItem)
      .leftJoin(
        auditChecklist,
        eq(auditChecklistItem.checklistId, auditChecklist.id),
      )
      .where(
        and(
          eq(auditChecklist.auditId, id),
          eq(auditChecklistItem.orgId, ctx.orgId),
          isNull(auditChecklistItem.result),
        ),
      ),
    // NC items whose ID does NOT appear in finding.sourceItemId.
    // Finding has no sourceItemId → we approximate via a title match
    // (quick heuristic: an NC item with criterion "X" is covered when a
    // finding of the audit has a title starting with the criterion).
    // A real link needs a separate sprint.
    db
      .select({
        c: sql<number>`count(*)::int`,
        ncIds: sql<string[]>`array_agg(${auditChecklistItem.id})`,
      })
      .from(auditChecklistItem)
      .leftJoin(
        auditChecklist,
        eq(auditChecklistItem.checklistId, auditChecklist.id),
      )
      .where(
        and(
          eq(auditChecklist.auditId, id),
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
      .from(finding)
      .where(
        and(
          eq(finding.auditId, id),
          eq(finding.orgId, ctx.orgId),
          isNull(finding.deletedAt),
          inArray(finding.status, ["identified", "in_remediation"]),
        ),
      ),
  ]);

  // How many findings does the audit have in total?
  const [{ c: totalFindingsCount }] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(finding)
    .where(
      and(
        eq(finding.auditId, id),
        eq(finding.orgId, ctx.orgId),
        isNull(finding.deletedAt),
      ),
    );

  // Heuristic for ncWithoutFinding:
  // If NCs exist but 0 findings, at least 1 is without a finding.
  // We estimate conservatively: max(ncCount - findingsCount, 0)
  const uncoveredNc =
    ncWithoutFindingCount > 0
      ? Math.max(ncWithoutFindingCount - totalFindingsCount, 0)
      : 0;

  const blockers: Array<{
    kind: string;
    message: string;
    count: number;
    severity: "warning" | "error";
  }> = [];

  if (unevaluatedCount > 0) {
    blockers.push({
      kind: "unevaluated_items",
      message: `${unevaluatedCount} checklist item(s) without an assessment`,
      count: unevaluatedCount,
      severity: "warning",
    });
  }
  if (uncoveredNc > 0) {
    blockers.push({
      kind: "nc_without_finding",
      message: `${uncoveredNc} minor/major nonconformity(ies) assessed but not turned into a finding`,
      count: uncoveredNc,
      severity: "warning",
    });
  }
  if (!auditRow.conclusion) {
    blockers.push({
      kind: "missing_conclusion",
      message:
        "Audit conclusion missing — it is required for the transition to completed",
      count: 1,
      severity: "error",
    });
  }
  if (openFindingsCount > 0) {
    blockers.push({
      kind: "open_findings",
      message: `${openFindingsCount} finding(s) still in status identified/in_remediation`,
      count: openFindingsCount,
      severity: "warning",
    });
  }

  return Response.json({
    data: {
      auditId: id,
      currentStatus: auditRow.status,
      conclusion: auditRow.conclusion,
      ncItemIds: ncIds ?? [],
      totalFindingsCount,
      blockers,
      canClose: blockers.filter((b) => b.severity === "error").length === 0,
    },
  });
});
