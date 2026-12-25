// GET/PUT /api/v1/plugins/log-retention
//
// [OP-522] How long this organisation keeps its plugin execution log. The
// value lives in `organization.settings` (PLUGIN_LOG_RETENTION_SETTING_KEY)
// and is read by the nightly cron `plugin-execution-log-retention`; unset
// means PLUGIN_LOG_RETENTION_DEFAULT_DAYS. Both directions are admin-only,
// like every installation route. The path sits below the platform-scoped
// `/plugins` prefix but is tenant-scoped (TENANT_SCOPED_WRITE_EXCEPTIONS in
// module-guard.ts): it changes this organisation only.

import { db, organization } from "@grc/db";
import {
  PLUGIN_LOG_RETENTION_DEFAULT_DAYS,
  PLUGIN_LOG_RETENTION_SETTING_KEY,
  pluginLogRetentionDays,
  updatePluginLogRetentionSchema,
} from "@grc/shared";
import { eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { readJsonBody, validationFailed } from "@/lib/route-responses";

function body(settings: unknown) {
  const configured =
    settings !== null &&
    typeof settings === "object" &&
    PLUGIN_LOG_RETENTION_SETTING_KEY in settings;
  return {
    data: {
      retentionDays: pluginLogRetentionDays(settings),
      defaultDays: PLUGIN_LOG_RETENTION_DEFAULT_DAYS,
      isDefault: !configured,
    },
  };
}

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const [row] = await db
    .select({ settings: organization.settings })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  if (!row) {
    return Response.json({ error: "Organization not found" }, { status: 404 });
  }
  return Response.json(body(row.settings));
});

export const PUT = withErrorHandler(async function PUT(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const parsed = updatePluginLogRetentionSchema.safeParse(
    await readJsonBody(req),
  );
  if (!parsed.success) return validationFailed(parsed.error);

  const row = await withAuditContext(ctx, async (tx) => {
    const patch = JSON.stringify({
      [PLUGIN_LOG_RETENTION_SETTING_KEY]: parsed.data.retentionDays,
    });
    const [updated] = await tx
      .update(organization)
      .set({
        settings: sql`COALESCE(${organization.settings}, '{}')::jsonb || ${patch}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(organization.id, ctx.orgId))
      .returning({ settings: organization.settings });
    return updated;
  });
  if (!row) {
    return Response.json({ error: "Organization not found" }, { status: 404 });
  }
  return Response.json(body(row.settings));
});
