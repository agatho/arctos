import { db, automationRuleExecution, automationRule } from "@grc/db";
import { automationExecutionQuerySchema } from "@grc/shared";
import { eq, and, desc, sql, gte, lte } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/automation/executions — Execution log (admin only, paginated)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  // [OP-176] An invalid filter is a 422 (problem+json from withErrorHandler),
  // not a silently unfiltered list: `.parse` instead of an unchecked
  // `safeParse`.
  const query = automationExecutionQuerySchema.parse({
    ruleId: searchParams.get("ruleId") ?? undefined,
    status: searchParams.get("status") ?? undefined,
    entityType: searchParams.get("entityType") ?? undefined,
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
  });

  // Build where conditions
  const conditions: ReturnType<typeof eq>[] = [
    eq(automationRuleExecution.orgId, ctx.orgId),
  ];

  if (query.ruleId) {
    conditions.push(eq(automationRuleExecution.ruleId, query.ruleId));
  }
  if (query.status) {
    conditions.push(eq(automationRuleExecution.status, query.status));
  }
  if (query.entityType) {
    conditions.push(eq(automationRuleExecution.entityType, query.entityType));
  }
  if (query.from) {
    conditions.push(
      gte(automationRuleExecution.executedAt, new Date(query.from)),
    );
  }
  if (query.to) {
    conditions.push(
      lte(automationRuleExecution.executedAt, new Date(query.to)),
    );
  }

  const rows = await db
    .select({
      id: automationRuleExecution.id,
      ruleId: automationRuleExecution.ruleId,
      ruleName: automationRule.name,
      orgId: automationRuleExecution.orgId,
      triggeredByEventId: automationRuleExecution.triggeredByEventId,
      entityType: automationRuleExecution.entityType,
      entityId: automationRuleExecution.entityId,
      conditionsMatched: automationRuleExecution.conditionsMatched,
      actionsExecuted: automationRuleExecution.actionsExecuted,
      status: automationRuleExecution.status,
      durationMs: automationRuleExecution.durationMs,
      errorMessage: automationRuleExecution.errorMessage,
      executedAt: automationRuleExecution.executedAt,
    })
    .from(automationRuleExecution)
    .leftJoin(
      automationRule,
      eq(automationRuleExecution.ruleId, automationRule.id),
    )
    .where(and(...conditions))
    .orderBy(desc(automationRuleExecution.executedAt))
    .limit(limit)
    .offset(offset);

  const [{ count: total }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(automationRuleExecution)
    .where(and(...conditions));

  return paginatedResponse(rows, total, page, limit);
});
