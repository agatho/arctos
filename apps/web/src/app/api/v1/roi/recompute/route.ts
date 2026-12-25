import { recomputeOrgRoi } from "@grc/db";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/roi/recompute — recalculate ROI and RONI of the organisation
// now instead of waiting for the monthly job.
//
// [OP-479] Runs the job's calculation (recomputeOrgRoi in @grc/db). This
// route used to compute its own variant: only entities with booked costs,
// the risk reduction copied from whatever row existed (0 for a new one, so
// -100 %), and every result labelled "ale_reduction". The body is no longer
// read: a full run of one organisation is a handful of queries.
export const POST = withErrorHandler(async function POST() {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const processed = await withAuditContext(ctx, (tx) =>
    recomputeOrgRoi(tx, ctx.orgId),
  );

  return Response.json({
    data: {
      message: `ROI recomputed for ${processed} entities`,
      entitiesProcessed: processed,
    },
  });
});
