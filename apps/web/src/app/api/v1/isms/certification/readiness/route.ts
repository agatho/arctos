import { db, evaluateCertReadinessChecks } from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import {
  CERT_READINESS_CHECKS,
  computeCertReadinessScore,
  type CertReadinessCheckResult,
} from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/isms/certification/readiness — 10 checks with pass/fail + score
//
// [OP-366] The checks are evaluated by evaluateCertReadinessChecks, which the
// weekly snapshot job uses too. Three of them were hardcoded here before.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const evaluated = await evaluateCertReadinessChecks(db, ctx.orgId);

  const checks: CertReadinessCheckResult[] = CERT_READINESS_CHECKS.map(
    (checkDef) => ({
      id: checkDef.id,
      labelEN: checkDef.labelEN,
      category: checkDef.category,
      passed: evaluated[checkDef.id]?.passed ?? false,
      details: evaluated[checkDef.id]?.details,
      detailKey: evaluated[checkDef.id]?.detailKey,
      detailParams: evaluated[checkDef.id]?.detailParams,
    }),
  );

  const result = computeCertReadinessScore(checks);

  return Response.json({ data: result });
});
