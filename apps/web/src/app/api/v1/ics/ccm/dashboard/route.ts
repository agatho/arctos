import { db, ccmConnector, ccmEvidence, control } from "@grc/db";
import { requireModule } from "@grc/auth";
import { summarizeCcmDashboard } from "@grc/shared";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-472] GET /api/v1/ics/ccm/dashboard — continuous control monitoring at
// a glance: the latest CCM result per monitored control, its trend against
// the previous 30 days, evidence freshness against the connector schedule,
// controls an active connector targets without any evidence yet, and the
// health of the connectors themselves. The aggregation rules live in
// `summarizeCcmDashboard` (@grc/shared).

const TREND_WINDOW_DAYS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Upper bound of window rows; the trend needs averages, not every row. */
const MAX_HISTORY_ROWS = 20_000;

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const now = new Date();
  const since = new Date(now.getTime() - TREND_WINDOW_DAYS * 86_400_000);
  const orgEvidence = eq(ccmEvidence.orgId, ctx.orgId);

  const [latest, history, connectors] = await Promise.all([
    db
      .selectDistinctOn([ccmEvidence.controlId], {
        controlId: ccmEvidence.controlId,
        connectorId: ccmEvidence.connectorId,
        evaluationResult: ccmEvidence.evaluationResult,
        score: ccmEvidence.score,
        collectedAt: ccmEvidence.collectedAt,
      })
      .from(ccmEvidence)
      .where(orgEvidence)
      .orderBy(ccmEvidence.controlId, desc(ccmEvidence.collectedAt)),
    db
      .select({
        controlId: ccmEvidence.controlId,
        score: ccmEvidence.score,
        collectedAt: ccmEvidence.collectedAt,
      })
      .from(ccmEvidence)
      .where(and(orgEvidence, gte(ccmEvidence.collectedAt, since)))
      .orderBy(desc(ccmEvidence.collectedAt))
      .limit(MAX_HISTORY_ROWS),
    db
      .select({
        id: ccmConnector.id,
        isActive: ccmConnector.isActive,
        schedule: ccmConnector.schedule,
        lastRunAt: ccmConnector.lastRunAt,
        lastRunStatus: ccmConnector.lastRunStatus,
        targetControlIds: ccmConnector.targetControlIds,
      })
      .from(ccmConnector)
      .where(eq(ccmConnector.orgId, ctx.orgId)),
  ]);

  // Titles for every control on the board — with evidence or targeted.
  const ids = new Set(latest.map((r) => r.controlId));
  for (const c of connectors) {
    if (!c.isActive || !Array.isArray(c.targetControlIds)) continue;
    for (const id of c.targetControlIds) {
      // jsonb, validated on write — still never cast a non-uuid in SQL.
      if (typeof id === "string" && UUID.test(id)) ids.add(id);
    }
  }
  const titles =
    ids.size === 0
      ? []
      : await db
          .select({ id: control.id, title: control.title })
          .from(control)
          .where(
            and(
              eq(control.orgId, ctx.orgId),
              inArray(control.id, [...ids]),
              isNull(control.deletedAt),
            ),
          );

  const data = summarizeCcmDashboard({
    latest,
    history,
    connectors,
    controlTitles: new Map(titles.map((t) => [t.id, t.title])),
    now,
  });

  return Response.json({ data });
});
