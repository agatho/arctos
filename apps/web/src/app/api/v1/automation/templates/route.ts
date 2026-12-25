import { db, automationRuleTemplate } from "@grc/db";
import { automationTemplateQuerySchema } from "@grc/shared";
import { eq, and, or, isNull, desc, sql } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/automation/templates — List predefined templates (admin only)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  // [OP-176] An invalid filter is a 422 (problem+json from withErrorHandler),
  // not a silently unfiltered list: `.parse` instead of an unchecked
  // `safeParse`.
  const query = automationTemplateQuerySchema.parse({
    category: searchParams.get("category") ?? undefined,
  });

  // Templates visible: built-in (org_id IS NULL) + org-specific
  const conditions = [
    or(
      isNull(automationRuleTemplate.orgId),
      eq(automationRuleTemplate.orgId, ctx.orgId),
    ),
  ];

  if (query.category) {
    conditions.push(eq(automationRuleTemplate.category, query.category));
  }

  const rows = await db
    .select()
    .from(automationRuleTemplate)
    .where(and(...conditions))
    .orderBy(
      desc(automationRuleTemplate.isBuiltIn),
      automationRuleTemplate.name,
    )
    .limit(limit)
    .offset(offset);

  const [{ count: total }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(automationRuleTemplate)
    .where(and(...conditions));

  return paginatedResponse(rows, total, page, limit);
});
