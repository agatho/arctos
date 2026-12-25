import { db, frameworkMappingRule } from "@grc/db";
import { createMappingRuleSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, count, desc } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
  requirePlatformAdmin,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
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
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const body = createMappingRuleSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(frameworkMappingRule)
      .values({
        orgId: ctx.orgId,
        ...body.data,
        confidence: body.data.confidence
          ? String(body.data.confidence)
          : undefined,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { page, limit, offset } = paginate(req);
  const where = eq(frameworkMappingRule.orgId, ctx.orgId);
  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(frameworkMappingRule)
      .where(where)
      .orderBy(desc(frameworkMappingRule.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(frameworkMappingRule).where(where),
  ]);
  return paginatedResponse(items, total, page, limit);
});
