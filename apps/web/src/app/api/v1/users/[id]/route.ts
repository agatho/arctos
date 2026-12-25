import { db, user, userOrganizationRole } from "@grc/db";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/users/:id — User details (admin or self)
export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { id } = await params;
  const isSelf = id === ctx.userId;

  // Non-admins can only view themselves
  if (!isSelf) {
    // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] `ctx.session.user` is
    // open as far as the NextAuth type goes; the role list is named here
    // instead of being sidestepped via `any`.
    const sessionRoles = (
      ctx.session.user as { roles?: Array<{ orgId: string; role: string }> }
    ).roles;
    const isAdmin = (sessionRoles ?? []).some(
      (r) => r.orgId === ctx.orgId && r.role === "admin",
    );
    if (!isAdmin) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  // [ARCTOS-FULL-2026-08-31 / WP2 · S01-05] Membership check.
  //
  // The authorisation above only checks whether the CALLER is admin in
  // THEIR org — not whether the requested user belongs to that org at all.
  // An admin of tenant A therefore got, for any foreign user UUID,
  // HTTP 200 with email/name/avatarUrl/isActive/lastLoginAt (GDPR Art. 32).
  // The database did not catch this because `user` had no RLS (S01-04).
  //
  // Migration 0392 now gives `user` a policy that, from an established
  // request context, shows only members of the caller's own org and the
  // caller's own row — so the query below already returns nothing. The
  // explicit join stays nonetheless: it makes the rule visible in the code
  // and still holds if the route (not the case today) runs outside a
  // request context or under a superuser connection.
  if (!isSelf) {
    const [member] = await db
      .select({ id: userOrganizationRole.id })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, id),
          eq(userOrganizationRole.orgId, ctx.orgId),
          isNull(userOrganizationRole.deletedAt),
        ),
      )
      .limit(1);
    if (!member) return Response.json({ error: "Not found" }, { status: 404 });
  }

  const [found] = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      language: user.language,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(and(eq(user.id, id), isNull(user.deletedAt)));

  if (!found) return Response.json({ error: "Not found" }, { status: 404 });

  // Include roles in the current org
  const roles = await db
    .select({
      id: userOrganizationRole.id,
      role: userOrganizationRole.role,
      department: userOrganizationRole.department,
      lineOfDefense: userOrganizationRole.lineOfDefense,
    })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.userId, id),
        eq(userOrganizationRole.orgId, ctx.orgId),
        isNull(userOrganizationRole.deletedAt),
      ),
    );

  return Response.json({ data: { ...found, roles } });
});
