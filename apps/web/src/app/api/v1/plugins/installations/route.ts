import { db, pluginInstallation, plugin } from "@grc/db";
import { installPluginSchema } from "@grc/shared";
import { eq, and, desc, sql } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/plugins/installations — Install a plugin
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = installPluginSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // F#9 (overnight 2026-05-18): refuse to install plugins whose
  // executionMode = 'native'. No sandbox engine is wired today; running
  // arbitrary code in-process is an RCE vector. The createPluginSchema
  // also rejects `native` at registration, but legacy rows from before
  // that change could still slip through — this is the run-time defence.
  const [target] = await db
    .select({
      id: plugin.id,
      executionMode: plugin.executionMode,
      isVerified: plugin.isVerified,
    })
    .from(plugin)
    .where(eq(plugin.id, body.data.pluginId));

  if (!target) {
    return Response.json({ error: "Plugin not found" }, { status: 404 });
  }

  if (target.executionMode === "native") {
    return Response.json(
      {
        error: "Plugin uses native execution mode and cannot be installed",
        detail:
          "ARCTOS does not currently ship a sandboxed runtime for native plugins. Only wasm or isolated plugins may be installed.",
      },
      { status: 422 },
    );
  }

  // Check if already installed
  const [existing] = await db
    .select()
    .from(pluginInstallation)
    .where(
      and(
        eq(pluginInstallation.orgId, ctx.orgId),
        eq(pluginInstallation.pluginId, body.data.pluginId),
      ),
    );

  if (existing) {
    return Response.json(
      { error: "Plugin already installed" },
      { status: 409 },
    );
  }

  const [created] = await db
    .insert(pluginInstallation)
    .values({
      orgId: ctx.orgId,
      pluginId: body.data.pluginId,
      config: body.data.config,
      hookBindings: body.data.hookBindings,
      installedBy: ctx.userId,
    })
    .returning();

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/plugins/installations — List installed plugins
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);

  const rows = await db
    .select({
      installation: pluginInstallation,
      plugin: {
        id: plugin.id,
        key: plugin.key,
        name: plugin.name,
        version: plugin.version,
        category: plugin.category,
        iconUrl: plugin.iconUrl,
      },
    })
    .from(pluginInstallation)
    .innerJoin(plugin, eq(pluginInstallation.pluginId, plugin.id))
    .where(eq(pluginInstallation.orgId, ctx.orgId))
    .orderBy(desc(pluginInstallation.installedAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(pluginInstallation)
    .where(eq(pluginInstallation.orgId, ctx.orgId));

  // [OP-520] paginatedResponse() already is a Response; wrapping it in
  // Response.json() serialised it to "{}" and every list came back empty.
  return paginatedResponse(rows, Number(count), page, limit);
});
