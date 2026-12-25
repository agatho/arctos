import { db, auditRiskPredictionModel } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/erm/predictions/model-info — Model version, accuracy, features
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const [model] = await db
    .select()
    .from(auditRiskPredictionModel)
    .where(
      and(
        eq(auditRiskPredictionModel.orgId, ctx.orgId),
        // [OP-409] Rows the former train route wrote: fixed weights and
        // invented metrics with "sampleSize: 0". They describe no training.
        sql`coalesce((${auditRiskPredictionModel.trainingMetrics} ->> 'sampleSize')::int, 0) > 0`,
      ),
    )
    .orderBy(desc(auditRiskPredictionModel.trainedAt))
    .limit(1);

  if (!model) {
    // [OP-409] Was a made-up "v1.0-default" model with fixed feature weights.
    return Response.json({
      data: null,
      message: "No risk escalation model has been trained.",
    });
  }

  return Response.json({ data: model });
});
