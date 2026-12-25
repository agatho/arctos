import {
  db,
  pluginExecutionLog,
  pluginInstallation,
  pluginSetting,
} from "@grc/db";
import {
  canTransitionPluginInstallation,
  updatePluginInstallationSchema,
} from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { apiError, invalidTransition } from "@/lib/route-responses";

// GET /api/v1/plugins/installations/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const [row] = await db
    .select()
    .from(pluginInstallation)
    .where(
      and(
        eq(pluginInstallation.id, id),
        eq(pluginInstallation.orgId, ctx.orgId),
      ),
    );

  if (!row) {
    return Response.json({ error: "Installation not found" }, { status: 404 });
  }

  return Response.json({ data: row });
});
// PATCH /api/v1/plugins/installations/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const body = updatePluginInstallationSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({ status: pluginInstallation.status })
    .from(pluginInstallation)
    .where(
      and(
        eq(pluginInstallation.id, id),
        eq(pluginInstallation.orgId, ctx.orgId),
      ),
    );
  if (!existing) {
    return Response.json({ error: "Installation not found" }, { status: 404 });
  }

  // [OP-522] Activating and deactivating. The same status again changes
  // nothing; any other change must be an allowed transition.
  const { status, ...rest } = body.data;
  const statusChange = status !== undefined && status !== existing.status;
  if (
    statusChange &&
    !canTransitionPluginInstallation(existing.status, status)
  ) {
    return invalidTransition(existing.status, status);
  }

  const now = new Date();
  const [updated] = await db
    .update(pluginInstallation)
    .set({
      ...rest,
      ...(statusChange
        ? status === "disabled"
          ? { status, disabledAt: now, disabledBy: ctx.userId }
          : { status, disabledAt: null, disabledBy: null }
        : {}),
      updatedAt: now,
    })
    .where(
      and(
        eq(pluginInstallation.id, id),
        eq(pluginInstallation.orgId, ctx.orgId),
        // [OP-522] A concurrent change (the health check, a second admin)
        // must not be overwritten by a transition checked against the old
        // status.
        eq(pluginInstallation.status, existing.status),
      ),
    )
    .returning();

  if (!updated) {
    return apiError(
      409,
      "concurrent_change",
      "The installation was changed concurrently",
    );
  }

  return Response.json({ data: updated });
});
// DELETE /api/v1/plugins/installations/:id — Uninstall
//
// [OP-522] Uninstalling deletes the installation and its settings
// (plugin_setting, explicitly and by ON DELETE CASCADE). The execution log
// is an audit trail and stays: its installation_id becomes NULL (ON DELETE
// SET NULL, 0528) and each row keeps plugin_id and org_id, so it remains
// attributable until the retention cron removes it after the organisation's
// retention period. Before 0528 the foreign key had no ON DELETE and the
// uninstall failed as soon as a log row existed.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const deleted = await withAuditContext(ctx, async (tx) => {
    const [installation] = await tx
      .select({ pluginId: pluginInstallation.pluginId })
      .from(pluginInstallation)
      .where(
        and(
          eq(pluginInstallation.id, id),
          eq(pluginInstallation.orgId, ctx.orgId),
        ),
      );
    if (!installation) return null;

    // Log rows written without plugin_id get it now, while the
    // installation still names the plugin.
    await tx
      .update(pluginExecutionLog)
      .set({ pluginId: installation.pluginId })
      .where(
        and(
          eq(pluginExecutionLog.installationId, id),
          eq(pluginExecutionLog.orgId, ctx.orgId),
          isNull(pluginExecutionLog.pluginId),
        ),
      );
    await tx
      .delete(pluginSetting)
      .where(
        and(
          eq(pluginSetting.installationId, id),
          eq(pluginSetting.orgId, ctx.orgId),
        ),
      );
    const [row] = await tx
      .delete(pluginInstallation)
      .where(
        and(
          eq(pluginInstallation.id, id),
          eq(pluginInstallation.orgId, ctx.orgId),
        ),
      )
      .returning({ id: pluginInstallation.id });
    return row ?? null;
  });

  if (!deleted) {
    return Response.json({ error: "Installation not found" }, { status: 404 });
  }

  return Response.json({ data: { id } });
});
