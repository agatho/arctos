import { db, auditRiskPrediction } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, desc, eq, gte } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/erm/predictions — All predictions ranked by escalation probability
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const minProbability = searchParams.get("minProbability");

  // [OP-369] minProbability was applied to the fetched page in memory:
  // pages came back short and the total counted the unfiltered rows. It is
  // part of the query now, and the total is counted with the same filter.
  const min = minProbability === null ? null : Number(minProbability);
  if (min !== null && !Number.isFinite(min)) {
    return Response.json(
      { error: "minProbability must be a number" },
      { status: 422 },
    );
  }
  const where =
    min === null
      ? eq(auditRiskPrediction.orgId, ctx.orgId)
      : and(
          eq(auditRiskPrediction.orgId, ctx.orgId),
          gte(auditRiskPrediction.escalationProbability, String(min)),
        );

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(auditRiskPrediction)
      .where(where)
      .orderBy(desc(auditRiskPrediction.escalationProbability))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(auditRiskPrediction).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});
