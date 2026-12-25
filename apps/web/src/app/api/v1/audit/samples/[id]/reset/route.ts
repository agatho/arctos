import { db, auditSample } from "@grc/db";
import { requireModule } from "@grc/auth";
import { canTransitionAuditSample } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { readSampleResults } from "@/lib/audit-samples";

// [OP-472] POST /api/v1/audit/samples/:id/reset — discard a draw that was
// made on the wrong population (in_progress -> planned). Allowed only while
// no item has a test result: redrawing after seeing results would let the
// tester pick a more favourable sample. The discarded selection stays in
// the audit log.

type IdCtx = { params: Promise<{ id: string }> };

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const where = and(eq(auditSample.id, id), eq(auditSample.orgId, ctx.orgId));
  const [existing] = await db.select().from(auditSample).where(where);
  if (!existing) {
    return Response.json({ error: "Audit sample not found" }, { status: 404 });
  }
  if (!canTransitionAuditSample(existing.status, "planned")) {
    return Response.json(
      {
        error: `A sample in status '${existing.status}' cannot be reset`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }
  const stored = readSampleResults(existing.results);
  if (Object.keys(stored.testResults ?? {}).length > 0) {
    return Response.json(
      {
        error:
          "Test results have been recorded; the draw can no longer be discarded",
        detailCode: "sample_results_recorded",
      },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(auditSample)
        .set({
          status: "planned",
          sampleItems: [],
          sampledAt: null,
          sampledBy: null,
          results: {
            expectedDeviationRate: stored.expectedDeviationRate,
            calculation: stored.calculation,
          },
        })
        .where(and(where, eq(auditSample.status, "in_progress")))
        .returning();
      return row;
    },
    { actionDetail: "Sample draw discarded" },
  );
  if (!updated) {
    return Response.json(
      {
        error: "The sample changed meanwhile; reload it",
        detailCode: "concurrent_change",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
