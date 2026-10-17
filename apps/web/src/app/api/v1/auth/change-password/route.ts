import { z } from "zod";
import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { hashPassword, setPassword, verifyPassword } from "@grc/auth";
import { validatePassword } from "@grc/shared";
import { auth } from "@/auth";
import { withErrorHandler } from "@/lib/api-wrapper";

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(400),
  newPassword: z.string().min(1).max(400),
});

// Session-bound. Reachable while `must_change_password` is set (the edge gate
// exempts it) and covered by LIMITS.AUTH through the /api/v1/auth/ prefix.
export const POST = withErrorHandler(async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = bodySchema.parse(await req.json());

  if (body.newPassword === body.currentPassword) {
    return Response.json(
      { error: "Password rejected", reason: "unchanged" },
      { status: 422 },
    );
  }

  const check = validatePassword(body.newPassword, {
    email: session.user.email,
  });
  if (!check.ok) {
    return Response.json(
      { error: "Password rejected", reason: check.reason },
      { status: 422 },
    );
  }

  // `user` is FORCE RLS and this request has no app.current_user_id, so a
  // plain select would silently return nothing; the SECURITY DEFINER lookup
  // is the door the table has.
  const rows = (await db.execute(sql`
    SELECT u.id, u.password_hash
      FROM auth_lookup_user_by_email(${session.user.email.toLowerCase()}) u
  `)) as unknown as { id: string; password_hash: string | null }[];
  const row = rows[0];
  const current = row && row.id === session.user.id ? row.password_hash : null;

  // One answer for "wrong password", "no password set" (SSO-only) and "row
  // not found", so the endpoint reveals nothing about the account.
  if (!current || !(await verifyPassword(body.currentPassword, current))) {
    return Response.json(
      { error: "The current password is not correct" },
      { status: 403 },
    );
  }

  await setPassword(session.user.id, await hashPassword(body.newPassword));

  // auth_set_password bumps sessions_valid_from, which invalidates this
  // caller's own JWT as well. Exempting the current session was considered
  // and rejected: the function would then sometimes invalidate everything
  // and sometimes not, decided by its caller, and a conditional security
  // property is worse than one extra login.
  return Response.json({ data: { reauthenticate: true } }, { status: 200 });
});
