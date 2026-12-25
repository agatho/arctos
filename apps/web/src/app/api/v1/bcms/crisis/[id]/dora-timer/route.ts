// GET /api/v1/bcms/crisis/[id]/dora-timer
//
// Sprint 2.4: DORA Art. 19 reporting-deadline countdown.
// Returns the current deadline status for the early warning (4h),
// intermediate report (72h) and final report (1 month).

import { db, crisisScenario } from "@grc/db";
import { requireModule } from "@grc/auth";
import { computeDoraDeadlines } from "@grc/shared";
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

  const [crisis] = await db
    .select()
    .from(crisisScenario)
    .where(and(eq(crisisScenario.id, id), eq(crisisScenario.orgId, ctx.orgId)));
  if (!crisis) {
    return Response.json(
      { error: "Crisis scenario not found" },
      { status: 404 },
    );
  }

  if (!crisis.activatedAt) {
    return Response.json({
      data: {
        crisisId: id,
        status: crisis.status,
        activatedAt: null,
        dora: null,
        hint: "Crisis not activated yet — the DORA timer starts on activation.",
      },
    });
  }

  const dora = computeDoraDeadlines(new Date(crisis.activatedAt));

  // Urgency level for the UI colour
  let urgency: "green" | "yellow" | "orange" | "red" = "green";
  if (
    dora.nextDeadlineLabel !== "none" &&
    dora.secondsToNextDeadline !== null
  ) {
    const minutesLeft = dora.secondsToNextDeadline / 60;
    if (dora.finalOverdue || dora.intermediateOverdue) {
      urgency = "red";
    } else if (minutesLeft < 60) {
      urgency = "red";
    } else if (minutesLeft < 240) {
      urgency = "orange";
    } else if (minutesLeft < 1440) {
      urgency = "yellow";
    }
  }

  return Response.json({
    data: {
      crisisId: id,
      status: crisis.status,
      activatedAt: crisis.activatedAt,
      dora: {
        ...dora,
        // ISO date strings for simpler rendering in the frontend
        earlyWarningDueAtIso: dora.earlyWarningDueAt.toISOString(),
        intermediateReportDueAtIso: dora.intermediateReportDueAt.toISOString(),
        finalReportDueAtIso: dora.finalReportDueAt.toISOString(),
      },
      urgency,
    },
  });
});
