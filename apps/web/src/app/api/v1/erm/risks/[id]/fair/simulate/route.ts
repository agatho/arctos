import { db, fairParameters, fairSimulationResult, risk } from "@grc/db";
import { requireModule } from "@grc/auth";
import { runSimulationSchema, runFAIRMonteCarlo } from "@grc/shared";
import type { FAIRParams } from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { problem, getRequestId } from "@/lib/api-errors";
import { log } from "@/lib/logger";

// POST /api/v1/erm/risks/:id/fair/simulate — Run Monte Carlo simulation
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: riskId } = await params;

  // Verify risk belongs to org
  const [riskRow] = await db
    .select({ id: risk.id })
    .from(risk)
    .where(
      and(
        eq(risk.id, riskId),
        eq(risk.orgId, ctx.orgId),
        isNull(risk.deletedAt),
      ),
    );

  if (!riskRow) {
    return Response.json({ error: "Risk not found" }, { status: 404 });
  }

  // Get FAIR parameters
  const [fairParams] = await db
    .select()
    .from(fairParameters)
    .where(
      and(
        eq(fairParameters.riskId, riskId),
        eq(fairParameters.orgId, ctx.orgId),
      ),
    );

  if (!fairParams) {
    return Response.json(
      {
        error:
          "FAIR parameters not configured for this risk. Set parameters first.",
        detailCode: "fair_parameters_missing",
      },
      { status: 400 },
    );
  }

  // Parse request body for iterations config
  let iterations = 10000;
  try {
    const body = await req.json();
    const parsed = runSimulationSchema.safeParse(body);
    if (parsed.success) {
      iterations = parsed.data.iterations;
    }
  } catch {
    // No body — use defaults
  }

  // Create pending simulation record
  const [simRecord] = await db
    .insert(fairSimulationResult)
    .values({
      riskId,
      orgId: ctx.orgId,
      parametersId: fairParams.id,
      iterations,
      status: "running",
      createdBy: ctx.userId,
    })
    .returning();

  try {
    // Run Monte Carlo simulation
    const simParams: FAIRParams = {
      lefMin: Number(fairParams.lefMin),
      lefMostLikely: Number(fairParams.lefMostLikely),
      lefMax: Number(fairParams.lefMax),
      lmMin: Number(fairParams.lmMin),
      lmMostLikely: Number(fairParams.lmMostLikely),
      lmMax: Number(fairParams.lmMax),
    };

    const result = runFAIRMonteCarlo(simParams, iterations);

    // Update simulation record with results
    const [updated] = await withAuditContext(ctx, async (tx) => {
      return tx
        .update(fairSimulationResult)
        .set({
          status: "completed" as const,
          aleP5: String(result.aleP5),
          aleP25: String(result.aleP25),
          aleP50: String(result.aleP50),
          aleP75: String(result.aleP75),
          aleP95: String(result.aleP95),
          aleMean: String(result.aleMean),
          aleStdDev: String(result.aleStdDev),
          histogram: result.histogram,
          lossExceedance: result.lossExceedance,
          sensitivity: result.sensitivity,
          computedAt: new Date(),
        })
        .where(eq(fairSimulationResult.id, simRecord.id))
        .returning();
    });

    return Response.json({ data: updated });
  } catch (err) {
    // Mark as failed
    const errorMessage = err instanceof Error ? err.message : String(err);
    await db
      .update(fairSimulationResult)
      .set({
        status: "failed" as const,
        errorMessage,
      })
      .where(eq(fairSimulationResult.id, simRecord.id));

    // [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079] This used to say
    // `message: errorMessage`, i.e. the driver text of the `withAuditContext`
    // block directly above. It stays in `fair_simulation_result.
    // error_message` — that is where it belongs, where an operator with
    // org context reads it — and no longer leaves in the response.
    log.error("[erm/fair/simulate] simulation failed", {
      simulationId: simRecord.id,
      riskId,
      error: errorMessage,
    });
    return problem.internal({
      requestId: getRequestId(req),
      instance: req.url,
      detail:
        "The simulation could not be completed and has been recorded as failed. The full error has been logged server-side; include the requestId when reporting.",
    });
  }
});
