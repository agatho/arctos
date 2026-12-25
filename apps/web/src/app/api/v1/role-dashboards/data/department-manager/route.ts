import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { departmentManagerDashboardQuerySchema } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";

/** Days per `timeRange`, as in the auditor view. */
const TIME_RANGE_DAYS: Record<"month" | "quarter" | "year", number> = {
  month: 30,
  quarter: 90,
  year: 365,
};

// GET /api/v1/role-dashboards/data/department-manager — Department Manager View
async function GET__ctx(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  // [OP-176] The view is the caller's own work list: every block filters on
  // `assignee_id` / `owner_id = ctx.userId`.
  //
  // `departmentId` was removed from the schema. No table read here has a
  // department key: `task` has no department column, `risk.department` and
  // `control.department` are free-text names, and the one keyed unit table
  // (`eam_org_unit`) hangs only off `eam_business_context` and
  // `process_lane`. A department view is product work, not a filter.
  //
  // `timeRange` bounds the only flow figure of the view, the tasks completed
  // in the window (by `completed_at`, falling back to `updated_at` for rows
  // marked done without a completion stamp). The other figures are stock
  // figures (what is open, overdue or owned now); a window over their
  // `created_at` would hide an old item that is still open. Without
  // `timeRange` the completed figure counts every completed task.
  const { timeRange } = departmentManagerDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const completedWindow = timeRange
    ? sql`AND coalesce(completed_at, updated_at) > now() - make_interval(days => ${TIME_RANGE_DAYS[timeRange]})`
    : sql``;

  // Tasks assigned to the current user
  const [taskSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_tasks,
      count(*) FILTER (WHERE status = 'open')::int as open_tasks,
      count(*) FILTER (WHERE status = 'overdue' OR (due_date < now() AND status NOT IN ('done', 'cancelled')))::int as overdue_tasks,
      count(*) FILTER (WHERE status = 'done' ${completedWindow})::int as completed_tasks
    FROM task WHERE org_id = ${ctx.orgId} AND assignee_id = ${ctx.userId}
  `);

  // Risks owned by user
  const [riskSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_risks,
      count(*) FILTER (WHERE risk_score_residual >= 15)::int as high_priority_risks
    FROM risk WHERE org_id = ${ctx.orgId} AND owner_id = ${ctx.userId} AND deleted_at IS NULL
  `);

  // Controls owned
  const [controlSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_controls,
      count(*) FILTER (WHERE status = 'effective')::int as effective
    FROM control WHERE org_id = ${ctx.orgId} AND owner_id = ${ctx.userId} AND deleted_at IS NULL
  `);

  return Response.json({
    data: {
      tasks: taskSummary,
      risks: riskSummary,
      controls: controlSummary,
      timeRange: timeRange ?? null,
      generatedAt: new Date().toISOString(),
    },
  });
}

// #SEC-F01b-RUN: wrap handlers so the request-scoped RLS context frame
// (opened by withErrorHandler, mutated by withAuth) is present around the bare
// db.* reads above — otherwise they run context-less under grc_app and RLS
// filters/faults. Also converts prior empty-body 500s to structured problem+json.
export const GET = withErrorHandler(GET__ctx);
