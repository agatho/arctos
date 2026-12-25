import { db, auditSample, control, exceptionReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  evaluateAttributeSample,
  recordAuditSampleResultsSchema,
  type SelectedSampleItem,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { readSampleResults } from "@/lib/audit-samples";

// [OP-472] POST /api/v1/audit/samples/:id/results — record test results for
// drawn items (merged by position; a large sample may be recorded in
// several calls). Once every drawn item has a result the sample concludes:
//
//   * statistical methods — the upper deviation limit at the planned
//     confidence is compared with the tolerable rate (in_progress ->
//     completed when it does not exceed it, -> failed when it does).
//     Monetary-unit samples count sampling units: an item hit k times
//     weighs k.
//   * judgmental — no statistical inference is possible; any exception
//     fails the sample.
//
// A failed sample raises an exception report (`detected_method =
// 'sampling'`) on the sample, so the deviation enters exception tracking
// without a second manual entry.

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
  if (existing.status !== "in_progress") {
    return Response.json(
      {
        error: `Results can only be recorded for a drawn sample (status is '${existing.status}')`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  const body = recordAuditSampleResultsSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const items = (
    Array.isArray(existing.sampleItems) ? existing.sampleItems : []
  ) as SelectedSampleItem[];
  const byPosition = new Map(items.map((i) => [i.position, i]));
  const unknown = body.data.results
    .map((r) => r.position)
    .filter((p) => !byPosition.has(p));
  if (unknown.length > 0) {
    return Response.json(
      {
        error: `Positions not in the sample: ${unknown.slice(0, 20).join(", ")}`,
      },
      { status: 422 },
    );
  }

  const stored = readSampleResults(existing.results);
  const now = new Date();
  const testResults = { ...(stored.testResults ?? {}) };
  for (const r of body.data.results) {
    testResults[String(r.position)] = {
      exception: r.exception,
      ...(r.note ? { note: r.note } : {}),
      recordedBy: ctx.userId,
      recordedAt: now.toISOString(),
    };
  }

  const complete = items.every((i) => testResults[String(i.position)]);
  const exceptionItems = items.filter(
    (i) => testResults[String(i.position)]?.exception,
  );
  const isMus = existing.sampleMethod === "monetary_unit";
  const weight = (i: SelectedSampleItem) => (isMus ? (i.hits ?? 1) : 1);
  const confidence = Number(existing.confidenceLevel ?? 95);
  const tolerable = Number(existing.tolerableError ?? 5);
  const statistical = existing.sampleMethod !== "judgmental";

  const evaluation = complete
    ? {
        ...evaluateAttributeSample({
          deviations: exceptionItems.reduce((s, i) => s + weight(i), 0),
          sampleSize: items.reduce((s, i) => s + weight(i), 0),
          confidenceLevel: confidence,
          tolerableDeviationRate: tolerable,
        }),
        statistical,
      }
    : undefined;
  const concluded = evaluation
    ? statistical
      ? evaluation.supportsReliance
        ? "completed"
        : "failed"
      : exceptionItems.length === 0
        ? "completed"
        : "failed"
    : null;

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(auditSample)
        .set({
          exceptionsFound: exceptionItems.length,
          results: {
            ...stored,
            testResults,
            ...(evaluation ? { evaluation } : {}),
          },
          ...(concluded
            ? { status: concluded, reviewedBy: ctx.userId, reviewedAt: now }
            : {}),
        })
        .where(and(where, eq(auditSample.status, "in_progress")))
        .returning();

      if (row && concluded === "failed") {
        const [ctl] = existing.controlId
          ? await tx
              .select({ title: control.title })
              .from(control)
              .where(eq(control.id, existing.controlId))
          : [];
        await tx.insert(exceptionReport).values({
          orgId: ctx.orgId,
          entityType: "audit_sample",
          entityId: id,
          exceptionType: "control_failure",
          severity: "high",
          title: `Sample failed${ctl?.title ? `: ${ctl.title}` : ""}`,
          description: `${exceptionItems.length} of ${items.length} sampled items showed an exception.`,
          detectedMethod: "sampling",
          expectedValue: `<= ${tolerable}%`,
          actualValue: evaluation ? `${evaluation.upperDeviationLimit}%` : null,
          deviation: evaluation
            ? String(
                Math.round((evaluation.upperDeviationLimit - tolerable) * 100) /
                  100,
              )
            : null,
          createdBy: ctx.userId,
        });
      }
      return row;
    },
    concluded ? { actionDetail: `Sample concluded: ${concluded}` } : undefined,
  );
  if (!updated) {
    return Response.json(
      {
        error: "The sample changed while results were recorded; reload it",
        detailCode: "concurrent_change",
      },
      { status: 409 },
    );
  }

  return Response.json({
    data: {
      ...updated,
      itemsTested: Object.keys(testResults).length,
      itemsDrawn: items.length,
    },
  });
});
