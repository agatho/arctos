import {
  db,
  materialityAssessment,
  materialityIro,
  materialityStakeholderEngagement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateIroSchema } from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import {
  IRO_DELETE_ROLES,
  IRO_WRITE_ROLES,
  loadMaterialityYear,
  lockedResponse,
  parseReportingYear,
} from "@/lib/esg-materiality-iro";

type Params = { params: Promise<{ year: string; id: string }> };

/** The IRO, if it belongs to the organisation and to a container of the year. */
async function findIro(orgId: string, reportingYear: number, id: string) {
  const [row] = await db
    .select({ id: materialityIro.id })
    .from(materialityIro)
    .innerJoin(
      materialityAssessment,
      eq(materialityAssessment.id, materialityIro.assessmentId),
    )
    .where(
      and(
        eq(materialityIro.id, id),
        eq(materialityIro.orgId, orgId),
        eq(materialityAssessment.orgId, orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    );
  return row;
}

/**
 * PATCH /api/v1/esg/materiality/[year]/iro/[id] — [OP-536] change an IRO.
 * The trigger recomputes is_material from the changed scores.
 */
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...IRO_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const reportingYear = parseReportingYear(p.year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }
  const id = requireUuidParam(p.id, "id");

  const body = updateIroSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (Object.keys(body.data).length === 0) {
    return Response.json({ error: "No fields to update" }, { status: 422 });
  }

  const year = await loadMaterialityYear(ctx.orgId, reportingYear);
  if (!year) {
    return Response.json({ error: "Assessment not found" }, { status: 404 });
  }
  if (year.status === "completed") return lockedResponse();

  if (!(await findIro(ctx.orgId, reportingYear, id))) {
    return Response.json({ error: "IRO not found" }, { status: 404 });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(materialityIro)
      .set({ ...body.data, updatedAt: new Date() })
      .where(
        and(eq(materialityIro.id, id), eq(materialityIro.orgId, ctx.orgId)),
      )
      .returning();
    return row;
  });

  if (!updated) {
    return Response.json({ error: "IRO not found" }, { status: 404 });
  }
  return Response.json({ data: updated });
});

/**
 * DELETE /api/v1/esg/materiality/[year]/iro/[id] — [OP-536] remove an IRO.
 * Engagements that link to it lose the link; a risk already created in the
 * ERM register from it stays there.
 */
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...IRO_DELETE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const reportingYear = parseReportingYear(p.year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }
  const id = requireUuidParam(p.id, "id");

  const year = await loadMaterialityYear(ctx.orgId, reportingYear);
  if (!year) {
    return Response.json({ error: "Assessment not found" }, { status: 404 });
  }
  if (year.status === "completed") return lockedResponse();

  if (!(await findIro(ctx.orgId, reportingYear, id))) {
    return Response.json({ error: "IRO not found" }, { status: 404 });
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .update(materialityStakeholderEngagement)
      .set({
        linkedIroIds: sql`array_remove(${materialityStakeholderEngagement.linkedIroIds}, ${id}::uuid)`,
      })
      .where(
        and(
          eq(materialityStakeholderEngagement.orgId, ctx.orgId),
          sql`${id}::uuid = ANY(${materialityStakeholderEngagement.linkedIroIds})`,
        ),
      );
    await tx
      .delete(materialityIro)
      .where(
        and(eq(materialityIro.id, id), eq(materialityIro.orgId, ctx.orgId)),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
