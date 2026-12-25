import {
  db,
  simulationParameter,
  simulationRun,
  scenarioEngineScenario,
} from "@grc/db";
import { eq, and, sql, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { monteCarloInput, startSimulationRunSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const url = new URL(req.url);
  const scenarioId = url.searchParams.get("scenarioId");
  if (!scenarioId)
    return Response.json({ error: "scenarioId is required" }, { status: 400 });

  const rows = await db
    .select()
    .from(simulationRun)
    .where(
      and(
        eq(simulationRun.scenarioId, scenarioId),
        eq(simulationRun.orgId, ctx.orgId),
      ),
    )
    .orderBy(desc(simulationRun.createdAt));

  return Response.json({ data: rows });
});
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const body = startSimulationRunSchema.parse(await req.json());

  // [OP-405] The scenario must be one of the organisation (the run used to
  // reference any id, and the foreign key pointed at another table), and it
  // must be computable: only monte_carlo scenarios with valid "frequency"
  // and "impact" parameters have a model. Anything else used to be queued
  // and could only fail.
  const [scenario] = await db
    .select({
      id: scenarioEngineScenario.id,
      simulationType: scenarioEngineScenario.simulationType,
    })
    .from(scenarioEngineScenario)
    .where(
      and(
        eq(scenarioEngineScenario.id, body.scenarioId),
        eq(scenarioEngineScenario.orgId, ctx.orgId),
      ),
    );
  if (!scenario) {
    return Response.json({ error: "Scenario not found" }, { status: 404 });
  }
  if (scenario.simulationType !== "monte_carlo") {
    return Response.json(
      {
        error: `Simulation type "${scenario.simulationType}" has no model; only monte_carlo scenarios can be run`,
      },
      { status: 422 },
    );
  }
  const params = await db
    .select()
    .from(simulationParameter)
    .where(
      and(
        eq(simulationParameter.scenarioId, scenario.id),
        eq(simulationParameter.orgId, ctx.orgId),
      ),
    );
  const input = monteCarloInput(params);
  if (typeof input === "string") {
    return Response.json(
      { error: `The scenario cannot be simulated: ${input}` },
      { status: 422 },
    );
  }

  // Get run number
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(simulationRun)
    .where(eq(simulationRun.scenarioId, body.scenarioId));

  const result = await withAuditContext(ctx, async (tx) => {
    // Update scenario status
    await tx
      .update(scenarioEngineScenario)
      .set({ status: "running", updatedAt: new Date() })
      .where(eq(scenarioEngineScenario.id, body.scenarioId));

    const [created] = await tx
      .insert(simulationRun)
      .values({
        orgId: ctx.orgId,
        scenarioId: body.scenarioId,
        runNumber: count + 1,
        iterations: body.iterations,
        confidenceLevel: String(body.confidenceLevel),
        executedBy: ctx.userId,
        status: "running",
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
