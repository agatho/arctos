import { randomBytes } from "node:crypto";
import { db, auditSample } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  canTransitionAuditSample,
  drawAuditSampleSchema,
  drawSample,
  SAMPLE_SELECTION_ALGORITHM,
  SampleSizeError,
  type SampleSelectionMethod,
  type SelectedSampleItem,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { readSampleResults } from "@/lib/audit-samples";

// [OP-472] POST /api/v1/audit/samples/:id/draw — select the sample items.
//
// Random, systematic, stratified and monetary-unit selection run on a seeded
// PRNG. The seed (given, or generated here) and the algorithm name are
// stored with the sample: re-running `drawSample` with them yields exactly
// the same items, which is what makes the selection reviewable.
// Judgmental samples take the positions the auditor chose.
//
// planned -> in_progress.

type IdCtx = { params: Promise<{ id: string }> };

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const where = and(eq(auditSample.id, id), eq(auditSample.orgId, ctx.orgId));
  const [existing] = await db.select().from(auditSample).where(where);
  if (!existing) {
    return Response.json({ error: "Audit sample not found" }, { status: 404 });
  }
  if (!canTransitionAuditSample(existing.status, "in_progress")) {
    return Response.json(
      {
        error: `Items can only be drawn for a planned sample (status is '${existing.status}')`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }

  const body = drawAuditSampleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { population, selectedPositions } = body.data;
  const N = existing.populationSize;
  const n = existing.sampleSize;

  if (population && population.length !== N) {
    return Response.json(
      {
        error: `The population listing has ${population.length} entries; the sample was planned for ${N}`,
        detailCode: "sample_population_mismatch",
        detailParams: { actual: population.length, planned: N },
      },
      { status: 422 },
    );
  }

  let items: SelectedSampleItem[];
  let seed: string | null = null;
  if (existing.sampleMethod === "judgmental") {
    if (!selectedPositions) {
      return Response.json(
        {
          error: "A judgmental sample needs selectedPositions",
          detailCode: "sample_positions_required",
        },
        { status: 422 },
      );
    }
    const unique = [...new Set(selectedPositions)].sort((a, b) => a - b);
    if (unique.length !== n || unique.some((p) => p > N)) {
      return Response.json(
        {
          error: `Select exactly ${n} distinct positions between 1 and ${N}`,
          detailCode: "sample_positions_invalid",
          detailParams: { count: n, max: N },
        },
        { status: 422 },
      );
    }
    items = unique.map((position) => {
      const item = population?.[position - 1];
      return {
        position,
        ref: item?.ref ?? String(position),
        ...(item?.amount !== undefined ? { amount: item.amount } : {}),
        ...(item?.stratum !== undefined ? { stratum: item.stratum } : {}),
      };
    });
  } else {
    if (selectedPositions) {
      return Response.json(
        { error: "selectedPositions is only accepted for judgmental samples" },
        { status: 422 },
      );
    }
    seed = body.data.seed ?? randomBytes(16).toString("hex");
    try {
      items = drawSample({
        method: existing.sampleMethod as SampleSelectionMethod,
        populationSize: N,
        sampleSize: n,
        seed,
        population,
      });
    } catch (err) {
      if (err instanceof SampleSizeError) {
        return Response.json({ error: err.message }, { status: 422 });
      }
      throw err;
    }
  }

  const now = new Date();
  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(auditSample)
        .set({
          sampleItems: items,
          status: "in_progress",
          sampledAt: now,
          sampledBy: ctx.userId,
          results: {
            ...readSampleResults(existing.results),
            selection: {
              seed,
              algorithm:
                existing.sampleMethod === "judgmental"
                  ? "judgmental"
                  : SAMPLE_SELECTION_ALGORITHM,
              method: existing.sampleMethod,
              drawnAt: now.toISOString(),
            },
            testResults: {},
          },
        })
        .where(and(where, eq(auditSample.status, "planned")))
        .returning();
      return row;
    },
    { actionDetail: `Sample drawn (${items.length} items)` },
  );
  if (!updated) {
    return Response.json(
      {
        error: "The sample changed while it was being drawn; reload it",
        detailCode: "concurrent_change",
      },
      { status: 409 },
    );
  }

  return Response.json({ data: updated });
});
