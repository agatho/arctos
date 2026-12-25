import {
  db,
  controlMonitoringRule,
  controlMonitoringResult,
  control,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { createMonitoringRuleSchema } from "@grc/shared";
import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { parseQueryParams } from "@/lib/query-schema";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  selectMonitoringRules,
  toMonitoringRuleDto,
} from "@/lib/control-monitoring";

// [OP-472] /api/v1/controls/monitoring/rules — automated control checks
// (table `control_monitoring_rule`). The worker job
// `control-monitoring-evaluator` runs every active rule at its frequency and
// writes `control_monitoring_result`; this route manages the rules and
// answers with the dashboard the monitoring page renders.

const listQuerySchema = z.object({
  status: z.enum(["active", "paused"]).optional(),
  controlId: z.string().guid().optional(),
});

/** Window of results the error-rate KPI is computed over. */
const ERROR_RATE_WINDOW_DAYS = 30;

// GET /api/v1/controls/monitoring/rules
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listQuerySchema, searchParams);
  if (!q.ok) {
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  }

  const orgWhere = eq(controlMonitoringRule.orgId, ctx.orgId);
  const conditions: SQL[] = [orgWhere];
  if (q.data.status) {
    conditions.push(
      eq(controlMonitoringRule.isActive, q.data.status === "active"),
    );
  }
  if (q.data.controlId) {
    conditions.push(eq(controlMonitoringRule.controlId, q.data.controlId));
  }
  const where = and(...conditions);

  const since = new Date(Date.now() - ERROR_RATE_WINDOW_DAYS * 86_400_000);
  const [rows, [totals], [kpis], [rates]] = await Promise.all([
    selectMonitoringRules(where)
      .orderBy(desc(controlMonitoringRule.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(controlMonitoringRule)
      .where(where),
    db
      .select({
        activeRules: sql<number>`(count(*) FILTER (WHERE ${controlMonitoringRule.isActive}))::int`,
        lastCheckAt: sql<
          string | null
        >`max(${controlMonitoringRule.lastCheckedAt})`,
        maxConsecutiveFailures: sql<number>`coalesce(max(${controlMonitoringRule.consecutiveFailures}), 0)::int`,
      })
      .from(controlMonitoringRule)
      .where(orgWhere),
    db
      .select({
        checks: sql<number>`count(*)::int`,
        failed: sql<number>`(count(*) FILTER (WHERE ${controlMonitoringResult.result} <> 'ok'))::int`,
      })
      .from(controlMonitoringResult)
      .where(
        and(
          eq(controlMonitoringResult.orgId, ctx.orgId),
          gte(controlMonitoringResult.checkedAt, since),
        ),
      ),
  ]);

  const total = totals?.total ?? 0;
  const checks = rates?.checks ?? 0;
  return Response.json({
    data: {
      activeRules: kpis?.activeRules ?? 0,
      lastCheckAt: kpis?.lastCheckAt
        ? new Date(kpis.lastCheckAt).toISOString()
        : null,
      // Share of non-ok checks over the last 30 days (0..1).
      errorRate: checks > 0 ? (rates?.failed ?? 0) / checks : 0,
      maxConsecutiveFailures: kpis?.maxConsecutiveFailures ?? 0,
      rules: rows.map(toMonitoringRuleDto),
    },
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/controls/monitoring/rules
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "control_owner", "ciso");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createMonitoringRuleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
  ]);
  if (refError) return refError;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(controlMonitoringRule)
      .values({
        orgId: ctx.orgId,
        controlId: d.controlId,
        name: d.name,
        description: d.description ?? null,
        ruleType: d.ruleType,
        configuration: d.configuration,
        checkFrequency: d.checkFrequency,
        isActive: d.isActive,
        alertThreshold: d.alertThreshold,
        consecutiveFailures: 0,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
