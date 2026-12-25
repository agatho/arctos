import {
  db,
  isKriTrendModel,
  riskPredictionModel,
  trainKriTrendModel,
} from "@grc/db";
import { eq, and } from "drizzle-orm";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/predictive-risk/models/:id/train — Train model
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("erm", ctx.orgId, req.method);
  if (m) return m;

  const { id } = await params;

  const [model] = await db
    .select()
    .from(riskPredictionModel)
    .where(
      and(
        eq(riskPredictionModel.id, id),
        eq(riskPredictionModel.orgId, ctx.orgId),
      ),
    );

  if (!model)
    return Response.json({ error: "Model not found" }, { status: 404 });

  // [OP-409] This set the status to "training" and answered "Training
  // queued"; nothing ever picked such a model up, so it stayed "training"
  // for good. Training runs here now, for the one algorithm that exists;
  // a model left in "training" by that path can be trained again.
  if (!isKriTrendModel(model)) {
    return Response.json(
      {
        error:
          "Training is implemented for algorithm linear_trend on target kri_value only",
      },
      { status: 422 },
    );
  }
  const trained = await trainKriTrendModel(
    db,
    ctx.orgId,
    model.trainingConfig as { windowDays?: number; minSamples?: number } | null,
  );
  if (!trained.enough) {
    return Response.json(
      {
        error: `Not enough KRI history: ${trained.samples} usable measurements, ${trained.metrics.minSamples} required (at least 4 per KRI within ${trained.metrics.windowDays} days)`,
        details: trained.metrics,
      },
      { status: 422 },
    );
  }

  const now = new Date();
  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(riskPredictionModel)
      .set({
        status: "active",
        modelState: trained.state,
        trainingMetrics: trained.metrics,
        trainingSamples: trained.samples,
        accuracy: trained.accuracy === null ? null : String(trained.accuracy),
        lastTrainedAt: now,
        trainedAt: now,
        version: `linear_trend-${now.toISOString().slice(0, 10)}`,
        updatedAt: now,
      })
      .where(eq(riskPredictionModel.id, id))
      .returning();
    return updated;
  });

  return Response.json({ data: result });
});
