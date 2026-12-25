import { db, riskPrediction } from "@grc/db";
import { correlationQuerySchema, type CorrelatedEntity } from "@grc/shared";
import { eq, and, or } from "drizzle-orm";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/predictive-risk/correlations — Correlation analysis
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("erm", ctx.orgId, req.method);
  if (m) return m;

  const url = new URL(req.url);
  const query = correlationQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Invalid query", details: query.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-176] `minCorrelation` cuts every edge below the threshold (the
  // default 0.5 applies to callers that set none). `depth` is the number of
  // hops the route follows through `correlated_entities` when it builds
  // `network`: depth 1 is the direct neighbours of the entity, depth 2 adds
  // the neighbours of those neighbours (read from their own active
  // `risk_prediction` rows), and so on up to 3.
  const { entityType, entityId, minCorrelation, depth } = query.data;

  // Get predictions with correlations for the specified entity
  const predictions = await db
    .select({
      id: riskPrediction.id,
      entityType: riskPrediction.entityType,
      entityId: riskPrediction.entityId,
      correlatedEntities: riskPrediction.correlatedEntities,
      confidence: riskPrediction.confidence,
    })
    .from(riskPrediction)
    .where(
      and(
        eq(riskPrediction.orgId, ctx.orgId),
        eq(riskPrediction.entityType, entityType),
        eq(riskPrediction.entityId, entityId),
        eq(riskPrediction.isActive, true),
      ),
    )
    .limit(50);

  // Breadth-first walk. Every entity appears once, at the hop where it was
  // first reached, with the edge that reached it.
  const key = (e: { entityType: string; entityId: string }) =>
    `${e.entityType}:${e.entityId}`;
  const visited = new Set<string>([key({ entityType, entityId })]);
  const network: NetworkNode[] = [];
  let frontier: NetworkNode[] = [];
  for (const prediction of predictions) {
    for (const edge of atLeast(prediction.correlatedEntities, minCorrelation)) {
      if (visited.has(key(edge))) continue;
      visited.add(key(edge));
      frontier.push({ ...edge, depth: 1, via: { entityType, entityId } });
    }
  }
  network.push(...frontier);

  for (let hop = 2; hop <= depth && frontier.length > 0; hop++) {
    // Only well-formed nodes can be looked up: the JSONB is unchecked, and a
    // malformed id would fail the uuid comparison for the whole query.
    const lookup = frontier
      .filter((n) => ENTITY_TYPES.has(n.entityType) && UUID.test(n.entityId))
      .slice(0, MAX_FRONTIER);
    if (lookup.length === 0) break;
    const rows = await db
      .select({
        entityType: riskPrediction.entityType,
        entityId: riskPrediction.entityId,
        correlatedEntities: riskPrediction.correlatedEntities,
      })
      .from(riskPrediction)
      .where(
        and(
          eq(riskPrediction.orgId, ctx.orgId),
          eq(riskPrediction.isActive, true),
          or(
            ...lookup.map((n) =>
              and(
                eq(riskPrediction.entityType, n.entityType),
                eq(riskPrediction.entityId, n.entityId),
              ),
            ),
          ),
        ),
      )
      .limit(MAX_FRONTIER * 4);
    const next: NetworkNode[] = [];
    for (const row of rows) {
      for (const edge of atLeast(row.correlatedEntities, minCorrelation)) {
        if (visited.has(key(edge))) continue;
        visited.add(key(edge));
        next.push({
          ...edge,
          depth: hop,
          via: { entityType: row.entityType, entityId: row.entityId },
        });
      }
    }
    network.push(...next);
    frontier = next;
  }

  return Response.json({
    data: predictions.map((prediction) => ({
      ...prediction,
      correlatedEntities: atLeast(
        prediction.correlatedEntities,
        minCorrelation,
      ),
    })),
    network,
    depth,
    minCorrelation,
  });
});

interface NetworkNode extends CorrelatedEntity {
  /** Hop at which the entity was first reached (1 = direct neighbour). */
  depth: number;
  /** The entity whose correlation list contained this one. */
  via: { entityType: string; entityId: string };
}

const ENTITY_TYPES = new Set(["risk", "kri", "control", "process"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Upper bound of nodes looked up per hop, so a dense graph stays one query. */
const MAX_FRONTIER = 100;

// `correlated_entities` is a JSONB column of the documented form
// `[{entityType, entityId, correlation}]`. Drizzle cannot type it, so it is
// checked rather than asserted. Entries without a numeric `correlation`
// cannot be shown to reach the threshold and are dropped.
function atLeast(value: unknown, min: number): CorrelatedEntity[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is CorrelatedEntity => {
    if (typeof entry !== "object" || entry === null) return false;
    const e = entry as {
      correlation?: unknown;
      entityType?: unknown;
      entityId?: unknown;
    };
    return (
      typeof e.correlation === "number" &&
      e.correlation >= min &&
      typeof e.entityType === "string" &&
      typeof e.entityId === "string"
    );
  });
}
