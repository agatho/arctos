// [OP-399] GET /api/v1/whistleblowing/handlers — the whistleblowing
// officers and ombudspersons of the organisation with the number of open
// cases assigned to each, for routing a case. Officer only.

import { db, user, userOrganizationRole } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { WB_HANDLER_ROLES } from "@/lib/whistleblowing-access";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("whistleblowing_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({
      userId: user.id,
      name: user.name,
      role: userOrganizationRole.role,
      openCases: sql<number>`(
        SELECT count(*)::int FROM wb_case c
         WHERE c.org_id = ${ctx.orgId} AND c.assigned_to = ${user.id}
           AND c.status NOT IN ('resolved', 'closed')
      )`,
    })
    .from(userOrganizationRole)
    .innerJoin(user, eq(user.id, userOrganizationRole.userId))
    .where(
      and(
        eq(userOrganizationRole.orgId, ctx.orgId),
        inArray(userOrganizationRole.role, [...WB_HANDLER_ROLES]),
        isNull(userOrganizationRole.deletedAt),
      ),
    )
    .orderBy(asc(user.name));
  return Response.json({ data: rows });
});
