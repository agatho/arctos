import { db, riskScenario } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/isms/risk-scenarios/[id]
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  // Raw SQL to include all columns from migration 0087 (ALTER TABLE additions)
  //
  // [E2E-TRIAGE-4 · 2026-09-02] `a.tier` → `a.asset_tier`. The column on
  // `asset` is `asset_tier`; `tier` has never existed. Postgres rejects the
  // statement at parse time, so this endpoint answered 500 for EVERY IS risk
  // scenario, and the detail page (isms/risks/[id]/page.tsx:157) rendered its
  // "Risk scenario not found." state over a scenario that exists.
  // Measured on the running instance:
  //   GET /api/v1/isms/risk-scenarios/d0000000-…-0431 → 500,
  //   "column a.tier does not exist"
  // `isms-workflow` S2.5 only ever looked for the words "Bedrohung" ("threat")
  // and "Behandlung" ("treatment"), which also stand on the LIST — so a click
  // that had not yet
  // navigated could satisfy it, and the defect stayed invisible.
  const result = await db.execute(sql`
    SELECT
      rs.*,
      t.title as threat_title,
      t.threat_category,
      v.title as vulnerability_title,
      v.severity as vulnerability_severity,
      a.name as asset_name,
      a.asset_tier as asset_tier,
      ou.name as owner_name
    FROM risk_scenario rs
    LEFT JOIN threat t ON t.id = rs.threat_id
    LEFT JOIN vulnerability v ON v.id = rs.vulnerability_id
    LEFT JOIN asset a ON a.id = rs.asset_id
    LEFT JOIN "user" ou ON ou.id = rs.owner_id
    WHERE rs.id = ${id} AND rs.org_id = ${ctx.orgId}
    LIMIT 1
  `);

  const arr = result as unknown as Record<string, unknown>[];
  if (arr.length === 0) {
    return Response.json({ error: "Risk scenario not found" }, { status: 404 });
  }

  return Response.json({ data: arr[0] });
});
// DELETE /api/v1/isms/risk-scenarios/[id]
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(riskScenario)
      .where(and(eq(riskScenario.id, id), eq(riskScenario.orgId, ctx.orgId)));
  });

  return Response.json({ success: true });
});
