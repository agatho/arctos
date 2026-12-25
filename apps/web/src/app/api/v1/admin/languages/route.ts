// Sprint 21: Organization Language Configuration API
// GET /api/v1/admin/languages — get org language config
// PUT /api/v1/admin/languages — update org language config
// [OP-506] Both also carry the organisation's time zone (`timeZone`), in
// which server output shows timestamps.

import { db } from "@grc/db";
import {
  updateOrgLanguagesSchema,
  SUPPORTED_LANGUAGES,
  LANGUAGE_LABELS,
} from "@grc/shared";
import { sql } from "drizzle-orm";
import { resolveTimeZone } from "@grc/shared/locales";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  // Get org language config
  const result = await db.execute(sql`
    SELECT
      default_language,
      active_languages,
      time_zone
    FROM organization
    WHERE id = ${ctx.orgId}
  `);

  const rows = result as unknown as Array<{
    default_language: string;
    active_languages: string[] | string;
    time_zone: string | null;
  }>;

  if (!rows || rows.length === 0) {
    return Response.json({ error: "Organization not found" }, { status: 404 });
  }

  const orgRow = rows[0];
  let activeLanguages: string[];
  try {
    activeLanguages =
      typeof orgRow.active_languages === "string"
        ? JSON.parse(orgRow.active_languages)
        : orgRow.active_languages;
  } catch {
    activeLanguages = ["de"];
  }

  const defaultLanguage = orgRow.default_language ?? "de";

  // Build language configs with labels
  const languages = SUPPORTED_LANGUAGES.map((code) => ({
    code,
    label: LANGUAGE_LABELS[code] ?? code,
    isPrimary: code === defaultLanguage,
    isActive: activeLanguages.includes(code),
  }));

  return Response.json({
    data: {
      defaultLanguage,
      activeLanguages,
      languages,
      supportedLanguages: SUPPORTED_LANGUAGES,
      timeZone: resolveTimeZone(orgRow.time_zone),
    },
  });
});
export const PUT = withErrorHandler(async function PUT(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = updateOrgLanguagesSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  if (body.data.defaultLanguage) {
    // Default language must be in active languages
    if (
      body.data.activeLanguages &&
      !body.data.activeLanguages.includes(body.data.defaultLanguage)
    ) {
      return Response.json(
        {
          error: "Default language must be in active languages list",
          detailCode: "default_language_inactive",
        },
        { status: 422 },
      );
    }
  }

  await withAuditContext(ctx, async (tx) => {
    if (body.data.defaultLanguage) {
      await tx.execute(sql`
        UPDATE organization
        SET default_language = ${body.data.defaultLanguage},
            updated_at = now(),
            updated_by = ${ctx.userId}
        WHERE id = ${ctx.orgId}
      `);
    }

    if (body.data.timeZone) {
      await tx.execute(sql`
        UPDATE organization
        SET time_zone = ${body.data.timeZone},
            updated_at = now(),
            updated_by = ${ctx.userId}
        WHERE id = ${ctx.orgId}
      `);
    }

    if (body.data.activeLanguages) {
      const langJson = JSON.stringify(body.data.activeLanguages);
      await tx.execute(sql`
        UPDATE organization
        SET active_languages = ${langJson}::jsonb,
            updated_at = now(),
            updated_by = ${ctx.userId}
        WHERE id = ${ctx.orgId}
      `);
    }
  });

  return Response.json({
    data: {
      defaultLanguage: body.data.defaultLanguage,
      activeLanguages: body.data.activeLanguages,
      timeZone: body.data.timeZone,
    },
  });
});
