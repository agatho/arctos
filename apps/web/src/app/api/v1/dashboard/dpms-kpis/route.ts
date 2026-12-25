// DPMS Overhaul: dashboard KPI tiles.

import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth, withReadContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Every column of these queries
// is a `COUNT(...)::int`; the driver therefore returns it as a number. That
// is the whole row shape — naming it as `Record<string, number>` claims
// no more than can be read from the SELECT list.
type KpiRow = Record<string, number>;

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("dpms", ctx.orgId, req.method);
  if (m) return m;

  // [OP-464] dsr has no soft delete and its due date is `deadline`;
  // processor_agreement has neither deleted_at nor review_due_date (it is
  // review_date). Unqualified, the raw-SQL scan could not see these.
  const data = await withReadContext(ctx, async (tx) => {
    const [stats] = (await tx.execute(sql`
      SELECT
        (SELECT COUNT(*) FROM ropa_entry WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL)::int AS ropa_total,
        (SELECT COUNT(*) FROM process_ropa_profile WHERE org_id = ${ctx.orgId} AND is_processing_activity = true)::int AS process_ropa_count,
        (SELECT COUNT(*) FROM dpia WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL)::int AS dpia_total,
        (SELECT COUNT(*) FROM dpia WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL AND status IN ('draft','in_progress','pending_dpo_review'))::int AS dpia_backlog,
        (SELECT COUNT(*) FROM dsr WHERE org_id = ${ctx.orgId} AND status NOT IN ('response_sent','closed','rejected'))::int AS dsr_open,
        (SELECT COUNT(*) FROM dsr WHERE org_id = ${ctx.orgId} AND status NOT IN ('response_sent','closed','rejected') AND deadline < now())::int AS dsr_overdue,
        (SELECT COUNT(*) FROM data_breach WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL AND status NOT IN ('closed'))::int AS breach_active,
        (SELECT COUNT(*) FROM data_breach WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
           AND is_dpa_notification_required = true AND dpa_notified_at IS NULL
           AND detected_at > now() - interval '72 hours')::int AS breach_72h_pending,
        (SELECT COUNT(*) FROM data_breach WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
           AND is_dpa_notification_required = true AND dpa_notified_at IS NULL
           AND detected_at < now() - interval '72 hours')::int AS breach_72h_overdue,
        (SELECT COUNT(*) FROM tia WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL AND next_review_date < now())::int AS tia_overdue,
        (SELECT COUNT(*) FROM processor_agreement WHERE org_id = ${ctx.orgId}
           AND review_date < now() + interval '60 days')::int AS pa_renewals_due
    `)) as unknown as KpiRow[];
    return stats;
  });

  return Response.json({ data });
});
