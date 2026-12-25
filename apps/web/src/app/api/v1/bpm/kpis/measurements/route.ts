import { db, processKpiDefinition, processKpiMeasurement } from "@grc/db";
import { createKpiMeasurementSchema, computeKpiStatus } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/bpm/kpis/measurements — record a KPI measurement
//
// [OP-373] Nothing could write process_kpi_measurement: KPI definitions had
// a route, measurements none, so kpi-threshold-alert had nothing to read and
// no KPI ever showed a value. The status (green/yellow/red) is computed here
// from the definition's thresholds with computeKpiStatus, never taken from
// the client, and the definition's target is recorded with the measurement.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createKpiMeasurementSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (body.data.periodEnd < body.data.periodStart) {
    return Response.json(
      { error: "periodEnd must not be before periodStart" },
      { status: 422 },
    );
  }

  const [def] = await db
    .select({
      metricType: processKpiDefinition.metricType,
      targetValue: processKpiDefinition.targetValue,
      thresholdGreen: processKpiDefinition.thresholdGreen,
      thresholdYellow: processKpiDefinition.thresholdYellow,
    })
    .from(processKpiDefinition)
    .where(
      and(
        eq(processKpiDefinition.id, body.data.kpiDefinitionId),
        eq(processKpiDefinition.orgId, ctx.orgId),
      ),
    );
  if (!def) {
    return Response.json({ error: "KPI not found" }, { status: 404 });
  }

  const status = computeKpiStatus(
    def.metricType,
    body.data.actualValue,
    Number(def.thresholdGreen),
    Number(def.thresholdYellow),
  );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(processKpiMeasurement)
      .values({
        kpiDefinitionId: body.data.kpiDefinitionId,
        orgId: ctx.orgId,
        periodStart: body.data.periodStart,
        periodEnd: body.data.periodEnd,
        actualValue: String(body.data.actualValue),
        targetValue: def.targetValue,
        status,
        dataSourceDetail: body.data.dataSourceDetail,
        measuredBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
