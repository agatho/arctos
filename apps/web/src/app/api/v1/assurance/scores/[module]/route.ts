import {
  db,
  assuranceScoreSnapshot,
  collectAssuranceData,
  isAssuranceModuleKey,
  moduleConfig,
} from "@grc/db";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { computeAssuranceScore, computeScoreTrend } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/assurance/scores/:module — Detail + factors + recommendations
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ module: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { module: mod } = await params;

  if (!isAssuranceModuleKey(mod)) {
    return Response.json({ error: "Invalid module" }, { status: 400 });
  }

  // Check module is enabled
  const [moduleEnabled] = await db
    .select({ moduleKey: moduleConfig.moduleKey })
    .from(moduleConfig)
    .where(
      and(
        eq(moduleConfig.orgId, ctx.orgId),
        eq(moduleConfig.moduleKey, mod),
        eq(moduleConfig.uiStatus, "enabled"),
      ),
    )
    .limit(1);

  if (!moduleEnabled) {
    return Response.json({ error: "Module not enabled" }, { status: 404 });
  }

  // [OP-367 / OP-545] Measured on the module's own controls
  // (packages/db/src/assurance-data.ts).
  const data = await collectAssuranceData(db, ctx.orgId, mod);
  const result = computeAssuranceScore(mod, data);

  // Get previous snapshot for trend
  const [prevSnapshot] = await db
    .select({ score: assuranceScoreSnapshot.score })
    .from(assuranceScoreSnapshot)
    .where(
      and(
        eq(assuranceScoreSnapshot.orgId, ctx.orgId),
        eq(assuranceScoreSnapshot.module, mod),
      ),
    )
    .orderBy(desc(assuranceScoreSnapshot.snapshotDate))
    .limit(1);

  return Response.json({
    module: mod,
    score: result.score,
    factors: result.factors,
    recommendations: result.recommendations,
    trend: computeScoreTrend(result.score, prevSnapshot?.score ?? null),
  });
});
