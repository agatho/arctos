import { db, continuousAuditRule, continuousAuditResult } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, desc, eq } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/audit-mgmt/continuous-rules/:id/results
//
// [OP-362] The runs of one rule, newest first. continuous_audit_result is
// written only by the continuous-audit-runner and is never changed.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [rule] = await db
    .select({ id: continuousAuditRule.id })
    .from(continuousAuditRule)
    .where(
      and(
        eq(continuousAuditRule.id, id),
        eq(continuousAuditRule.orgId, ctx.orgId),
      ),
    );
  if (!rule) {
    return Response.json({ error: "Rule not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const { page, limit, offset } = paginate(url.searchParams);
  const where = and(
    eq(continuousAuditResult.ruleId, id),
    eq(continuousAuditResult.orgId, ctx.orgId),
  );

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(continuousAuditResult)
      .where(where)
      .orderBy(desc(continuousAuditResult.executedAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(continuousAuditResult).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});
