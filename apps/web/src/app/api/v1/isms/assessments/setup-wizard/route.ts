// POST /api/v1/isms/assessments/setup-wizard
//
// Sprint 1.1 endpoint for the 3-step setup wizard UI. Wires in the
// state-machine preconditions and stores the initial run.
//
// Semantics:
//   - Creates an `assessment_run` with status='planning'
//   - Immediately computes the gate G1 checklist (for UI feedback)
//   - Stores `framework` as a comma-separated string when several
//     frameworks were selected (DB field is varchar(100))
//   - Returns the created run + checklist + next-step hint

import { assessmentRun } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  assessmentSetupWizardSchema,
  buildSetupChecklist,
  type AssessmentSnapshot,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = assessmentSetupWizardSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 422 },
    );
  }
  const data = parsed.data;

  // Store frameworks comma-separated. On the later read path the
  // client can split them again. The DB column stays
  // varchar(100) -- we limit the list to 10 entries in Zod.
  const frameworkStr = data.frameworks.join(",");
  if (frameworkStr.length > 100) {
    return Response.json(
      {
        error: "Frameworks list too long",
        hint: "The framework codes together must not exceed 100 characters. Use short codes (iso27001, nist_csf, etc.).",
      },
      { status: 422 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(assessmentRun)
      .values({
        orgId: ctx.orgId,
        name: data.name,
        description: data.description,
        scopeType: data.scopeType,
        scopeFilter: data.scopeFilter ?? null,
        framework: frameworkStr,
        periodStart: data.periodStart,
        periodEnd: data.periodEnd,
        leadAssessorId: data.leadAssessorId,
        status: "planning",
        completionPercentage: 0,
        totalEvaluations: 0,
        completedEvaluations: 0,
        createdBy: ctx.userId,
      })
      .returning();
    return created;
  });

  // Compute the gate G1 checklist immediately so that the UI can show
  // the user what is still missing (e.g. when description < 200 chars)
  const snapshot: AssessmentSnapshot = {
    status: result.status,
    completionPercentage: result.completionPercentage,
    name: result.name,
    description: result.description,
    scopeType: result.scopeType,
    scopeFilter: result.scopeFilter as Record<string, unknown> | null,
    framework: result.framework,
    periodStart: result.periodStart,
    periodEnd: result.periodEnd,
    leadAssessorId: result.leadAssessorId,
    totalEvaluations: result.totalEvaluations,
    completedEvaluations: result.completedEvaluations,
  };

  return Response.json(
    {
      data: result,
      setupChecklist: buildSetupChecklist(snapshot),
      frameworks: data.frameworks,
      nextSteps: [
        {
          step: "initialize-soa",
          label:
            "Build the Statement of Applicability from the selected frameworks",
          endpoint: `/api/v1/isms/assessments/${result.id}/initialize-soa`,
          ready:
            snapshot.description !== null && snapshot.description.length >= 200,
        },
      ],
    },
    { status: 201 },
  );
});
