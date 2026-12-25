import {
  db,
  controlMonitoringRule,
  controlMonitoringResult,
  control,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  monitoringRuleDefinitionSchema,
  updateMonitoringRuleSchema,
} from "@grc/shared";
import { and, desc, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  selectMonitoringRules,
  toMonitoringRuleDto,
} from "@/lib/control-monitoring";

// [OP-472] /api/v1/controls/monitoring/rules/:id — detail (with the latest
// results), edit, delete. Activation goes through /:id/status.

type IdCtx = { params: Promise<{ id: string }> };

const RECENT_RESULTS = 50;

function ruleWhere(orgId: string, id: string) {
  return and(
    eq(controlMonitoringRule.id, id),
    eq(controlMonitoringRule.orgId, orgId),
  );
}

// GET /api/v1/controls/monitoring/rules/:id
export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [row] = await selectMonitoringRules(ruleWhere(ctx.orgId, id));
  if (!row) {
    return Response.json(
      { error: "Monitoring rule not found" },
      { status: 404 },
    );
  }
  const results = await db
    .select({
      id: controlMonitoringResult.id,
      result: controlMonitoringResult.result,
      value: controlMonitoringResult.value,
      expectedValue: controlMonitoringResult.expectedValue,
      deviation: controlMonitoringResult.deviation,
      details: controlMonitoringResult.details,
      checkedAt: controlMonitoringResult.checkedAt,
    })
    .from(controlMonitoringResult)
    .where(
      and(
        eq(controlMonitoringResult.ruleId, id),
        eq(controlMonitoringResult.orgId, ctx.orgId),
      ),
    )
    .orderBy(desc(controlMonitoringResult.checkedAt))
    .limit(RECENT_RESULTS);

  return Response.json({ data: { ...toMonitoringRuleDto(row), results } });
});

// PATCH /api/v1/controls/monitoring/rules/:id
export const PATCH = withErrorHandler<IdCtx>(async function PATCH(
  req,
  { params },
) {
  const ctx = await withAuth("admin", "risk_manager", "control_owner", "ciso");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select()
    .from(controlMonitoringRule)
    .where(ruleWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json(
      { error: "Monitoring rule not found" },
      { status: 404 },
    );
  }

  const body = updateMonitoringRuleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  // The configuration is only meaningful for its rule type: validate the
  // pair, using the stored type when only the configuration changes.
  let definition: { ruleType: string; configuration: unknown } | null = null;
  if (d.configuration !== undefined) {
    const def = monitoringRuleDefinitionSchema.safeParse({
      ruleType: d.ruleType ?? existing.ruleType,
      configuration: d.configuration,
    });
    if (!def.success) {
      return Response.json(
        { error: "Validation failed", details: def.error.flatten() },
        { status: 422 },
      );
    }
    definition = def.data;
  }

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
  ]);
  if (refError) return refError;

  // A changed definition invalidates the failure streak of the old one.
  const resetsStreak = definition !== null || d.controlId !== undefined;

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(controlMonitoringRule)
      .set({
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.controlId !== undefined ? { controlId: d.controlId } : {}),
        ...(d.checkFrequency !== undefined
          ? { checkFrequency: d.checkFrequency }
          : {}),
        ...(d.alertThreshold !== undefined
          ? { alertThreshold: d.alertThreshold }
          : {}),
        ...(definition
          ? {
              ruleType: definition.ruleType,
              configuration: definition.configuration,
            }
          : {}),
        ...(resetsStreak
          ? { consecutiveFailures: 0, lastResult: null, lastCheckedAt: null }
          : {}),
      })
      .where(ruleWhere(ctx.orgId, id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/controls/monitoring/rules/:id — results go with the rule
// (ON DELETE CASCADE); both deletions are in the audit log.
export const DELETE = withErrorHandler<IdCtx>(async function DELETE(
  req,
  { params },
) {
  const ctx = await withAuth("admin", "risk_manager", "control_owner", "ciso");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) => {
    const rows = await tx
      .delete(controlMonitoringRule)
      .where(ruleWhere(ctx.orgId, id))
      .returning({ id: controlMonitoringRule.id });
    return rows[0];
  });
  if (!deleted) {
    return Response.json(
      { error: "Monitoring rule not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: { id, deleted: true } });
});
