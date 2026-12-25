// GET /api/v1/processes/:id/step-bia — continuity metrics per step.
//
// [ARCTOS-FULL-2026-08-31 · OP-001] `process_step_bia` (0449) carries MTPD, RTO
// and RPO at **element level**. `bia_process_impact` holds `mtpd_hours` per
// process; §3.10, however, computes the breaking point as the minimum over the
// steps — without the element level there would be nothing to minimise
// (STUFE2-E §1.5). Without this form the table stayed empty and the layers
// `bcm` and `outage` (F6) had no data.
//
// As with RACI, the route returns the steps **with** their metrics, so that
// the form can also show the steps that have nothing attached yet.

import {
  db,
  process,
  processStep,
  processStepBia,
  biaAssessment,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, desc, eq, isNull, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "process_owner",
    "risk_manager",
    "bcm_manager",
    "compliance_officer",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [proc] = await db
    .select({ id: process.id, name: process.name })
    .from(process)
    .where(
      and(
        eq(process.id, id),
        eq(process.orgId, ctx.orgId),
        isNull(process.deletedAt),
      ),
    );
  if (!proc) {
    return Response.json({ error: "Process not found" }, { status: 404 });
  }

  const steps = await db
    .select({
      id: processStep.id,
      bpmnElementId: processStep.bpmnElementId,
      name: processStep.name,
      stepType: processStep.stepType,
      sequenceOrder: processStep.sequenceOrder,
    })
    .from(processStep)
    .where(
      and(
        eq(processStep.processId, id),
        eq(processStep.orgId, ctx.orgId),
        isNull(processStep.deletedAt),
      ),
    )
    .orderBy(asc(processStep.sequenceOrder));

  const stepIds = steps.map((s) => s.id);
  const bia = stepIds.length
    ? await db
        .select({
          processStepId: processStepBia.processStepId,
          criticality: processStepBia.criticality,
          mtpdMinutes: processStepBia.mtpdMinutes,
          rtoMinutes: processStepBia.rtoMinutes,
          rpoMinutes: processStepBia.rpoMinutes,
          workaround: processStepBia.workaround,
          workaroundMaxDurationMinutes:
            processStepBia.workaroundMaxDurationMinutes,
          biaAssessmentId: processStepBia.biaAssessmentId,
          updatedAt: processStepBia.updatedAt,
        })
        .from(processStepBia)
        .where(
          and(
            eq(processStepBia.orgId, ctx.orgId),
            inArray(processStepBia.processStepId, stepIds),
          ),
        )
    : [];
  const byStep = new Map(bia.map((b) => [b.processStepId, b]));

  const assessments = await db
    .select({ id: biaAssessment.id, name: biaAssessment.name })
    .from(biaAssessment)
    .where(eq(biaAssessment.orgId, ctx.orgId))
    .orderBy(desc(biaAssessment.createdAt))
    .limit(100);

  // The breaking point of the process: the minimum MTPD over all steps that
  // carry one (§3.10). Explicitly `null` when no step has a value — a 0
  // would be an assertion here.
  const mtpds = bia
    .map((b) => b.mtpdMinutes)
    .filter((v): v is number => typeof v === "number");

  return Response.json({
    data: steps.map((s) => ({ ...s, bia: byStep.get(s.id) ?? null })),
    meta: {
      processId: proc.id,
      processName: proc.name,
      coveredSteps: bia.length,
      totalSteps: steps.length,
      processMtpdMinutes: mtpds.length ? Math.min(...mtpds) : null,
    },
    options: { assessments },
  });
});
