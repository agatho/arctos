import { db, plugin } from "@grc/db";
import { createPluginSchema } from "@grc/shared";
import { eq, desc, sql, ilike } from "drizzle-orm";
import {
  withAuth,
  paginate,
  paginatedResponse,
  requirePlatformAdmin,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/plugins — Register a new plugin
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  // #WP3-S02-03 (Critical) — this table has NO `org_id`, no RLS and no
  // policy; a change affects ALL tenants. The previous guard
  // `withAuth("admin")` (for framework-mappings even `risk_manager`) is a
  // role granted PER ORGANISATION — any tenant admin could use it to change
  // the feature, billing and data-sovereignty configuration of all tenants.
  // Write access now requires a platform admin (table `platform_admin`,
  // migration 0411; cannot be granted through the API).
  const platformCheck = await requirePlatformAdmin(ctx);
  if (platformCheck) return platformCheck;

  const body = createPluginSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [created] = await db.insert(plugin).values(body.data).returning();

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/plugins — List available plugins
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const category = url.searchParams.get("category");
  const search = url.searchParams.get("search");
  const { page, limit, offset } = paginate(req);

  const conditions = [];
  if (category) conditions.push(eq(plugin.category, category));
  if (search) conditions.push(ilike(plugin.name, `%${search}%`));

  const whereClause =
    conditions.length > 0
      ? sql`${sql.join(conditions, sql` AND `)}`
      : undefined;

  const rows = await db
    .select()
    .from(plugin)
    .where(whereClause)
    .orderBy(desc(plugin.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(plugin)
    .where(whereClause);

  // [OP-520] paginatedResponse() already is a Response; wrapping it in
  // Response.json() serialised it to "{}" and every list came back empty.
  return paginatedResponse(rows, Number(count), page, limit);
});
