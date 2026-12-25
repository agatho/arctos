import {
  db,
  risk,
  riskTreatment,
  workItem,
  userOrganizationRole,
} from "@grc/db";
import { updateRiskTreatmentSchema } from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireOwnershipForFirstLine } from "@/lib/first-line";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PUT /api/v1/risks/:id/treatments/:treatmentId — Update treatment
//
// #WAVE24-D1: was admin/risk_manager only, which broke the obvious
// workflow of "I'm a process owner, I created a treatment via POST
// (allowed there), now I can't progress its status". Widened to the
// 1st-line operational roles (process_owner, control_owner) that
// already have POST. Same widening applies to DELETE below.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "process_owner",
    "control_owner",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id, treatmentId } = await params;

  // Verify risk exists in org
  const [existingRisk] = await db
    .select({ id: risk.id, ownerId: risk.ownerId })
    .from(risk)
    .where(
      and(eq(risk.id, id), eq(risk.orgId, ctx.orgId), isNull(risk.deletedAt)),
    );

  if (!existingRisk) {
    return Response.json({ error: "Risk not found" }, { status: 404 });
  }

  // Fetch treatment
  const [existing] = await db
    .select()
    .from(riskTreatment)
    .where(
      and(
        eq(riskTreatment.id, treatmentId),
        eq(riskTreatment.riskId, id),
        eq(riskTreatment.orgId, ctx.orgId),
        isNull(riskTreatment.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Treatment not found" }, { status: 404 });
  }

  // [OP-513] The first line updates treatments it is responsible for or of
  // risks it owns. `isResponsible` was computed here and never used, so
  // any control or process owner could edit any treatment.
  const notOwner = requireOwnershipForFirstLine(ctx, [
    existing.responsibleId,
    existingRisk.ownerId,
  ]);
  if (notOwner) return notOwner;

  const body = updateRiskTreatmentSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Validate responsible if changed
  if (body.data.responsibleId) {
    const [respRole] = await db
      .select({ id: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, body.data.responsibleId),
          eq(userOrganizationRole.orgId, ctx.orgId),
          isNull(userOrganizationRole.deletedAt),
        ),
      );
    if (!respRole) {
      return Response.json(
        { error: "Responsible user not found in this organization" },
        { status: 422 },
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const updateValues: Record<string, unknown> = {
      updatedBy: ctx.userId,
      updatedAt: new Date(),
    };

    if (body.data.description !== undefined)
      updateValues.description = body.data.description;
    if (body.data.responsibleId !== undefined)
      updateValues.responsibleId = body.data.responsibleId;
    if (body.data.expectedRiskReduction !== undefined)
      updateValues.expectedRiskReduction =
        body.data.expectedRiskReduction?.toString();
    if (body.data.costEstimate !== undefined)
      updateValues.costEstimate = body.data.costEstimate?.toString();
    if (body.data.costAnnual !== undefined)
      updateValues.costAnnual = body.data.costAnnual?.toString() ?? null;
    if (body.data.effortHours !== undefined)
      updateValues.effortHours = body.data.effortHours?.toString() ?? null;
    if (body.data.budgetId !== undefined)
      updateValues.budgetId = body.data.budgetId;
    if (body.data.costNote !== undefined)
      updateValues.costNote = body.data.costNote;
    if (body.data.status !== undefined) updateValues.status = body.data.status;
    if (body.data.dueDate !== undefined)
      updateValues.dueDate = body.data.dueDate;

    const [row] = await tx
      .update(riskTreatment)
      .set(updateValues)
      .where(
        and(
          eq(riskTreatment.id, treatmentId),
          eq(riskTreatment.riskId, id),
          eq(riskTreatment.orgId, ctx.orgId),
          isNull(riskTreatment.deletedAt),
        ),
      )
      .returning();

    // Sync work item if description or responsible changed
    if (existing.workItemId) {
      const wiUpdate: Record<string, unknown> = {
        updatedBy: ctx.userId,
        updatedAt: new Date(),
      };
      if (body.data.description !== undefined) {
        wiUpdate.name = `Treatment: ${body.data.description.substring(0, 100)}`;
      }
      if (body.data.responsibleId !== undefined) {
        wiUpdate.responsibleId = body.data.responsibleId;
      }
      await tx
        .update(workItem)
        .set(wiUpdate)
        .where(eq(workItem.id, existing.workItemId));
    }

    return row;
  });

  if (!updated) {
    return Response.json({ error: "Treatment not found" }, { status: 404 });
  }

  return Response.json({ data: updated });
});
// DELETE /api/v1/risks/:id/treatments/:treatmentId — Soft delete
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  // #WAVE24-D1: mirrors PUT widening. Deleting a treatment is a 1st-line
  // operational action when the owner decides the treatment is obsolete.
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "process_owner",
    "control_owner",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id, treatmentId } = await params;

  // [OP-513] same ownership as PUT
  const [target] = await db
    .select({
      responsibleId: riskTreatment.responsibleId,
      riskOwnerId: risk.ownerId,
    })
    .from(riskTreatment)
    .innerJoin(risk, eq(risk.id, riskTreatment.riskId))
    .where(
      and(
        eq(riskTreatment.id, treatmentId),
        eq(riskTreatment.riskId, id),
        eq(riskTreatment.orgId, ctx.orgId),
        isNull(riskTreatment.deletedAt),
      ),
    );
  if (target) {
    const notOwner = requireOwnershipForFirstLine(ctx, [
      target.responsibleId,
      target.riskOwnerId,
    ]);
    if (notOwner) return notOwner;
  }

  const deleted = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(riskTreatment)
      .set({
        deletedAt: new Date(),
        deletedBy: ctx.userId,
        updatedBy: ctx.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(riskTreatment.id, treatmentId),
          eq(riskTreatment.riskId, id),
          eq(riskTreatment.orgId, ctx.orgId),
          isNull(riskTreatment.deletedAt),
        ),
      )
      .returning({
        id: riskTreatment.id,
        workItemId: riskTreatment.workItemId,
      });

    // Soft delete associated work item
    if (row?.workItemId) {
      await tx
        .update(workItem)
        .set({
          deletedAt: new Date(),
          deletedBy: ctx.userId,
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(workItem.id, row.workItemId));
    }

    return row;
  });

  if (!deleted) {
    return Response.json({ error: "Treatment not found" }, { status: 404 });
  }

  return Response.json({ data: { id: treatmentId, deleted: true } });
});
