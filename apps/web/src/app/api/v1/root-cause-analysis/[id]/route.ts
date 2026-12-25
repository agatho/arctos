import { db, rootCauseAnalysis, finding, securityIncident } from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateRootCauseAnalysisSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  checkRcaPeople,
  selectRootCauseAnalyses,
  toRootCauseAnalysisDto,
} from "@/lib/root-cause-analyses";

// [OP-472] /api/v1/root-cause-analysis/:id — detail, edit, delete. Status
// changes go through /:id/transition. A closed analysis is read-only.

type IdCtx = { params: Promise<{ id: string }> };

function rcaWhere(orgId: string, id: string) {
  return and(eq(rootCauseAnalysis.id, id), eq(rootCauseAnalysis.orgId, orgId));
}

// GET /api/v1/root-cause-analysis/:id
export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [row] = await selectRootCauseAnalyses(rcaWhere(ctx.orgId, id));
  if (!row) {
    return Response.json(
      { error: "Root cause analysis not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: toRootCauseAnalysisDto(row) });
});

// PATCH /api/v1/root-cause-analysis/:id
export const PATCH = withErrorHandler<IdCtx>(async function PATCH(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
    "quality_manager",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select({ status: rootCauseAnalysis.status })
    .from(rootCauseAnalysis)
    .where(rcaWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json(
      { error: "Root cause analysis not found" },
      { status: 404 },
    );
  }
  if (existing.status === "closed") {
    return Response.json(
      { error: "A closed analysis can no longer be edited" },
      { status: 422 },
    );
  }

  const body = updateRootCauseAnalysisSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;
  if (
    existing.status === "completed" &&
    d.rootCauses !== undefined &&
    d.rootCauses.length === 0
  ) {
    return Response.json(
      { error: "A completed analysis must keep at least one root cause" },
      { status: 422 },
    );
  }

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "findingId", id: d.findingId, table: finding },
    { field: "incidentId", id: d.incidentId, table: securityIncident },
  ]);
  if (refError) return refError;
  const memberError = await checkRcaPeople(ctx.orgId, d);
  if (memberError) return memberError;

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(rootCauseAnalysis)
      .set({
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.methodology !== undefined ? { methodology: d.methodology } : {}),
        ...(d.findingId !== undefined ? { findingId: d.findingId } : {}),
        ...(d.incidentId !== undefined ? { incidentId: d.incidentId } : {}),
        ...(d.ownerId !== undefined ? { ownerId: d.ownerId } : {}),
        ...(d.dueDate !== undefined ? { dueDate: d.dueDate } : {}),
        ...(d.rootCauses !== undefined ? { rootCauses: d.rootCauses } : {}),
        ...(d.contributingFactors !== undefined
          ? { contributingFactors: d.contributingFactors }
          : {}),
        ...(d.correctiveActions !== undefined
          ? { correctiveActions: d.correctiveActions }
          : {}),
        ...(d.preventiveActions !== undefined
          ? { preventiveActions: d.preventiveActions }
          : {}),
        updatedAt: new Date(),
      })
      .where(rcaWhere(ctx.orgId, id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/root-cause-analysis/:id — not once the analysis is closed
export const DELETE = withErrorHandler<IdCtx>(async function DELETE(
  req,
  { params },
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select({ status: rootCauseAnalysis.status })
    .from(rootCauseAnalysis)
    .where(rcaWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json(
      { error: "Root cause analysis not found" },
      { status: 404 },
    );
  }
  if (existing.status === "closed") {
    return Response.json(
      { error: "A closed analysis cannot be deleted" },
      { status: 422 },
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx.delete(rootCauseAnalysis).where(rcaWhere(ctx.orgId, id));
  });
  return Response.json({ data: { id, deleted: true } });
});
