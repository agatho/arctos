import { db, riskScenario, threat, vulnerability, asset, risk } from "@grc/db";
import { requireModule } from "@grc/auth";
import { createRiskScenarioSchema } from "@grc/shared";
import { eq, count } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// GET /api/v1/isms/risk-scenarios
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(req);

  const rows = await db
    .select({
      id: riskScenario.id,
      orgId: riskScenario.orgId,
      riskId: riskScenario.riskId,
      threatId: riskScenario.threatId,
      vulnerabilityId: riskScenario.vulnerabilityId,
      assetId: riskScenario.assetId,
      description: riskScenario.description,
      createdAt: riskScenario.createdAt,
      // [OP-441] The scenario's own code, title, scores, treatment and status.
      // The list selected none of them, so the page rendered every scenario as
      // "Unnamed" with score 0 and counted 0 critical scenarios.
      scenarioCode: riskScenario.scenarioCode,
      title: riskScenario.title,
      likelihood: riskScenario.likelihood,
      impact: riskScenario.impact,
      riskScore: riskScenario.riskScore,
      residualLikelihood: riskScenario.residualLikelihood,
      residualImpact: riskScenario.residualImpact,
      residualScore: riskScenario.residualScore,
      treatmentStrategy: riskScenario.treatmentStrategy,
      status: riskScenario.status,
      syncedToErm: riskScenario.syncedToErm,
      ermRiskId: riskScenario.ermRiskId,
      ownerId: riskScenario.ownerId,
      reviewDate: riskScenario.reviewDate,
      updatedAt: riskScenario.updatedAt,
      threatTitle: threat.title,
      threatCategory: threat.threatCategory,
      vulnerabilityTitle: vulnerability.title,
      vulnerabilitySeverity: vulnerability.severity,
      assetName: asset.name,
    })
    .from(riskScenario)
    .leftJoin(threat, eq(riskScenario.threatId, threat.id))
    .leftJoin(vulnerability, eq(riskScenario.vulnerabilityId, vulnerability.id))
    .leftJoin(asset, eq(riskScenario.assetId, asset.id))
    .where(eq(riskScenario.orgId, ctx.orgId))
    .orderBy(riskScenario.createdAt)
    .limit(limit)
    .offset(offset);

  // [OP-369] Counted in SQL instead of loading every id of the tenant.
  const [{ total }] = await db
    .select({ total: count() })
    .from(riskScenario)
    .where(eq(riskScenario.orgId, ctx.orgId));

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/isms/risk-scenarios
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = createRiskScenarioSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const data = parsed.data;

  // [OP-418] Threat, vulnerability, asset and risk are rows of the
  // organisation; the foreign keys do not go through RLS, so another
  // organisation's ids were stored as given.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "threatId", id: data.threatId, table: threat },
    {
      field: "vulnerabilityId",
      id: data.vulnerabilityId,
      table: vulnerability,
    },
    { field: "assetId", id: data.assetId, table: asset },
    { field: "riskId", id: data.riskId, table: risk },
  ]);
  if (refError) return refError;

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(riskScenario)
      .values({
        orgId: ctx.orgId,
        threatId: data.threatId,
        vulnerabilityId: data.vulnerabilityId ?? null,
        assetId: data.assetId,
        riskId: data.riskId ?? null,
        description: data.description ?? null,
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
