import { db, automationRule } from "@grc/db";
import {
  createAutomationRuleSchema,
  automationRuleQuerySchema,
} from "@grc/shared";
import { eq, and, desc, sql, ilike } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/automation/rules — Create a new automation rule (admin only)
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createAutomationRuleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [created] = await db
    .insert(automationRule)
    .values({
      orgId: ctx.orgId,
      name: body.data.name,
      description: body.data.description,
      triggerType: body.data.triggerType,
      triggerConfig: body.data.triggerConfig,
      conditions: body.data.conditions,
      actions: body.data.actions,
      cooldownMinutes: body.data.cooldownMinutes,
      maxExecutionsPerHour: body.data.maxExecutionsPerHour,
      createdBy: ctx.userId,
    })
    .returning();

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/automation/rules — List automation rules (admin only)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  // [OP-176] An invalid filter is a 422 (problem+json from withErrorHandler),
  // not a silently unfiltered list: `.parse` instead of an unchecked
  // `safeParse`.
  const query = automationRuleQuerySchema.parse({
    isActive: searchParams.get("isActive") ?? undefined,
    triggerType: searchParams.get("triggerType") ?? undefined,
    search: searchParams.get("search") ?? undefined,
  });

  // Build where conditions
  const conditions = [eq(automationRule.orgId, ctx.orgId)];

  if (query.isActive !== undefined) {
    conditions.push(eq(automationRule.isActive, query.isActive));
  }
  if (query.triggerType) {
    conditions.push(eq(automationRule.triggerType, query.triggerType));
  }
  if (query.search) {
    conditions.push(ilike(automationRule.name, `%${query.search}%`));
  }

  const rows = await db
    .select()
    .from(automationRule)
    .where(and(...conditions))
    .orderBy(desc(automationRule.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count: total }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(automationRule)
    .where(and(...conditions));

  return paginatedResponse(rows, total, page, limit);
});
