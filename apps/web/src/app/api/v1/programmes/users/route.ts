// GET /api/v1/programmes/users
//
// Returns a slim list of the members of the current org (id, name,
// email) — used by the Programme Cockpit for owner and subtask assignments.
// Deliberately without an admin requirement, since every role must be able
// to assign tasks; sensitive fields are not returned.

import { db, user, userOrganizationRole } from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { and, eq, isNull, asc } from "drizzle-orm";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .selectDistinct({
      id: user.id,
      name: user.name,
      email: user.email,
    })
    .from(user)
    .innerJoin(userOrganizationRole, eq(userOrganizationRole.userId, user.id))
    .where(
      and(
        eq(userOrganizationRole.orgId, ctx.orgId),
        isNull(userOrganizationRole.deletedAt),
        isNull(user.deletedAt),
        eq(user.isActive, true),
      ),
    )
    .orderBy(asc(user.name));

  return Response.json({ data: rows });
});
