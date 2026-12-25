import { db, applicationAssessmentHistory } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/applications/:id/assessment-history — Assessment change history
export const GET = withErrorHandler(async function GET(req: Request) {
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

  const url = new URL(req.url);
  const applicationPortfolioId = url.searchParams.get("applicationPortfolioId");
  const dimension = url.searchParams.get("dimension");

  if (!applicationPortfolioId) {
    return Response.json(
      { error: "applicationPortfolioId required" },
      { status: 400 },
    );
  }

  const query = db
    .select()
    .from(applicationAssessmentHistory)
    .where(
      and(
        eq(applicationAssessmentHistory.orgId, ctx.orgId),
        eq(
          applicationAssessmentHistory.applicationPortfolioId,
          applicationPortfolioId,
        ),
      ),
    )
    .orderBy(desc(applicationAssessmentHistory.changedAt))
    .limit(100);

  const history = await query;

  const filtered = dimension
    ? history.filter((h) => h.dimension === dimension)
    : history;

  return Response.json({ data: filtered });
});
