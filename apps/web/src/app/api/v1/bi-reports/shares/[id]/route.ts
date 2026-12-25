import { biSharedDashboard, toTimestampInput } from "@grc/db";
import { requireModule, hashPassword } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { updateBiShareSchema } from "@grc/shared";
import { publicBiShare } from "@/lib/bi-share";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/bi-reports/shares/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const { password, ...body } = updateBiShareSchema.parse(await req.json());
  // [OP-357] A new password is stored as its bcrypt hash; null removes the
  // password; absent leaves it as it is.
  const passwordHash =
    password === undefined
      ? undefined
      : password === null
        ? null
        : await hashPassword(password);
  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(biSharedDashboard)
      .set({
        ...body,
        passwordHash,
        expiresAt: toTimestampInput(body.expiresAt),
      })
      .where(
        and(
          eq(biSharedDashboard.id, id),
          eq(biSharedDashboard.orgId, ctx.orgId),
        ),
      )
      .returning();
    return updated;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: publicBiShare(result) });
});
// DELETE /api/v1/bi-reports/shares/:id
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
      .delete(biSharedDashboard)
      .where(
        and(
          eq(biSharedDashboard.id, id),
          eq(biSharedDashboard.orgId, ctx.orgId),
        ),
      )
      .returning();
    return deleted;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: { id: result.id, deleted: true } });
});
