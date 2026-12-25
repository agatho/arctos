// POST /api/v1/isms/assessments/[id]/risk-assessment/generate-scenarios
//
// Sprint 1.3: ISO 27005 risk scenario bulk generation.
// For every (threat x vulnerability x asset) combination in scope:
//   - If a risk_scenario already exists: skip
//   - Otherwise: create a new risk_scenario
//   - For every new scenario: assessment_risk_eval stub with decision='pending'
//
// Body (all optional):
//   - assetIds: uuid[] -- restrict to these assets
//   - threatIds: uuid[] -- restrict to these threats
//   - includeCatalogThreats: boolean (default true) -- system threats from catalogue
//   - minVulnSeverity: 'low'|'medium'|'high'|'critical' -- filter
//
// Matching rule:
//   - If Vulnerability.affectedAssetId is set: asset link automatically
//   - Threats are assigned to every asset (M:N) -- for large orgs
//     narrow down via scope_filter
//
// Safeguards:
//   - Max 10,000 scenarios per call (DB protection)
//   - withAuditContext wrap

import {
  db,
  assessmentRun,
  threat,
  vulnerability,
  asset,
  riskScenario,
  assessmentRiskEval,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  assetIds: z.array(z.string().guid()).optional(),
  threatIds: z.array(z.string().guid()).optional(),
  includeCatalogThreats: z.boolean().default(true),
  minVulnSeverity: z.enum(["low", "medium", "high", "critical"]).default("low"),
});

const SEVERITY_ORDER: Record<string, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};
const MAX_SCENARIOS_PER_CALL = 10_000;

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id: runId } = await params;

  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Body (tolerant)
  let bodyData: z.infer<typeof bodySchema>;
  try {
    const raw = await req.text();
    const parsed = bodySchema.safeParse(
      raw && raw.trim().length > 0 ? JSON.parse(raw) : {},
    );
    if (!parsed.success) {
      return Response.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 422 },
      );
    }
    bodyData = parsed.data;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Run validieren
  const [run] = await db
    .select()
    .from(assessmentRun)
    .where(
      and(eq(assessmentRun.id, runId), eq(assessmentRun.orgId, ctx.orgId)),
    );
  if (!run) {
    return Response.json(
      { error: "Assessment run not found" },
      { status: 404 },
    );
  }

  if (run.status !== "in_progress" && run.status !== "planning") {
    return Response.json(
      {
        error: `Run status '${run.status}' — generating scenarios is only possible for planning/in_progress`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  // Threats laden
  let threats = await db
    .select({ id: threat.id, title: threat.title, isSystem: threat.isSystem })
    .from(threat)
    .where(eq(threat.orgId, ctx.orgId));

  if (!bodyData.includeCatalogThreats) {
    threats = threats.filter((t) => !t.isSystem);
  }
  if (bodyData.threatIds && bodyData.threatIds.length > 0) {
    const filter = new Set(bodyData.threatIds);
    threats = threats.filter((t) => filter.has(t.id));
  }

  if (threats.length === 0) {
    return Response.json(
      {
        error: "No threats available",
        detailCode: "threat_catalog_missing",
        hint: "Activate the ISO 27005 threat catalogue or create your own threats.",
      },
      { status: 400 },
    );
  }

  // Vulnerabilities laden
  const minSev = SEVERITY_ORDER[bodyData.minVulnSeverity];
  const vulns = await db
    .select({
      id: vulnerability.id,
      title: vulnerability.title,
      affectedAssetId: vulnerability.affectedAssetId,
      severity: vulnerability.severity,
    })
    .from(vulnerability)
    .where(eq(vulnerability.orgId, ctx.orgId));

  const filteredVulns = vulns.filter(
    (v) => (SEVERITY_ORDER[v.severity] ?? 1) >= minSev,
  );

  if (filteredVulns.length === 0) {
    return Response.json(
      {
        error: "No vulnerabilities matching severity filter",
        detailCode: "threat_catalog_missing",
      },
      { status: 400 },
    );
  }

  // Assets laden (optional filter)
  let assets = await db
    .select({ id: asset.id, name: asset.name })
    .from(asset)
    .where(eq(asset.orgId, ctx.orgId));
  if (bodyData.assetIds && bodyData.assetIds.length > 0) {
    const filter = new Set(bodyData.assetIds);
    assets = assets.filter((a) => filter.has(a.id));
  }

  // Kombinationen bilden
  const combinations: Array<{
    threatId: string;
    vulnId: string;
    assetId: string | null;
  }> = [];

  for (const vuln of filteredVulns) {
    // If the vuln is bound to an asset: only this asset
    const vulnAssetIds = vuln.affectedAssetId
      ? assets.some((a) => a.id === vuln.affectedAssetId)
        ? [vuln.affectedAssetId]
        : [] // asset not in scope
      : assets.map((a) => a.id); // generic vuln: all assets

    for (const assetId of vulnAssetIds) {
      for (const t of threats) {
        combinations.push({ threatId: t.id, vulnId: vuln.id, assetId });
      }
    }
  }

  if (combinations.length === 0) {
    return Response.json({
      data: {
        created: 0,
        skipped: 0,
        evalStubsCreated: 0,
        totalCombinations: 0,
      },
    });
  }

  if (combinations.length > MAX_SCENARIOS_PER_CALL) {
    return Response.json(
      {
        error: `Too many combinations (${combinations.length}). Max ${MAX_SCENARIOS_PER_CALL}.`,
        detailCode: "too_many_items",
        detailParams: {
          count: combinations.length,
          max: MAX_SCENARIOS_PER_CALL,
        },
        hint: "Engere scope_filter (assetIds, threatIds, minVulnSeverity).",
      },
      { status: 413 },
    );
  }

  // Existierende scenarios laden (Dedup pro org)
  const existing = await db
    .select({
      id: riskScenario.id,
      threatId: riskScenario.threatId,
      vulnerabilityId: riskScenario.vulnerabilityId,
      assetId: riskScenario.assetId,
    })
    .from(riskScenario)
    .where(eq(riskScenario.orgId, ctx.orgId));

  const existingSet = new Set(
    existing.map((e) => `${e.threatId}::${e.vulnerabilityId}::${e.assetId}`),
  );

  const toCreate = combinations.filter(
    (c) => !existingSet.has(`${c.threatId}::${c.vulnId}::${c.assetId}`),
  );

  // Bulk-Insert in 100er-Chunks
  let createdScenarios = 0;
  const newScenarioIds: string[] = [];

  if (toCreate.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      const CHUNK = 100;
      for (let i = 0; i < toCreate.length; i += CHUNK) {
        const chunk = toCreate.slice(i, i + CHUNK);
        const inserted = await tx
          .insert(riskScenario)
          .values(
            chunk.map((c) => ({
              orgId: ctx.orgId,
              threatId: c.threatId,
              vulnerabilityId: c.vulnId,
              assetId: c.assetId,
            })),
          )
          .returning({ id: riskScenario.id });
        createdScenarios += inserted.length;
        newScenarioIds.push(...inserted.map((row: { id: string }) => row.id));
      }
    });
  }

  // Per scenario (new + all existing): create an assessment_risk_eval stub
  // if none exists yet for this run
  const allScenarioIds = [...newScenarioIds, ...existing.map((e) => e.id)];

  const existingEvals = await db
    .select({ scenarioId: assessmentRiskEval.riskScenarioId })
    .from(assessmentRiskEval)
    .where(
      and(
        eq(assessmentRiskEval.assessmentRunId, runId),
        inArray(assessmentRiskEval.riskScenarioId, allScenarioIds),
      ),
    );
  const existingEvalSet = new Set(existingEvals.map((e) => e.scenarioId));

  const missingEvalScenarioIds = allScenarioIds.filter(
    (id) => !existingEvalSet.has(id),
  );

  let evalStubsCreated = 0;
  if (missingEvalScenarioIds.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      const CHUNK = 100;
      for (let i = 0; i < missingEvalScenarioIds.length; i += CHUNK) {
        const chunk = missingEvalScenarioIds.slice(i, i + CHUNK);
        await tx.insert(assessmentRiskEval).values(
          chunk.map((scenarioId) => ({
            orgId: ctx.orgId,
            assessmentRunId: runId,
            riskScenarioId: scenarioId,
            decision: "pending" as const,
          })),
        );
        evalStubsCreated += chunk.length;
      }
    });
  }

  return Response.json({
    data: {
      totalCombinations: combinations.length,
      skipped: combinations.length - toCreate.length,
      created: createdScenarios,
      evalStubsCreated,
      hint:
        missingEvalScenarioIds.length > 0
          ? "Now work through the assessment_risk_evals — set a decision per scenario (accept|mitigate|transfer|avoid)."
          : "All scenarios already have evaluations.",
    },
  });
});
