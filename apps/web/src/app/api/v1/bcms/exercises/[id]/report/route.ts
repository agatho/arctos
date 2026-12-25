// GET /api/v1/bcms/exercises/[id]/report
//
// Sprint 2.3: Post-exercise report generator.
// Aggregates exercise meta + findings + lessons + objective results.

import {
  db,
  bcExercise,
  bcExerciseFinding,
  bcp,
  crisisScenario,
  user,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bcms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [row] = await db
    .select({
      exercise: bcExercise,
      orgName: organization.name,
      bcpTitle: bcp.title,
      scenarioName: crisisScenario.name,
    })
    .from(bcExercise)
    .innerJoin(organization, eq(organization.id, bcExercise.orgId))
    .leftJoin(bcp, eq(bcp.id, bcExercise.bcpId))
    .leftJoin(
      crisisScenario,
      eq(crisisScenario.id, bcExercise.crisisScenarioId),
    )
    .where(and(eq(bcExercise.id, id), eq(bcExercise.orgId, ctx.orgId)));

  if (!row) {
    return Response.json({ error: "Exercise not found" }, { status: 404 });
  }

  const findings = await db
    .select()
    .from(bcExerciseFinding)
    .where(eq(bcExerciseFinding.exerciseId, id));

  // Load lead user info (if assigned)
  let leadUser: { id: string; name: string | null; email: string } | null =
    null;
  if (row.exercise.exerciseLeadId) {
    const [u] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(eq(user.id, row.exercise.exerciseLeadId));
    leadUser = u ?? null;
  }

  // Objective aggregate
  const objectives = Array.isArray(row.exercise.objectives)
    ? row.exercise.objectives
    : [];
  type Objective = { title?: string; achieved?: string; [k: string]: unknown };
  const objAchievedCount = (objectives as Objective[]).filter(
    (o) => o.achieved === "achieved",
  ).length;
  const objPartialCount = (objectives as Objective[]).filter(
    (o) => o.achieved === "partially_achieved",
  ).length;
  const objNotAchievedCount = (objectives as Objective[]).filter(
    (o) => o.achieved === "not_achieved",
  ).length;

  // Severity distribution
  const severityDistribution: Record<string, number> = {};
  for (const f of findings) {
    severityDistribution[f.severity] =
      (severityDistribution[f.severity] ?? 0) + 1;
  }

  // RTO adherence (if rtoTargetHours + rtoActualHours are in objectives / metadata)
  // Not mandated by the schema; as a placeholder
  const rtoAdherence: {
    target: number | null;
    actual: number | null;
    gap: number | null;
  } = {
    target: null,
    actual: null,
    gap: null,
  };

  return Response.json({
    data: {
      generatedAt: new Date().toISOString(),
      exercise: {
        id: row.exercise.id,
        title: row.exercise.title,
        type: row.exercise.exerciseType,
        status: row.exercise.status,
        description: row.exercise.description,
        overallResult: row.exercise.overallResult,
        plannedDate: row.exercise.plannedDate,
        actualDate: row.exercise.actualDate,
        plannedDurationHours: row.exercise.plannedDurationHours,
        actualDurationHours: row.exercise.actualDurationHours,
        completedAt: row.exercise.completedAt,
        lessonsLearned: row.exercise.lessonsLearned,
      },
      context: {
        org: { id: row.exercise.orgId, name: row.orgName },
        bcp: row.bcpTitle
          ? { id: row.exercise.bcpId, title: row.bcpTitle }
          : null,
        scenario: row.scenarioName
          ? { id: row.exercise.crisisScenarioId, name: row.scenarioName }
          : null,
      },
      team: {
        lead: leadUser,
        participantIds: row.exercise.participantIds ?? [],
        observerIds: row.exercise.observerIds ?? [],
      },
      objectives,
      objectiveStats: {
        total: (objectives as Objective[]).length,
        achieved: objAchievedCount,
        partiallyAchieved: objPartialCount,
        notAchieved: objNotAchievedCount,
      },
      findings: findings.map((f) => ({
        id: f.id,
        title: f.title,
        description: f.description,
        severity: f.severity,
        recommendation: f.recommendation,
      })),
      findingStats: {
        total: findings.length,
        severityDistribution,
      },
      rtoAdherence,
    },
  });
});
