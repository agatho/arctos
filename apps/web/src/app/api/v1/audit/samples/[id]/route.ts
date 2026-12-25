import { db, auditSample, control, audit, controlTestCampaign } from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateAuditSampleSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  planSampleSize,
  readSampleResults,
  selectAuditSamples,
  toAuditSampleDto,
} from "@/lib/audit-samples";

// [OP-472] /api/v1/audit/samples/:id — detail (with the drawn items and
// their test results), edit while planned, delete before a conclusion.

type IdCtx = { params: Promise<{ id: string }> };

function sampleWhere(orgId: string, id: string) {
  return and(eq(auditSample.id, id), eq(auditSample.orgId, orgId));
}

// GET /api/v1/audit/samples/:id
export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [row] = await selectAuditSamples(sampleWhere(ctx.orgId, id));
  if (!row) {
    return Response.json({ error: "Audit sample not found" }, { status: 404 });
  }
  return Response.json({ data: toAuditSampleDto(row, { withItems: true }) });
});

// PATCH /api/v1/audit/samples/:id — re-plan; only before the draw
export const PATCH = withErrorHandler<IdCtx>(async function PATCH(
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

  const [existing] = await db
    .select()
    .from(auditSample)
    .where(sampleWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json({ error: "Audit sample not found" }, { status: 404 });
  }
  if (existing.status !== "planned") {
    return Response.json(
      {
        error: `A sample in status '${existing.status}' can no longer be re-planned`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  const body = updateAuditSampleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
    { field: "auditId", id: d.auditId, table: audit },
    { field: "campaignId", id: d.campaignId, table: controlTestCampaign },
  ]);
  if (refError) return refError;

  const stored = readSampleResults(existing.results);
  const merged = {
    sampleMethod: d.sampleMethod ?? existing.sampleMethod,
    populationSize: d.populationSize ?? existing.populationSize,
    confidenceLevel:
      d.confidenceLevel ?? Number(existing.confidenceLevel ?? 95),
    tolerableDeviationRate:
      d.tolerableDeviationRate ?? Number(existing.tolerableError ?? 5),
    expectedDeviationRate:
      d.expectedDeviationRate ?? stored.expectedDeviationRate ?? 0,
    // An explicit size survives a re-plan only if it was given again or the
    // stored one was explicit (judgmental); otherwise it is recalculated.
    sampleSize:
      d.sampleSize !== undefined
        ? d.sampleSize
        : stored.calculation === null
          ? existing.sampleSize
          : null,
  };
  if (merged.expectedDeviationRate >= merged.tolerableDeviationRate) {
    return Response.json(
      {
        error: "expectedDeviationRate must be below tolerableDeviationRate",
        detailCode: "deviation_rate_invalid",
      },
      { status: 422 },
    );
  }
  const plan = planSampleSize(merged);
  if (!plan.ok) {
    return Response.json({ error: plan.error }, { status: 422 });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditSample)
      .set({
        ...(d.controlId !== undefined ? { controlId: d.controlId } : {}),
        ...(d.auditId !== undefined ? { auditId: d.auditId } : {}),
        ...(d.campaignId !== undefined ? { campaignId: d.campaignId } : {}),
        sampleMethod: merged.sampleMethod,
        populationSize: merged.populationSize,
        confidenceLevel: String(merged.confidenceLevel),
        tolerableError: String(merged.tolerableDeviationRate),
        sampleSize: plan.sampleSize,
        results: {
          ...stored,
          expectedDeviationRate: merged.expectedDeviationRate,
          calculation: plan.calculation,
        },
      })
      .where(sampleWhere(ctx.orgId, id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/audit/samples/:id — a concluded sample is audit evidence
export const DELETE = withErrorHandler<IdCtx>(async function DELETE(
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

  const [existing] = await db
    .select({ status: auditSample.status })
    .from(auditSample)
    .where(sampleWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json({ error: "Audit sample not found" }, { status: 404 });
  }
  if (existing.status === "completed" || existing.status === "failed") {
    return Response.json(
      {
        error: "A concluded sample cannot be deleted",
        detailCode: "record_locked",
      },
      { status: 422 },
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx.delete(auditSample).where(sampleWhere(ctx.orgId, id));
  });
  return Response.json({ data: { id, deleted: true } });
});
