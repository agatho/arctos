import { biScheduledReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { updateBiScheduledReportSchema, nextBiScheduleRun } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/bi-reports/scheduled/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const body = updateBiScheduledReportSchema.parse(await req.json());
  const result = await withAuditContext(ctx, async (tx) => {
    // [OP-357] Restart the cycle from now when the frequency changes, when a
    // paused schedule is switched back on, or when the row has no due date
    // yet (rows written before this fix). Otherwise the stored date stays,
    // so re-saving the form does not postpone the next run.
    const [current] = await tx
      .select({
        frequency: biScheduledReport.frequency,
        isActive: biScheduledReport.isActive,
        nextRunAt: biScheduledReport.nextRunAt,
      })
      .from(biScheduledReport)
      .where(
        and(
          eq(biScheduledReport.id, id),
          eq(biScheduledReport.orgId, ctx.orgId),
        ),
      );
    const frequency = body.frequency ?? current?.frequency;
    const restart =
      current !== undefined &&
      ((body.frequency !== undefined && body.frequency !== current.frequency) ||
        (body.isActive === true && !current.isActive) ||
        current.nextRunAt === null);
    const [updated] = await tx
      .update(biScheduledReport)
      .set({
        ...body,
        ...(restart && frequency
          ? { nextRunAt: nextBiScheduleRun(frequency, new Date()) }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(biScheduledReport.id, id),
          eq(biScheduledReport.orgId, ctx.orgId),
        ),
      )
      .returning();
    return updated;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: result });
});
// DELETE /api/v1/bi-reports/scheduled/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const result = await withAuditContext(ctx, async (tx) => {
    const [deleted] = await tx
      .delete(biScheduledReport)
      .where(
        and(
          eq(biScheduledReport.id, id),
          eq(biScheduledReport.orgId, ctx.orgId),
        ),
      )
      .returning();
    return deleted;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: { id: result.id, deleted: true } });
});
