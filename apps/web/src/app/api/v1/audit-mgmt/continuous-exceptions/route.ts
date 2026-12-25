import { db, continuousAuditException, continuousAuditRule } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, desc, eq, inArray, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const querySchema = z.object({
  status: z
    .enum(["open", "new", "acknowledged", "escalated", "false_positive"])
    .optional(),
  ruleId: z.string().guid().optional(),
});

// GET /api/v1/audit-mgmt/continuous-exceptions?status=&ruleId=
//
// [OP-362] Exceptions flagged by the continuous-audit-runner, newest first,
// with the rule that flagged them. status=open means new or acknowledged,
// i.e. still waiting for escalation or a false-positive decision.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const query = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }
  const { page, limit, offset } = paginate(url.searchParams);

  const conditions: SQL[] = [eq(continuousAuditException.orgId, ctx.orgId)];
  if (query.data.status === "open") {
    conditions.push(
      inArray(continuousAuditException.status, ["new", "acknowledged"]),
    );
  } else if (query.data.status) {
    conditions.push(eq(continuousAuditException.status, query.data.status));
  }
  if (query.data.ruleId) {
    conditions.push(eq(continuousAuditException.ruleId, query.data.ruleId));
  }
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        exception: continuousAuditException,
        ruleName: continuousAuditRule.name,
        ruleSeverity: continuousAuditRule.severity,
      })
      .from(continuousAuditException)
      .innerJoin(
        continuousAuditRule,
        eq(continuousAuditRule.id, continuousAuditException.ruleId),
      )
      .where(where)
      .orderBy(desc(continuousAuditException.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(continuousAuditException).where(where),
  ]);

  return paginatedResponse(
    rows.map((r) => ({
      ...r.exception,
      ruleName: r.ruleName,
      ruleSeverity: r.ruleSeverity,
    })),
    total,
    page,
    limit,
  );
});
