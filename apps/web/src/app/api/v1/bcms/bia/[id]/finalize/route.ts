// POST /api/v1/bcms/bia/[id]/finalize
//
// Sprint 2.1: BIA finalize endpoint.
// - Hard: gate B2 must be passed (coverage >= 80%)
// - Transition: in_progress -> review (NOT approved; approval is a
//   separate step by the BCM manager)
// - Automatically marks all bia_process_impacts with priorityRanking <= 3
//   as isEssential=true (if not yet set)

import { db, biaAssessment, biaProcessImpact, essentialProcess } from "@grc/db";
import { requireModule } from "@grc/auth";
import { validateBcmsGate2Coverage, type BiaCoverageStats } from "@grc/shared";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { runBiaToAssetCascade } from "@/lib/cascade-runner";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const POST = withErrorHandler(async function POST(
  _req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bcms", ctx.orgId, "POST");
  if (moduleCheck) return moduleCheck;

  const [bia] = await db
    .select()
    .from(biaAssessment)
    .where(and(eq(biaAssessment.id, id), eq(biaAssessment.orgId, ctx.orgId)));
  if (!bia) {
    return Response.json({ error: "BIA not found" }, { status: 404 });
  }
  if (bia.status !== "in_progress") {
    const msg = `BIA status '${bia.status}' — finalize is only possible from 'in_progress'`;
    return Response.json(
      {
        error: msg,
        // [OP-532] The page shows the catalogue sentence of this code.
        detailCode: "status_precondition",
        fieldErrors: { status: [msg] },
      },
      { status: 422 },
    );
  }

  // Coverage stats
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(biaProcessImpact)
    .where(eq(biaProcessImpact.biaAssessmentId, id));

  const [{ scored }] = await db
    .select({ scored: sql<number>`count(*)::int` })
    .from(biaProcessImpact)
    .where(
      and(
        eq(biaProcessImpact.biaAssessmentId, id),
        sql`${biaProcessImpact.mtpdHours} IS NOT NULL`,
        sql`${biaProcessImpact.rtoHours} IS NOT NULL`,
        sql`${biaProcessImpact.rpoHours} IS NOT NULL`,
      ),
    );

  const [{ essential }] = await db
    .select({ essential: sql<number>`count(*)::int` })
    .from(biaProcessImpact)
    .where(
      and(
        eq(biaProcessImpact.biaAssessmentId, id),
        eq(biaProcessImpact.isEssential, true),
      ),
    );

  const coverageStats: BiaCoverageStats = {
    totalProcessImpacts: total ?? 0,
    scoredImpacts: scored ?? 0,
    essentialCount: essential ?? 0,
    minimumEssentialCount: 3,
  };

  const blockers = validateBcmsGate2Coverage(coverageStats);
  const hardBlockers = blockers.filter((b) => b.severity === "error");
  if (hardBlockers.length > 0) {
    return Response.json(
      {
        blocked: true,
        gate: "B2",
        blockers,
      },
      { status: 422 },
    );
  }

  // Auto-essential: all with priorityRanking <= 3 but not yet isEssential
  const autoEssentialImpacts = await db
    .select({ id: biaProcessImpact.id, processId: biaProcessImpact.processId })
    .from(biaProcessImpact)
    .where(
      and(
        eq(biaProcessImpact.biaAssessmentId, id),
        lte(biaProcessImpact.priorityRanking, 3),
        eq(biaProcessImpact.isEssential, false),
        sql`${biaProcessImpact.priorityRanking} IS NOT NULL`,
      ),
    );

  let autoEssentialCount = 0;
  const newEssentialIds = autoEssentialImpacts.map((i) => i.id);

  if (newEssentialIds.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(biaProcessImpact)
        .set({ isEssential: true, updatedAt: new Date() })
        .where(inArray(biaProcessImpact.id, newEssentialIds));
      autoEssentialCount = newEssentialIds.length;
    });
  }

  // Create essential process records (if not yet present)
  const allEssentialImpacts = await db
    .select({
      processId: biaProcessImpact.processId,
      priorityRanking: biaProcessImpact.priorityRanking,
      mtpdHours: biaProcessImpact.mtpdHours,
      rtoHours: biaProcessImpact.rtoHours,
      rpoHours: biaProcessImpact.rpoHours,
    })
    .from(biaProcessImpact)
    .where(
      and(
        eq(biaProcessImpact.biaAssessmentId, id),
        eq(biaProcessImpact.isEssential, true),
      ),
    );

  const existingEssentials = await db
    .select({ processId: essentialProcess.processId })
    .from(essentialProcess)
    .where(eq(essentialProcess.orgId, ctx.orgId));
  const existingProcessSet = new Set(
    existingEssentials.map((e) => e.processId),
  );

  const candidateEssentialProcesses = allEssentialImpacts.filter(
    (i) => !existingProcessSet.has(i.processId),
  );
  // [ARCTOS-FULL-2026-08-31 / Remaining work]
  // `essential_process.mtpd_hours` and `.rto_hours` are NOT NULL, in
  // `bia_process_impact` both are nullable. The insert simply left them
  // out — every /finalize with at least one new essential process aborted
  // with a NOT NULL violation and rolled back the status transition along
  // with it. Impacts without both values cannot yield a valid essential
  // process record; they are skipped and reported in the response instead
  // of being stored with an invented 0.
  const newEssentialProcesses = candidateEssentialProcesses.filter(
    (i) => i.mtpdHours != null && i.rtoHours != null,
  );
  const essentialsSkippedMissingRecoveryTimes =
    candidateEssentialProcesses.length - newEssentialProcesses.length;

  let essentialsCreated = 0;
  if (newEssentialProcesses.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      await tx.insert(essentialProcess).values(
        newEssentialProcesses.map((i) => ({
          orgId: ctx.orgId,
          processId: i.processId,
          biaAssessmentId: id,
          priorityRanking: i.priorityRanking ?? 99,
          mtpdHours: i.mtpdHours as number,
          rtoHours: i.rtoHours as number,
        })),
      );
      essentialsCreated = newEssentialProcesses.length;
    });
  }

  // Transition to 'review' + BIA→asset cascade in the same tx — so that
  // a cascade crash rolls back the status transition. The cascade re-runs
  // on /finalize so that priorityRanking values set later (between /start
  // and /finalize) also end up in asset_classification.
  // #WAVE21-MAR-P2-03.
  const { updated, cascade } = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(biaAssessment)
      .set({
        status: "review",
        updatedAt: new Date(),
      })
      .where(and(eq(biaAssessment.id, id), eq(biaAssessment.orgId, ctx.orgId)))
      .returning();

    const cascadeResult = await runBiaToAssetCascade({
      tx: tx as unknown as typeof db,
      orgId: ctx.orgId,
      biaAssessmentId: id,
      userId: ctx.userId,
      trigger: "finalize",
    });
    return { updated: row, cascade: cascadeResult };
  });

  return Response.json({
    data: {
      biaAssessmentId: updated.id,
      status: updated.status,
      previousStatus: "in_progress",
      autoMarkedEssential: autoEssentialCount,
      essentialProcessesCreated: essentialsCreated,
      // Impacts that are marked as essential but carry no MTPD or RTO —
      // they do not yield a valid essential_process record.
      essentialProcessesSkippedMissingRecoveryTimes:
        essentialsSkippedMissingRecoveryTimes,
      coverageStats,
      cascade,
      blockers, // Warnings if present
      nextSteps: [
        {
          step: "approve",
          label: "BCM-Manager-Approval einholen + Transition nach 'approved'",
        },
        {
          step: "design_continuity_strategies",
          label: "Continuity-Strategies pro essential-process designen",
          endpoint: "/api/v1/bcms/strategies",
        },
      ],
    },
  });
});
