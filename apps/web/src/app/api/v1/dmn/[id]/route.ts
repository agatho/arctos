import { db, dmnDecision, process as processTable, processStep } from "@grc/db";
import { updateDmnDecisionSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { apiError } from "@/lib/route-responses";

// [OP-522] Deleted decisions (deleted_at, 0528) do not exist for any route.
const live = (id: string, orgId: string) =>
  and(
    eq(dmnDecision.id, id),
    eq(dmnDecision.orgId, orgId),
    isNull(dmnDecision.deletedAt),
  );

// GET /api/v1/dmn/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner", "viewer");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [decision] = await db
    .select()
    .from(dmnDecision)
    .where(live(id, ctx.orgId));

  if (!decision) {
    return Response.json({ error: "DMN decision not found" }, { status: 404 });
  }

  return Response.json({ data: decision });
});
// PUT /api/v1/dmn/:id
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = updateDmnDecisionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(dmnDecision)
      .where(live(id, ctx.orgId));

    if (!existing) return null;

    // On XML update, increment version
    const newVersion =
      body.data.dmnXml && body.data.dmnXml !== existing.dmnXml
        ? existing.version + 1
        : existing.version;

    const [updated] = await tx
      .update(dmnDecision)
      .set({ ...body.data, version: newVersion, updatedAt: new Date() })
      .where(live(id, ctx.orgId))
      .returning();
    return updated;
  });

  if (!result) {
    return Response.json({ error: "DMN decision not found" }, { status: 404 });
  }

  return Response.json({ data: result });
});
// DELETE /api/v1/dmn/:id
//
// [OP-522] Soft delete with the roles of PUT. A decision that a live process
// step uses (`linked_process_step_id` on a step whose process exists) is not
// deleted: the process model would point at a decision that no longer
// exists. The caller unlinks it first or retires it as "deprecated".
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const outcome = await withAuditContext(ctx, async (tx) => {
    const [existing] = await tx
      .select({ linkedProcessStepId: dmnDecision.linkedProcessStepId })
      .from(dmnDecision)
      .where(live(id, ctx.orgId));
    if (!existing) return { kind: "missing" as const };

    if (existing.linkedProcessStepId) {
      const [step] = await tx
        .select({
          id: processStep.id,
          processId: processStep.processId,
          stepName: processStep.name,
          processName: processTable.name,
        })
        .from(processStep)
        .innerJoin(processTable, eq(processTable.id, processStep.processId))
        .where(
          and(
            eq(processStep.id, existing.linkedProcessStepId),
            eq(processStep.orgId, ctx.orgId),
            isNull(processStep.deletedAt),
            isNull(processTable.deletedAt),
          ),
        );
      if (step) return { kind: "linked" as const, step };
    }

    await tx
      .update(dmnDecision)
      .set({ deletedAt: new Date(), deletedBy: ctx.userId })
      .where(live(id, ctx.orgId));
    return { kind: "deleted" as const };
  });

  if (outcome.kind === "missing") {
    return Response.json({ error: "DMN decision not found" }, { status: 404 });
  }
  if (outcome.kind === "linked") {
    return apiError(
      409,
      "dmn_decision_in_use",
      "The decision is linked to a process step and cannot be deleted",
      {
        params: {
          process: outcome.step.processName,
          step: outcome.step.stepName ?? "",
        },
        extra: {
          processId: outcome.step.processId,
          processStepId: outcome.step.id,
        },
      },
    );
  }
  return Response.json({ data: { id, deleted: true } });
});
