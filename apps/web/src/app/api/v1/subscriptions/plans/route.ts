import { db, subscriptionPlan } from "@grc/db";
import { createSubscriptionPlanSchema } from "@grc/shared";
import { eq } from "drizzle-orm";
import { withAuth, requirePlatformAdmin } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/subscriptions/plans — List available plans
export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const rows = await db
    .select()
    .from(subscriptionPlan)
    .where(eq(subscriptionPlan.isActive, true))
    .orderBy(subscriptionPlan.sortOrder);

  return Response.json({ data: rows });
});
// POST /api/v1/subscriptions/plans — Create plan (admin only)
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

  const body = createSubscriptionPlanSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [created] = await db
    .insert(subscriptionPlan)
    .values(body.data)
    .returning();

  return Response.json({ data: created }, { status: 201 });
});
