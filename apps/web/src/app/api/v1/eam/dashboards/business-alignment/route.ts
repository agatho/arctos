import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/dashboards/business-alignment — Capability coverage heatmap
//
// [OP-390] Only applications count as realising a capability (other element
// types realising it were counted too), and the coverage is null when the
// organisation has no capabilities instead of a measured 0 %.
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

  const result = await db.execute(sql`
    SELECT bc.id AS capability_id, ae_cap.name AS capability_name,
           COUNT(DISTINCT ar.source_id)::int AS application_count
    FROM business_capability bc
    JOIN architecture_element ae_cap ON bc.element_id = ae_cap.id
    LEFT JOIN architecture_relationship ar ON ar.target_id = ae_cap.id AND ar.relationship_type = 'realizes'
      AND ar.org_id = ${ctx.orgId}
      AND EXISTS (SELECT 1 FROM architecture_element ae_app
                  WHERE ae_app.id = ar.source_id AND ae_app.type = 'application')
    WHERE bc.org_id = ${ctx.orgId}
    GROUP BY bc.id, ae_cap.name
    ORDER BY ae_cap.name
  `);

  const rows = result as unknown as Array<{
    capability_id: string;
    capability_name: string;
    application_count: number;
  }>;
  const covered = rows.filter((r) => r.application_count > 0).length;

  return Response.json({
    data: {
      capabilities: rows.map((r) => ({
        capabilityId: r.capability_id,
        capabilityName: r.capability_name,
        applicationCount: r.application_count,
        status:
          r.application_count >= 2
            ? "full"
            : r.application_count === 1
              ? "partial"
              : "none",
      })),
      coverageScorePct:
        rows.length > 0 ? Math.round((covered / rows.length) * 100) : null,
    },
  });
});
