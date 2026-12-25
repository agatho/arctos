import {
  db,
  isKriTrendModel,
  predictKriTrend,
  riskPredictionModel,
} from "@grc/db";
import { generatePredictionsSchema } from "@grc/shared";
import { eq, and } from "drizzle-orm";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/predictive-risk/models/:id/predict — Generate predictions
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("erm", ctx.orgId, req.method);
  if (m) return m;

  const { id } = await params;
  // [OP-409] The model is in the path; the body only sets the horizon.
  const body = generatePredictionsSchema
    .pick({ horizonDays: true })
    .safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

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
  if (model.status !== "active") {
    return Response.json(
      { error: "Model must be active to generate predictions" },
      { status: 400 },
    );
  }

  // [OP-409] This answered "queued" and wrote nothing. The KRI trend model
  // is applied here: one prediction per fitted KRI, replacing the model's
  // previous active predictions.
  if (!isKriTrendModel(model)) {
    return Response.json(
      {
        error:
          "Predictions are implemented for algorithm linear_trend on target kri_value only",
      },
      { status: 422 },
    );
  }
  const written = await withAuditContext(ctx, (tx) =>
    predictKriTrend(tx, ctx.orgId, model, body.data.horizonDays),
  );
  return Response.json(
    {
      data: {
        modelId: id,
        predictions: written,
        horizonDays: body.data.horizonDays,
      },
    },
    { status: 201 },
  );
});
