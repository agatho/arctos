// [OP-401] GET /api/v1/external-audit/auditors — the external auditors of
// the organisation, to share records with. Admin, internal audit, compliance.

import { db, user, userOrganizationRole } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({ userId: user.id, name: user.name, email: user.email })
    .from(userOrganizationRole)
    .innerJoin(user, eq(user.id, userOrganizationRole.userId))
    .where(
      and(
        eq(userOrganizationRole.orgId, ctx.orgId),
        eq(userOrganizationRole.role, "external_auditor"),
        isNull(userOrganizationRole.deletedAt),
      ),
    )
    .orderBy(asc(user.name));
  return Response.json({ data: rows });
});
