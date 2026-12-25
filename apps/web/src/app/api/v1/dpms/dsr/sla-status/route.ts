// DPMS Overhaul: DSR SLA status (Art. 12(3) — 30 days).

import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth, withReadContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Row shape named from the
// SELECT list instead of `any`.
type DsrSlaRow = {
  sla_status: "closed" | "overdue" | "due_soon" | "on_track";
  days_remaining: number | null;
  [column: string]: unknown;
};

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("dpms", ctx.orgId, req.method);
  if (m) return m;

  const data = await withReadContext(ctx, async (tx) => {
    // [OP-462] dsr stores the type in request_type and the statutory due date
    // in deadline; the response keeps the dsr_type/due_date field names. dsr
    // has no soft delete, so the deleted_at filter is gone.
    return tx.execute(sql`
      SELECT
        d.id,
        d.request_type AS dsr_type,
        d.status,
        d.received_at,
        d.deadline AS due_date,
        EXTRACT(DAY FROM (d.deadline - now()))::int AS days_remaining,
        CASE
          WHEN d.status IN ('response_sent', 'closed', 'rejected') THEN 'closed'
          WHEN d.deadline < now() THEN 'overdue'
          WHEN d.deadline < now() + interval '7 days' THEN 'due_soon'
          ELSE 'on_track'
        END AS sla_status
      FROM dsr d
      WHERE d.org_id = ${ctx.orgId}
        AND d.status NOT IN ('response_sent', 'closed', 'rejected')
      ORDER BY d.deadline ASC
      LIMIT 100
    `);
  });

  const rows = data as unknown as DsrSlaRow[];
  const overdue = rows.filter((r) => r.sla_status === "overdue").length;
  const dueSoon = rows.filter((r) => r.sla_status === "due_soon").length;

  return Response.json({
    data: {
      requests: data,
      summary: { total: rows.length, overdue, dueSoon },
    },
  });
});
