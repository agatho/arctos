import { emissionActivityData } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// DELETE /api/v1/esg/emissions/[id] — [OP-473] remove one activity-data row
// recorded in error. The audit trigger keeps the removed values.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "esg_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id, "id");

  const deleted = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .delete(emissionActivityData)
      .where(
        and(
          eq(emissionActivityData.id, id),
          eq(emissionActivityData.orgId, ctx.orgId),
        ),
      )
      .returning({ id: emissionActivityData.id });
    return row;
  });

  if (!deleted) {
    return Response.json({ error: "Activity data not found" }, { status: 404 });
  }
  return Response.json({ data: { id: deleted.id, deleted: true } });
});
