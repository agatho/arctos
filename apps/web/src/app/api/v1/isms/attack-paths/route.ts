import { attackPathResult, db } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  computeAttackPathsSchema,
  findAttackPaths,
  type AttackGraphAsset,
} from "@grc/shared";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { randomUUID } from "crypto";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/isms/attack-paths — Compute attack paths (async)
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = computeAttackPathsSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const batchId = randomUUID();
  const { assets, edges } = await loadAttackGraph(ctx.orgId);
  const paths = findAttackPaths(assets, edges, {
    maxDepth: parsed.data.maxDepth,
    minRiskScore: parsed.data.minRiskScore,
  });

  if (paths.length === 0) {
    // [OP-408] Say which precondition is missing instead of a generic hint.
    const entryPoints = assets.filter(
      (a) => a.exposure === "internet" || a.exposure === "partner",
    ).length;
    const crownJewels = assets.filter((a) => a.isCrownJewel).length;
    return Response.json({
      data: {
        batchId,
        pathCount: 0,
        entryPoints,
        crownJewels,
        connections: edges.length,
        message:
          entryPoints === 0
            ? "No entry points: mark assets exposed to the internet or to partners."
            : crownJewels === 0
              ? "No crown jewels: mark the assets an attacker must not reach."
              : "No crown jewel is reachable from an entry point over the asset connections.",
      },
    });
  }

  await withAuditContext(ctx, async (tx) => {
    for (const path of paths) {
      await tx.insert(attackPathResult).values({
        orgId: ctx.orgId,
        entryAssetId: path.entryAssetId,
        targetAssetId: path.targetAssetId,
        pathJson: path.pathJson,
        hopCount: path.hopCount,
        riskScore: String(path.riskScore),
        blockingControlsJson: path.blockingControlsJson,
        batchId,
      });
    }
  });

  return Response.json(
    { data: { batchId, pathCount: paths.length } },
    { status: 201 },
  );
});
// [OP-408] Until now this returned an empty list unconditionally ("BFS ...
// simplified implementation"), so every computation reported "no attack
// paths". The graph is read from the organisation's data:
//   nodes  assets, with exposure and crown-jewel flag, open vulnerabilities,
//          open CVE matches (with CVSS) and controls whose latest evaluation
//          on the asset is not effective;
//   edges  asset connections (entity_reference asset -> asset), relationships
//          between architecture elements mapped to assets (both directions)
//          and data flows between such elements (source -> target).
async function loadAttackGraph(orgId: string) {
  const rows = <T>(q: ReturnType<typeof sql>) =>
    db.execute(q) as unknown as Promise<T[]>;
  const [assetRows, vulns, cves, gaps, edges] = await Promise.all([
    rows<{
      id: string;
      name: string;
      exposure: string | null;
      crown: boolean;
    }>(sql`
      SELECT id, name, exposure, is_crown_jewel AS crown
        FROM asset WHERE org_id = ${orgId} AND deleted_at IS NULL`),
    rows<{ assetId: string; severity: string }>(sql`
      SELECT affected_asset_id AS "assetId", severity
        FROM vulnerability
       WHERE org_id = ${orgId} AND deleted_at IS NULL
         AND affected_asset_id IS NOT NULL
         AND status NOT IN ('mitigated', 'closed', 'remediated', 'resolved',
                            'false_positive')`),
    rows<{ assetId: string; cveId: string; cvss: string | null }>(sql`
      SELECT m.asset_id AS "assetId", f.cve_id AS "cveId", f.cvss_score AS cvss
        FROM cve_asset_match m
        JOIN cve_feed_item f ON f.id = m.cve_id
       WHERE m.org_id = ${orgId}
         AND m.status NOT IN ('mitigated', 'not_applicable')`),
    rows<{ assetId: string; controlId: string; title: string }>(sql`
      SELECT g."assetId", g."controlId", g.title FROM (
        SELECT DISTINCT ON (e.asset_id, e.control_id)
               e.asset_id AS "assetId", e.control_id AS "controlId",
               c.title, e.result::text AS result
          FROM assessment_control_eval e
          JOIN control c ON c.id = e.control_id AND c.deleted_at IS NULL
         WHERE e.org_id = ${orgId} AND e.asset_id IS NOT NULL
         ORDER BY e.asset_id, e.control_id,
                  coalesce(e.assessed_at, e.updated_at) DESC
      ) g WHERE g.result IN ('ineffective', 'partially_effective')`),
    rows<{ from: string; to: string }>(sql`
      SELECT r.source_id AS "from", r.target_id AS "to"
        FROM entity_reference r
       WHERE r.org_id = ${orgId}
         AND r.source_type = 'asset' AND r.target_type = 'asset'
      UNION
      SELECT s.asset_id, t.asset_id
        FROM entity_reference r
        JOIN architecture_element s ON s.id = r.source_id AND s.asset_id IS NOT NULL
        JOIN architecture_element t ON t.id = r.target_id AND t.asset_id IS NOT NULL
       WHERE r.org_id = ${orgId}
      UNION
      SELECT t.asset_id, s.asset_id
        FROM entity_reference r
        JOIN architecture_element s ON s.id = r.source_id AND s.asset_id IS NOT NULL
        JOIN architecture_element t ON t.id = r.target_id AND t.asset_id IS NOT NULL
       WHERE r.org_id = ${orgId}
      UNION
      SELECT s.asset_id, t.asset_id
        FROM data_flow d
        JOIN architecture_element s ON s.id = d.source_element_id AND s.asset_id IS NOT NULL
        JOIN architecture_element t ON t.id = d.target_element_id AND t.asset_id IS NOT NULL
       WHERE d.org_id = ${orgId}`),
  ]);

  const assets = new Map<string, AttackGraphAsset>(
    assetRows.map((a) => [
      a.id,
      {
        id: a.id,
        name: a.name,
        exposure: a.exposure,
        isCrownJewel: a.crown,
        vulnerabilitySeverities: [],
        cves: [],
        controlGaps: [],
      },
    ]),
  );
  for (const v of vulns)
    assets.get(v.assetId)?.vulnerabilitySeverities.push(v.severity);
  for (const c of cves) {
    assets.get(c.assetId)?.cves.push({
      id: c.cveId,
      cvss: c.cvss === null ? null : Number(c.cvss),
    });
  }
  for (const g of gaps) {
    assets
      .get(g.assetId)
      ?.controlGaps.push({ controlId: g.controlId, title: g.title });
  }
  return { assets: [...assets.values()], edges };
}
