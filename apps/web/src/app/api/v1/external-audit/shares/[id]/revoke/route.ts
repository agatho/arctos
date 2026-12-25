// [OP-401] POST /api/v1/external-audit/shares/[id]/revoke — ends a share;
// the external auditor loses access at once.

import { db, externalAuditorShare } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  if (!isUuidParam(id)) return invalidUuidParam(req, "id");

  const [existing] = await db
    .select({
      id: externalAuditorShare.id,
      revokedAt: externalAuditorShare.revokedAt,
    })
    .from(externalAuditorShare)
    .where(
      and(
        eq(externalAuditorShare.id, id),
        eq(externalAuditorShare.orgId, ctx.orgId),
      ),
    );
  if (!existing) {
    return Response.json({ error: "Share not found" }, { status: 404 });
  }
  if (existing.revokedAt) {
    return Response.json({ error: "Share already revoked" }, { status: 409 });
  }
  const row = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(externalAuditorShare)
      .set({ isActive: false, revokedAt: new Date() })
      .where(
        and(
          eq(externalAuditorShare.id, id),
          isNull(externalAuditorShare.revokedAt),
        ),
      )
      .returning();
    return updated;
  });
  return Response.json({ data: row });
});
