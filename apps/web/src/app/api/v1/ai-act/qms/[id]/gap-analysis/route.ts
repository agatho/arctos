// GET /api/v1/ai-act/qms/[id]/gap-analysis
//
// Sprint 5.2: QMS-Maturity + ISO-42001-Gap-Analysis.
// Returns the composite report for the Sprint 5.2 dashboard.

import { db, aiProviderQms } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  assessQmsReadinessForCe,
  assessIso42001Gap,
  type QmsProcedureChecklist,
  type Iso42001Context,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [qms] = await db
    .select()
    .from(aiProviderQms)
    .where(and(eq(aiProviderQms.id, id), eq(aiProviderQms.orgId, ctx.orgId)));
  if (!qms) {
    return Response.json({ error: "QMS not found" }, { status: 404 });
  }

  const checklist: QmsProcedureChecklist = {
    riskManagementProcedure: qms.riskManagementProcedure,
    dataGovernanceProcedure: qms.dataGovernanceProcedure,
    technicalDocumentationProcedure: qms.technicalDocumentationProcedure,
    recordKeepingProcedure: qms.recordKeepingProcedure,
    transparencyProcedure: qms.transparencyProcedure,
    humanOversightProcedure: qms.humanOversightProcedure,
    accuracyRobustnessProcedure: qms.accuracyRobustnessProcedure,
    cybersecurityProcedure: qms.cybersecurityProcedure,
    incidentReportingProcedure: qms.incidentReportingProcedure,
    thirdPartyManagementProcedure: qms.thirdPartyManagementProcedure,
  };

  const readiness = assessQmsReadinessForCe(checklist);

  // ISO 42001 context: from URL params or defaults. In a later iteration:
  // a separate table iso_42001_assessment.
  const url = new URL(req.url);
  const hasAiPolicy = url.searchParams.get("hasAiPolicy") === "true";
  const hasManagementObjectives =
    url.searchParams.get("hasManagementObjectives") === "true";
  const hasAiImpactAssessment =
    url.searchParams.get("hasAiImpactAssessment") === "true";
  const hasResourceAllocation =
    url.searchParams.get("hasResourceAllocation") === "true";
  const hasCompetenceManagement =
    url.searchParams.get("hasCompetenceManagement") === "true";
  const hasInternalAudit = url.searchParams.get("hasInternalAudit") === "true";
  const hasManagementReview =
    url.searchParams.get("hasManagementReview") === "true";

  const iso42001Ctx: Iso42001Context = {
    qms: checklist,
    hasAiPolicy,
    hasManagementObjectives,
    hasAiImpactAssessment,
    hasResourceAllocation,
    hasCompetenceManagement,
    hasInternalAudit,
    hasManagementReview,
  };
  const iso42001 = assessIso42001Gap(iso42001Ctx);

  return Response.json({
    data: {
      qmsId: qms.id,
      aiSystemId: qms.aiSystemId,
      maturityScore: readiness.maturityScore,
      readyForCe: readiness.readyForCe,
      reasoning: readiness.reasoning,
      // [OP-546] `reasoning` as a code with its parameters.
      reasoningCode: readiness.reasoningCode,
      reasoningParams: readiness.reasoningParams,
      procedureChecklist: checklist,
      completed: readiness.completed,
      missing: readiness.missing,
      iso42001: {
        totalControls: iso42001.totalControls,
        implementedControls: iso42001.implementedControls,
        coveragePercent: iso42001.coveragePercent,
        gaps: iso42001.gaps,
        strongOverlaps: iso42001.strongOverlaps,
      },
    },
  });
});
