import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/erm/predictions/train — Train the risk escalation model
//
// [OP-409] This inserted a model row with fixed default weights and invented
// training metrics (mae 0.12, rmse 0.18, r2 0.73) next to "sampleSize: 0",
// and the page showed them as the quality of a trained model. No escalation
// model is trained in this build; the route says so. A real forecast exists
// for KRIs: /api/v1/predictive-risk/models with algorithm linear_trend.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  return Response.json(
    {
      error: "Not implemented",
      detail:
        "Training of the risk escalation model is not implemented in this build. " +
        "KRI trend forecasts: /api/v1/predictive-risk/models (algorithm linear_trend).",
    },
    { status: 501 },
  );
});
