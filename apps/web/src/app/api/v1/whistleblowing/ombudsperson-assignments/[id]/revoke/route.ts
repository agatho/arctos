// [OP-399] POST /api/v1/whistleblowing/ombudsperson-assignments/[id]/revoke
// — the whistleblowing officer ends an assignment; access ends at once.

import { db, wbOmbudspersonAssignment } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuditContext, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("whistleblowing_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  if (!isUuidParam(id)) return invalidUuidParam(req, "id");

  const [existing] = await db
    .select({
      id: wbOmbudspersonAssignment.id,
      revokedAt: wbOmbudspersonAssignment.revokedAt,
    })
    .from(wbOmbudspersonAssignment)
    .where(
      and(
        eq(wbOmbudspersonAssignment.id, id),
        eq(wbOmbudspersonAssignment.orgId, ctx.orgId),
      ),
    );
  if (!existing) {
    return Response.json({ error: "Assignment not found" }, { status: 404 });
  }
  if (existing.revokedAt) {
    return Response.json(
      { error: "Assignment already revoked" },
      { status: 409 },
    );
  }

  const row = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(wbOmbudspersonAssignment)
      .set({ isActive: false, revokedAt: new Date() })
      .where(
        and(
          eq(wbOmbudspersonAssignment.id, id),
          isNull(wbOmbudspersonAssignment.revokedAt),
        ),
      )
      .returning();
    return updated;
  });
  return Response.json({ data: row });
});
