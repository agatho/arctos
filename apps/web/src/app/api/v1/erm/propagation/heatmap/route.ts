import { db, riskPropagationResult, risk } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, desc, and, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/erm/propagation/heatmap — Aggregated risk per org-entity
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Fetch the latest propagation results
  const results = await db
    .select()
    .from(riskPropagationResult)
    .where(eq(riskPropagationResult.orgId, ctx.orgId))
    .orderBy(desc(riskPropagationResult.computedAt))
    .limit(50);

  // Aggregate by target org
  const heatmap = new Map<
    string,
    {
      orgId: string;
      totalPropagatedScore: number;
      riskCount: number;
      riskIds: Set<string>;
    }
  >();

  for (const result of results) {
    const entries = (result.resultsJson ?? []) as Array<{
      orgId: string;
      propagatedScore: number;
    }>;

    for (const entry of entries) {
      const existing = heatmap.get(entry.orgId);
      if (existing) {
        existing.totalPropagatedScore += entry.propagatedScore;
        existing.riskCount++;
        existing.riskIds.add(result.sourceRiskId);
      } else {
        heatmap.set(entry.orgId, {
          orgId: entry.orgId,
          totalPropagatedScore: entry.propagatedScore,
          riskCount: 1,
          riskIds: new Set([result.sourceRiskId]),
        });
      }
    }
  }

  // [OP-520] Name the source risks of each cell so the heatmap page can link
  // to them. Only risks of the caller's organisation are resolved.
  const allRiskIds = [...new Set(results.map((r) => r.sourceRiskId))];
  const riskRows =
    allRiskIds.length > 0
      ? await db
          .select({ id: risk.id, title: risk.title })
          .from(risk)
          .where(and(eq(risk.orgId, ctx.orgId), inArray(risk.id, allRiskIds)))
      : [];
  const riskTitles = new Map(riskRows.map((r) => [r.id, r.title]));

  const data = Array.from(heatmap.values())
    .map(({ riskIds, ...rest }) => ({
      ...rest,
      risks: [...riskIds]
        .filter((id) => riskTitles.has(id))
        .map((id) => ({ id, title: riskTitles.get(id) ?? "" })),
    }))
    .sort((a, b) => b.totalPropagatedScore - a.totalPropagatedScore);

  return Response.json({ data });
});
