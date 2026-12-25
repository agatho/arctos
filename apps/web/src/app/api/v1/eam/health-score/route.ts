import { db, computeArchitectureHealth } from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/health-score — Architecture health score (current)
//
// [OP-385] Two of the six factors were the constant 80 and every factor
// without data scored 100. The score now comes from
// computeArchitectureHealth (@grc/db), shared with the snapshot job: an
// unmeasured factor is null, the overall score covers only measured factors
// (measuredWeight says how much of the model that is), and it is null when
// nothing is measured.
export const GET = withErrorHandler(async function GET(req: Request) {
  // [OP-385] Only admin and viewer were admitted; anyone else working in
  // EAM got a 403 and the page an endless spinner.
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { ruleViolations: _ruleViolations, ...score } =
    await computeArchitectureHealth(db, ctx.orgId);
  return Response.json({ data: score });
});
