import { db, process as processTable, simulationScenario } from "@grc/db";
import { createAbacSimulationScenarioSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// POST /api/v1/processes/:id/simulation/scenarios — Create simulation scenario
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: processId } = await params;
  // This route used the schema of the risk simulations
  // (/api/v1/simulations/scenarios), which requires a simulationType this
  // table does not have and knows none of its columns: a correct request was
  // rejected, and case count, period and resources could never be set.
  const body = createAbacSimulationScenarioSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  // A foreign-key check does not go through row level security: the process
  // must be one of the caller's organisation.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "processId", id: processId, table: processTable },
  ]);
  if (refError) return refError;

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(simulationScenario)
      .values({
        ...body.data,
        processId,
        orgId: ctx.orgId,
        createdBy: ctx.userId,
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
// GET /api/v1/processes/:id/simulation/scenarios — List scenarios for process
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner", "viewer");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: processId } = await params;

  const scenarios = await db
    .select()
    .from(simulationScenario)
    .where(
      and(
        eq(simulationScenario.processId, processId),
        eq(simulationScenario.orgId, ctx.orgId),
      ),
    );

  return Response.json({ data: scenarios });
});
