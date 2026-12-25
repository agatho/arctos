import { db, continuousAuditRule } from "@grc/db";
import {
  createContinuousAuditRuleSchema,
  isReadOnlySql,
  validateApiCheckRule,
  validateBuiltinAuditRule,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, desc, count, sql } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/audit-mgmt/continuous-rules
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const { page, limit, offset } = paginate(url.searchParams);

  // [OP-362] Each rule carries the status of its latest run and the number
  // of exceptions still waiting for a decision (new or acknowledged), so the
  // continuous-audit page can show them without one request per rule. The
  // total was the page length; it is now the real count.
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        rule: continuousAuditRule,
        lastResultStatus: sql<string | null>`(
          SELECT r.result_status FROM continuous_audit_result r
           WHERE r.rule_id = "continuous_audit_rule"."id"
           ORDER BY r.executed_at DESC LIMIT 1)`,
        openExceptions: sql<number>`(
          SELECT count(*)::int FROM continuous_audit_exception e
           WHERE e.rule_id = "continuous_audit_rule"."id"
             AND e.status IN ('new', 'acknowledged'))`,
      })
      .from(continuousAuditRule)
      .where(eq(continuousAuditRule.orgId, ctx.orgId))
      .orderBy(desc(continuousAuditRule.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(continuousAuditRule)
      .where(eq(continuousAuditRule.orgId, ctx.orgId)),
  ]);

  return paginatedResponse(
    rows.map((r) => ({
      ...r.rule,
      lastResultStatus: r.lastResultStatus,
      openExceptions: Number(r.openExceptions),
    })),
    total,
    page,
    limit,
  );
});
// POST /api/v1/audit-mgmt/continuous-rules
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createContinuousAuditRuleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-403] A built-in rule must name a check the runner executes, with a
  // valid condition. [OP-426] An API check needs a public https URL and a
  // valid condition; the worker executes it.
  if (body.data.ruleType === "api_check") {
    const reason = validateApiCheckRule(
      body.data.dataSource,
      body.data.condition,
    );
    if (reason) return Response.json({ error: reason }, { status: 422 });
  }
  if (body.data.ruleType === "builtin") {
    const reason = validateBuiltinAuditRule(
      body.data.dataSource,
      body.data.condition,
    );
    if (reason) return Response.json({ error: reason }, { status: 422 });
  }

  // Validate custom SQL is read-only
  if (body.data.ruleType === "custom_sql") {
    const query = (body.data.dataSource as Record<string, unknown>)?.query;
    if (typeof query === "string" && !isReadOnlySql(query)) {
      return Response.json(
        {
          error:
            "Custom SQL must be read-only. INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE are not allowed.",
        },
        { status: 400 },
      );
    }
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(continuousAuditRule)
      .values({
        orgId: ctx.orgId,
        name: body.data.name,
        description: body.data.description,
        ruleType: body.data.ruleType,
        dataSource: body.data.dataSource,
        condition: body.data.condition,
        schedule: body.data.schedule,
        severity: body.data.severity,
        riskArea: body.data.riskArea,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
