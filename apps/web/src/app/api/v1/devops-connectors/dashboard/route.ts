import { db, devopsTestResult } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { devopsDashboardFigures } from "@/lib/connector-dashboard";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const results = await db
    .select()
    .from(devopsTestResult)
    .where(eq(devopsTestResult.orgId, ctx.orgId))
    .orderBy(desc(devopsTestResult.executedAt))
    .limit(500);

  // Only the latest result per repository and check counts, see
  // connector-dashboard.ts.
  return Response.json({
    data: {
      ...devopsDashboardFigures(results),
      endpointComplianceRate: 0,
      firewallRuleCompliance: 0,
    },
  });
});
