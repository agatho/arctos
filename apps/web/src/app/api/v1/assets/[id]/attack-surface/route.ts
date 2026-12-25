import { asset } from "@grc/db";
import { assetAttackSurfaceSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-408] PUT /api/v1/assets/:id/attack-surface — Exposure (internet,
// partner, internal, isolated) and crown-jewel flag of an asset: the entry
// points and targets of the attack path analysis. The columns existed since
// migration 0043; nothing could set them.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "ciso", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = assetAttackSurfaceSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(asset)
      .set({ ...body.data, updatedBy: ctx.userId, updatedAt: new Date() })
      .where(
        and(
          eq(asset.id, id),
          eq(asset.orgId, ctx.orgId),
          isNull(asset.deletedAt),
        ),
      )
      .returning({
        id: asset.id,
        exposure: asset.exposure,
        isCrownJewel: asset.isCrownJewel,
      });
    return row;
  });
  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: updated });
});
