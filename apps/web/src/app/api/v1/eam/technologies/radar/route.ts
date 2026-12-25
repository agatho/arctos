import { db, technologyEntry } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/technologies/radar — Radar visualization data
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

  const techs = await db
    .select({
      id: technologyEntry.id,
      name: technologyEntry.name,
      category: technologyEntry.category,
      quadrant: technologyEntry.quadrant,
      ring: technologyEntry.ring,
      vendor: technologyEntry.vendor,
      movedFrom: technologyEntry.movedFrom,
      movedAt: technologyEntry.movedAt,
      rationale: technologyEntry.rationale,
      appCount: sql<number>`(SELECT count(*) FROM technology_application_link tal WHERE tal.technology_id = ${technologyEntry.id})::int`,
    })
    .from(technologyEntry)
    .where(eq(technologyEntry.orgId, ctx.orgId));

  // Group by quadrant for visualization
  const quadrants: Record<string, typeof techs> = {
    languages_frameworks: [],
    infrastructure: [],
    data_management: [],
    tools: [],
  };

  for (const tech of techs) {
    const q = quadrants[tech.quadrant];
    if (q) q.push(tech);
  }

  return Response.json({ data: { technologies: techs, quadrants } });
});
