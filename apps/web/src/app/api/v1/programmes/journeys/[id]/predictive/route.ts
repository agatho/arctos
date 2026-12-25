// GET /api/v1/programmes/journeys/[id]/predictive
//
// Predictive Completion Date + What-if-Simulator.
//
// Currently statistical (no ML): computes velocity over the velocity window
// (= min(60d, project age)) as completed items / day and extrapolates to
// the remaining backlog. For projects <14d a calibration hint
// (`isCalibrating`) is additionally set — the forecast then exists, but is
// still statistically unreliable (1 data point × 60 ≠ trend).
//
// Also returns a what-if variant: "if the critical phase X is shifted by
// N days, when is certification?".

import {
  db,
  programmeJourney,
  programmeJourneyStep,
  programmeJourneySubtask,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { eq, and, isNull, sql } from "drizzle-orm";

// #SEC-LEAK-FIX: previous hand-rolled catch returned `message: err.message`
// (unconditional) and `stack: err.stack` (non-prod) directly in the JSON
// body. CodeQL flagged this as js/stack-trace-exposure in Wave 11 and
// the same shape lingered here. Replaced with `withErrorHandler` which
// emits an RFC-7807 problem+json with only a requestId for correlation —
// the full message + stack are logged server-side via `log`.

type IdCtx = { params: Promise<{ id: string }> };

export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [journey] = await db
    .select()
    .from(programmeJourney)
    .where(
      and(
        eq(programmeJourney.id, id),
        eq(programmeJourney.orgId, ctx.orgId),
        isNull(programmeJourney.deletedAt),
      ),
    )
    .limit(1);
  if (!journey) {
    return Response.json({ error: "Journey not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const shiftDaysParam = url.searchParams.get("shiftDays");
  const shiftDays = shiftDaysParam ? parseInt(shiftDaysParam, 10) : 0;

  // Determine velocity window: min(60d, project age in days).
  // Project age counts from startedAt (if set), otherwise createdAt — plan
  // status often has no startedAt, in which case createdAt is the natural
  // lower bound. At least 1 day, otherwise division by zero.
  const startSourceStr = journey.startedAt ?? journey.createdAt ?? null;
  const startMs =
    startSourceStr instanceof Date
      ? startSourceStr.getTime()
      : startSourceStr
        ? new Date(startSourceStr).getTime()
        : Date.now();
  const ageDays = Math.max(1, Math.floor((Date.now() - startMs) / 86_400_000));
  const velocityWindowDays = Math.min(60, ageDays);
  const isCalibrating = ageDays < 14;

  // NB: Date object as raw sql binding sends JS toString() to Postgres
  // ("Fri Mar 06 2026 03:44:16 GMT+0000 (..)") — invalid timestamp format.
  // Convert to ISO 8601 explicitly so node-postgres binds it as `timestamp`.
  const windowStartIso = new Date(
    Date.now() - velocityWindowDays * 86_400_000,
  ).toISOString();

  const [stepStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where status = 'completed')::int`,
      completedRecently: sql<number>`count(*) filter (where status = 'completed' and completed_at >= ${windowStartIso}::timestamptz)::int`,
    })
    .from(programmeJourneyStep)
    .where(eq(programmeJourneyStep.journeyId, id));

  const [subStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where status = 'completed')::int`,
      completedRecently: sql<number>`count(*) filter (where status = 'completed' and completed_at >= ${windowStartIso}::timestamptz)::int`,
    })
    .from(programmeJourneySubtask)
    .where(
      and(
        eq(programmeJourneySubtask.orgId, ctx.orgId),
        sql`${programmeJourneySubtask.journeyStepId} in (
          select id from programme_journey_step where journey_id = ${id}
        )`,
      ),
    );

  // Items per day velocity over the dynamic velocity window
  const totalCompletedRecently =
    stepStats.completedRecently + subStats.completedRecently;
  const velocityPerDay = totalCompletedRecently / velocityWindowDays;

  const totalRemaining =
    stepStats.total -
    stepStats.completed +
    (subStats.total - subStats.completed);

  // Predicted days to complete remaining at current velocity
  const predictedDaysRemaining =
    velocityPerDay > 0 ? Math.ceil(totalRemaining / velocityPerDay) : null;

  const today = new Date();
  const predictedCompletion =
    predictedDaysRemaining !== null
      ? new Date(today.getTime() + predictedDaysRemaining * 86_400_000)
      : null;

  // Apply what-if shift
  const shiftedCompletion = predictedCompletion
    ? new Date(predictedCompletion.getTime() + shiftDays * 86_400_000)
    : null;

  // Probability of meeting target (very simple: ratio of buffer-days)
  let probabilityOfHittingTarget: number | null = null;
  if (journey.targetCompletionDate && predictedCompletion) {
    const target = new Date(journey.targetCompletionDate + "T00:00:00Z");
    const bufferDays = Math.floor(
      (target.getTime() - predictedCompletion.getTime()) / 86_400_000,
    );
    // Sigmoid: 50% at zero buffer, +100% at +60d buffer
    probabilityOfHittingTarget = Math.round(
      (1 / (1 + Math.exp(-bufferDays / 15))) * 100,
    );
  }

  // Velocity health
  const velocityHealth =
    velocityPerDay >= 0.5
      ? "healthy"
      : velocityPerDay >= 0.2
        ? "slow"
        : velocityPerDay > 0
          ? "very_slow"
          : "stalled";

  return Response.json({
    data: {
      journey: {
        id: journey.id,
        name: journey.name,
        targetCompletionDate: journey.targetCompletionDate,
      },
      velocity: {
        windowDays: velocityWindowDays,
        ageDays,
        isCalibrating,
        completedItemsInWindow: totalCompletedRecently,
        // Backwards-compat alias — frontends that still read
        // completedItemsLast60d get the same value. New code paths use
        // completedItemsInWindow.
        completedItemsLast60d: totalCompletedRecently,
        itemsPerDay: Math.round(velocityPerDay * 100) / 100,
        health: velocityHealth,
      },
      backlog: {
        remainingSteps: stepStats.total - stepStats.completed,
        remainingSubtasks: subStats.total - subStats.completed,
        totalRemaining,
      },
      prediction: {
        predictedDaysRemaining,
        predictedCompletionDate:
          predictedCompletion?.toISOString().slice(0, 10) ?? null,
        probabilityOfHittingTarget,
      },
      whatIf: {
        shiftDays,
        shiftedCompletionDate:
          shiftedCompletion?.toISOString().slice(0, 10) ?? null,
        impactDays: shiftDays,
      },
      generatedAt: new Date().toISOString(),
    },
  });
});
