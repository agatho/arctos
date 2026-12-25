import {
  db,
  assuranceScoreSnapshot,
  ASSURANCE_MODULE_KEYS,
  collectAssuranceData,
  moduleConfig,
} from "@grc/db";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { computeAssuranceScore, computeScoreTrend } from "@grc/shared";
import type { AssuranceModuleScore } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const ASSURANCE_MODULES = ASSURANCE_MODULE_KEYS;

// GET /api/v1/assurance/scores — Current scores per module
export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  // Check which modules are enabled
  const enabledModules = await db
    .select({ moduleKey: moduleConfig.moduleKey })
    .from(moduleConfig)
    .where(
      and(
        eq(moduleConfig.orgId, ctx.orgId),
        eq(moduleConfig.uiStatus, "enabled"),
      ),
    );

  const enabledSet = new Set(enabledModules.map((m) => m.moduleKey));

  const modules: AssuranceModuleScore[] = [];

  for (const mod of ASSURANCE_MODULES) {
    if (!enabledSet.has(mod)) continue;

    // [OP-367 / OP-545] Measured on the module's own controls
    // (packages/db/src/assurance-data.ts); the copy here used to invent the
    // line-of-defense split and the automation share, for all modules alike.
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

    modules.push({
      module: mod,
      score: result.score,
      factors: result.factors,
      recommendations: result.recommendations,
      trend: computeScoreTrend(result.score, prevSnapshot?.score ?? null),
    });
  }

  // Compute overall average
  const overallScore =
    modules.length > 0
      ? Math.round(
          modules.reduce((sum, m) => sum + m.score, 0) / modules.length,
        )
      : 0;

  return Response.json({
    modules,
    overallScore,
    moduleCount: modules.length,
  });
});
