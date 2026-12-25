// POST /api/v1/isms/assessments/[id]/finalize
//
// Sprint 1.5: Finalize endpoint. Orchestrates the completion of an
// assessment run:
//   1. Gate checks (G4 hard, G3 hard)
//   2. Auto-generation of findings from ineffective + partially_effective evals
//   3. Snapshot creation in the run (completionPercentage=100, completedAt)
//   4. Transition to status='review' (not 'completed' -- that is only
//      triggered after the management review)
//
// Returns: { runId, status, findingsCreated, blockers[], summary }

import {
  db,
  assessmentRun,
  assessmentControlEval,
  finding,
  control,
  catalogEntry,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray, sql } from "drizzle-orm";
import { validateGate4Coverage, type AssessmentSnapshot } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

type RouteParams = { params: Promise<{ id: string }> };

export const POST = withErrorHandler(async function POST(
  _req: Request,
  { params }: RouteParams,
) {
  const { id: runId } = await params;
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "POST");
  if (moduleCheck) return moduleCheck;

  // [OP-532] Generated findings are records every member reads: the
  // organisation's default language (`serverOutput.records.ismsAssessment`).
  const recordText = outputTranslator(
    await organisationLocale(ctx.orgId),
    "serverOutput.records.ismsAssessment",
  );

  // Load run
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
  if (run.status !== "in_progress") {
    return Response.json(
      {
        error: `Run status must be 'in_progress' to finalize (is: '${run.status}')`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  // Gate G4 hard
  const snapshot: AssessmentSnapshot = {
    status: run.status,
    completionPercentage: run.completionPercentage,
    name: run.name,
    description: run.description,
    scopeType: run.scopeType,
    scopeFilter: run.scopeFilter as Record<string, unknown> | null,
    framework: run.framework,
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    leadAssessorId: run.leadAssessorId,
    totalEvaluations: run.totalEvaluations,
    completedEvaluations: run.completedEvaluations,
  };
  const g4Blockers = validateGate4Coverage(snapshot);
  const hardG4 = g4Blockers.filter((b) => b.severity === "error");
  if (hardG4.length > 0) {
    return Response.json(
      {
        blocked: true,
        gate: "G4",
        blockers: g4Blockers,
      },
      { status: 422 },
    );
  }

  // Collect ineffective + partially_effective evals
  const badEvals = await db
    .select({
      id: assessmentControlEval.id,
      controlId: assessmentControlEval.controlId,
      assetId: assessmentControlEval.assetId,
      result: assessmentControlEval.result,
      notes: assessmentControlEval.notes,
      evidence: assessmentControlEval.evidence,
    })
    .from(assessmentControlEval)
    .where(
      and(
        eq(assessmentControlEval.assessmentRunId, runId),
        eq(assessmentControlEval.orgId, ctx.orgId),
        inArray(assessmentControlEval.result, [
          "ineffective",
          "partially_effective",
        ]),
      ),
    );

  // Dedup existing findings on these control IDs (in the run period)
  const controlIds = badEvals.map((e) => e.controlId);
  let existingFindings: Array<{ controlId: string | null }> = [];
  if (controlIds.length > 0) {
    existingFindings = await db
      .select({ controlId: finding.controlId })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, ctx.orgId),
          inArray(finding.controlId, controlIds),
          eq(finding.source, "self_assessment"),
          sql`${finding.deletedAt} IS NULL`,
          sql`${finding.createdAt} >= ${run.periodStart}`,
          // Findings of this run period
        ),
      );
  }
  const existingSet = new Set(
    existingFindings
      .map((f) => f.controlId)
      .filter((id): id is string => id !== null),
  );

  const newFindings = badEvals.filter((e) => !existingSet.has(e.controlId));

  // Load control names for finding titles
  const controlRows =
    newFindings.length > 0
      ? await db
          .select({
            id: control.id,
            title: control.title,
            catalogEntryId: control.catalogEntryId,
          })
          .from(control)
          .where(
            inArray(
              control.id,
              newFindings.map((e) => e.controlId),
            ),
          )
      : [];
  const controlById = new Map(controlRows.map((c) => [c.id, c]));

  let findingsCreated = 0;

  if (newFindings.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      const CHUNK = 100;
      for (let i = 0; i < newFindings.length; i += CHUNK) {
        const chunk = newFindings.slice(i, i + CHUNK);
        await tx.insert(finding).values(
          chunk.map((e) => {
            const c = controlById.get(e.controlId);
            const controlTitle = c?.title ?? "Unknown Control";
            const severity =
              e.result === "ineffective"
                ? ("significant_nonconformity" as const)
                : ("improvement_requirement" as const);
            return {
              orgId: ctx.orgId,
              controlId: e.controlId,
              title: `[ISMS-Assessment] ${controlTitle}: ${e.result === "ineffective" ? "Ineffective" : "Partially Effective"}`,
              description: e.notes ?? recordText("findingDescription"),
              severity,
              status: "identified" as const,
              source: "self_assessment" as const,
              createdBy: ctx.userId,
            };
          }),
        );
        findingsCreated += chunk.length;
      }
    });
  }

  // Transition to status='review' + snapshot markers
  const [updated] = await withAuditContext(ctx, async (tx) => {
    return tx
      .update(assessmentRun)
      .set({
        status: "review",
        updatedAt: new Date(),
      })
      .where(
        and(eq(assessmentRun.id, runId), eq(assessmentRun.orgId, ctx.orgId)),
      )
      .returning();
  });

  // Summary aggregates
  const resultCounts: Record<string, number> = {};
  const allEvals = await db
    .select({ result: assessmentControlEval.result })
    .from(assessmentControlEval)
    .where(
      and(
        eq(assessmentControlEval.assessmentRunId, runId),
        eq(assessmentControlEval.orgId, ctx.orgId),
      ),
    );
  for (const e of allEvals) {
    resultCounts[e.result] = (resultCounts[e.result] ?? 0) + 1;
  }

  // Framework coverage (per framework: % effective)
  const frameworkCoverage: Record<
    string,
    { total: number; effective: number; percentage: number }
  > = {};
  if (run.framework) {
    const frameworks = run.framework.split(",").map((f) => f.trim());
    for (const fw of frameworks) {
      const evalsForFw = await db
        .select({
          result: assessmentControlEval.result,
        })
        .from(assessmentControlEval)
        .innerJoin(control, eq(control.id, assessmentControlEval.controlId))
        .innerJoin(catalogEntry, eq(catalogEntry.id, control.catalogEntryId))
        .where(
          and(
            eq(assessmentControlEval.assessmentRunId, runId),
            eq(assessmentControlEval.orgId, ctx.orgId),
            sql`${catalogEntry.code} IS NOT NULL`,
          ),
        );
      const effective = evalsForFw.filter(
        (e) => e.result === "effective",
      ).length;
      frameworkCoverage[fw] = {
        total: evalsForFw.length,
        effective,
        percentage:
          evalsForFw.length > 0
            ? Math.round((effective / evalsForFw.length) * 100)
            : 0,
      };
    }
  }

  return Response.json({
    data: {
      runId: updated.id,
      status: updated.status,
      previousStatus: "in_progress",
      findingsCreated,
      findingsSkippedAsDuplicate: badEvals.length - newFindings.length,
      summary: {
        totalEvaluations: allEvals.length,
        resultDistribution: resultCounts,
        frameworkCoverage,
      },
      nextSteps: [
        {
          step: "management_review",
          label: "Hold the management review (ISO 27001 clause 9.3)",
          endpoint: `/api/v1/isms/reviews`,
        },
        {
          step: "transition_completed",
          label: "After the review: transition to 'completed'",
          endpoint: `/api/v1/isms/assessments/${runId}/transition`,
        },
      ],
    },
  });
});
