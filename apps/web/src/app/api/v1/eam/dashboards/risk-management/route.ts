import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { riskLevelFromScore } from "@grc/shared";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const LEVELS = ["critical", "high", "medium", "low", "unknown"] as const;

// GET /api/v1/eam/dashboards/risk-management — Risks per application
//
// [OP-390] The query read `risk.inherent_risk_level`, a column that does not
// exist, so every call ended in a 500. A risk counts for an application when
// it is linked to the application's asset (risk_asset) or to the element
// itself (entity_reference). The level comes from the inherent score with the
// same bands as the risk heatmap; deleted risks are left out.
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

  const rows = (await db.execute(sql`
    WITH link AS (
      SELECT ra.risk_id, ae.id AS app_id, ae.name AS app_name
      FROM risk_asset ra
      JOIN architecture_element ae
        ON ae.asset_id = ra.asset_id AND ae.type = 'application'
       AND ae.org_id = ${ctx.orgId}
      WHERE ra.org_id = ${ctx.orgId}
      UNION
      SELECT er.source_id, ae.id, ae.name
      FROM entity_reference er
      JOIN architecture_element ae
        ON ae.id = er.target_id AND ae.type = 'application'
       AND ae.org_id = ${ctx.orgId}
      WHERE er.org_id = ${ctx.orgId} AND er.source_type = 'risk'
    )
    SELECT link.risk_id, link.app_id, link.app_name,
           r.risk_category, r.risk_score_inherent
    FROM link
    JOIN risk r ON r.id = link.risk_id
     AND r.org_id = ${ctx.orgId} AND r.deleted_at IS NULL
  `)) as unknown as Array<{
    risk_id: string;
    app_id: string;
    app_name: string;
    risk_category: string | null;
    risk_score_inherent: number | null;
  }>;

  const risks = new Map<string, { category: string; level: string }>();
  const apps = new Map<
    string,
    {
      applicationId: string;
      applicationName: string;
      riskCount: number;
      byLevel: Record<string, number>;
      maxInherentScore: number | null;
    }
  >();
  for (const r of rows) {
    const level = riskLevelFromScore(r.risk_score_inherent);
    risks.set(r.risk_id, { category: r.risk_category ?? "unknown", level });
    const app = apps.get(r.app_id) ?? {
      applicationId: r.app_id,
      applicationName: r.app_name,
      riskCount: 0,
      byLevel: Object.fromEntries(LEVELS.map((l) => [l, 0])),
      maxInherentScore: null,
    };
    app.riskCount += 1;
    app.byLevel[level] = (app.byLevel[level] ?? 0) + 1;
    if (
      r.risk_score_inherent !== null &&
      (app.maxInherentScore === null ||
        r.risk_score_inherent > app.maxInherentScore)
    ) {
      app.maxInherentScore = r.risk_score_inherent;
    }
    apps.set(r.app_id, app);
  }

  const distribution = (key: "category" | "level") => {
    const counts = new Map<string, number>();
    for (const r of risks.values()) {
      counts.set(r[key], (counts.get(r[key]) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);
  };

  return Response.json({
    data: {
      kpis: {
        totalRisks: risks.size,
        criticalRisks: [...risks.values()].filter((r) => r.level === "critical")
          .length,
        appsWithRisks: apps.size,
      },
      categoryDistribution: distribution("category"),
      levelDistribution: distribution("level"),
      perApplication: [...apps.values()].sort(
        (a, b) =>
          (b.maxInherentScore ?? -1) - (a.maxInherentScore ?? -1) ||
          b.riskCount - a.riskCount,
      ),
    },
  });
});
