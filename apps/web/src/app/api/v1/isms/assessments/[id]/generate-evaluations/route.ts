// POST /api/v1/isms/assessments/[id]/generate-evaluations
//
// Sprint 1.4: bulk generation of assessment_control_eval from SoA
// entries. For each soa_entry with applicability='applicable' a
// control_eval stub is created (result='not_evaluated').
//
// Option: only for specific controlIds (partial run for late
// capture).
//
// Dedup: UNIQUE per (run, controlId, assetId) -- existing evals
// are not overwritten.

import {
  db,
  assessmentRun,
  assessmentControlEval,
  soaEntry,
  control,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  /** Restriction to specific controlIds */
  controlIds: z.array(z.string().guid()).optional(),
  /** Only include controls with applicability='applicable' (default true) */
  applicableOnly: z.boolean().default(true),
});

const MAX_EVALS_PER_CALL = 5_000;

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

  // Validate the run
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
        error: `Run status '${run.status}' — generating evaluations is only possible for planning/in_progress`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  // Find SoA-based controls: every soa_entry that has a controlId
  // (applicability via soaEntry.applicability). If no controlId is
  // linked, the entry is skipped (not yet mapped to a concrete
  // org control).

  const soaConditions = [
    eq(soaEntry.orgId, ctx.orgId),
    sql`${soaEntry.controlId} IS NOT NULL`,
  ];
  if (bodyData.applicableOnly) {
    soaConditions.push(eq(soaEntry.applicability, "applicable"));
  }

  const soaControls = await db
    .select({ controlId: soaEntry.controlId })
    .from(soaEntry)
    .where(and(...soaConditions));

  let controlIds = soaControls
    .map((s) => s.controlId)
    .filter((id): id is string => id !== null);

  // If the user explicitly selects controlIds, filter by them
  if (bodyData.controlIds && bodyData.controlIds.length > 0) {
    const set = new Set(bodyData.controlIds);
    controlIds = controlIds.filter((id) => set.has(id));
  }

  // Deduplicate
  controlIds = Array.from(new Set(controlIds));

  if (controlIds.length === 0) {
    // Fallback: all controls of the org if the SoA has not mapped a
    // controlId yet
    const orgControls = await db
      .select({ id: control.id })
      .from(control)
      .where(eq(control.orgId, ctx.orgId));
    controlIds = orgControls.map((c) => c.id);
    if (bodyData.controlIds && bodyData.controlIds.length > 0) {
      const set = new Set(bodyData.controlIds);
      controlIds = controlIds.filter((id) => set.has(id));
    }
    if (controlIds.length === 0) {
      return Response.json(
        {
          error: "No controls available",
          detailCode: "no_controls_in_scope",
          hint: "Create controls first and/or map SoA entries to controls.",
        },
        { status: 400 },
      );
    }
  }

  if (controlIds.length > MAX_EVALS_PER_CALL) {
    return Response.json(
      {
        error: `Too many controls (${controlIds.length}). Max ${MAX_EVALS_PER_CALL}.`,
        detailCode: "too_many_items",
        detailParams: { count: controlIds.length, max: MAX_EVALS_PER_CALL },
        hint: "Engere Filter via controlIds.",
      },
      { status: 413 },
    );
  }

  // Load existing control evals in the run
  const existing = await db
    .select({ controlId: assessmentControlEval.controlId })
    .from(assessmentControlEval)
    .where(
      and(
        eq(assessmentControlEval.assessmentRunId, runId),
        eq(assessmentControlEval.orgId, ctx.orgId),
        inArray(assessmentControlEval.controlId, controlIds),
      ),
    );
  const existingSet = new Set(existing.map((e) => e.controlId));

  const toInsert = controlIds.filter((id) => !existingSet.has(id));

  let created = 0;
  if (toInsert.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      const CHUNK = 100;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const chunk = toInsert.slice(i, i + CHUNK);
        await tx.insert(assessmentControlEval).values(
          chunk.map((controlId) => ({
            orgId: ctx.orgId,
            assessmentRunId: runId,
            controlId,
            result: "not_evaluated" as const,
          })),
        );
        created += chunk.length;
      }
    });
  }

  // Update run stats: increment totalEvaluations
  if (created > 0) {
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(assessmentRun)
        .set({
          totalEvaluations: sql`${assessmentRun.totalEvaluations} + ${created}`,
          updatedAt: new Date(),
        })
        .where(
          and(eq(assessmentRun.id, runId), eq(assessmentRun.orgId, ctx.orgId)),
        );
    });
  }

  return Response.json({
    data: {
      assessmentRunId: runId,
      totalControls: controlIds.length,
      created,
      skipped: controlIds.length - toInsert.length,
    },
  });
});
