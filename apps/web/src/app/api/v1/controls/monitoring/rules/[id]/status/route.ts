import { db, controlMonitoringRule } from "@grc/db";
import { requireModule } from "@grc/auth";
import { monitoringRuleStatusSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";

// [OP-472] PUT /api/v1/controls/monitoring/rules/:id/status — enable
// (`active`) or pause (`paused`) a rule. A paused rule is skipped by the
// evaluator; re-activating it clears the failure streak so a pause cannot
// trigger a stale alert on the next run.

type IdCtx = { params: Promise<{ id: string }> };

export const PUT = withErrorHandler<IdCtx>(async function PUT(req, { params }) {
  const ctx = await withAuth("admin", "risk_manager", "control_owner", "ciso");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const where = and(
    eq(controlMonitoringRule.id, id),
    eq(controlMonitoringRule.orgId, ctx.orgId),
  );
  const [existing] = await db
    .select({ isActive: controlMonitoringRule.isActive })
    .from(controlMonitoringRule)
    .where(where);
  if (!existing) {
    return Response.json(
      { error: "Monitoring rule not found" },
      { status: 404 },
    );
  }

  const body = monitoringRuleStatusSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const activate = body.data.status === "active";
  if (existing.isActive === activate) {
    return Response.json(
      {
        error: `The rule is already ${body.data.status}`,
        detailCode: "already_processed",
      },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(controlMonitoringRule)
        .set(
          activate
            ? { isActive: true, consecutiveFailures: 0 }
            : { isActive: false },
        )
        .where(where)
        .returning();
      return row;
    },
    {
      actionDetail: activate
        ? "Monitoring rule enabled"
        : "Monitoring rule paused",
    },
  );

  return Response.json({ data: updated });
});
