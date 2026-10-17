import { cookies } from "next/headers";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { SUPPORTED_LOCALES } from "@grc/shared/locales";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const LOCALE_COOKIE = "NEXT_LOCALE";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  // [OP-341] The accepted set is the platform's locale set, not a pair
  // written out here. A language the interface can be served in but this
  // route rejects would be a language nobody can keep.
  language: z.enum(SUPPORTED_LOCALES).optional(),
  avatarUrl: z.string().url().max(1000).nullable().optional(),
});

// PUT /api/v1/users/:id/profile — Edit own profile (self only)
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { id } = await params;
  if (id !== ctx.userId) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = updateProfileSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const d = body.data;
  const updated = await withAuditContext(ctx, async (tx) => {
    const rows = await tx.execute(sql`
      UPDATE "user" SET
        ${d.name ? sql`name = ${d.name},` : sql``}
        ${d.language ? sql`language = ${d.language},` : sql``}
        ${d.avatarUrl !== undefined ? sql`avatar_url = ${d.avatarUrl},` : sql``}
        updated_by = ${ctx.userId}
      WHERE id = ${id} AND deleted_at IS NULL
      RETURNING id, email, name, language, avatar_url
    `);
    return rows[0];
  });

  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });

  // When language changes, set the NEXT_LOCALE cookie so next-intl picks it up
  if (d.language) {
    const cookieStore = await cookies();
    cookieStore.set(LOCALE_COOKIE, d.language, {
      path: "/",
      maxAge: 365 * 24 * 60 * 60, // 1 year
      sameSite: "lax",
      httpOnly: false, // needs to be readable by client-side i18n
    });
  }

  return Response.json({ data: updated });
});
