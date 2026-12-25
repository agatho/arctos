import { db, dataRegion } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withAuth, withAuditContext, requirePlatformAdmin } from "@/lib/api";
import {
  createDataRegionSchema,
  listDataRegionsQuerySchema,
} from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/data-sovereignty/regions
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const query = listDataRegionsQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const conditions = [];
  if (query.status) conditions.push(eq(dataRegion.status, query.status));

  const offset = (query.page - 1) * query.limit;
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(dataRegion)
      .where(whereClause)
      .orderBy(dataRegion.name)
      .limit(query.limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(dataRegion)
      .where(whereClause),
  ]);

  return Response.json({
    data: rows,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});
// POST /api/v1/data-sovereignty/regions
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
  const body = createDataRegionSchema.parse(await req.json());

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx.insert(dataRegion).values(body).returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
