import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const querySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

interface AllocationRow {
  auditor_id: string;
  allocation_id: string;
  audit_id: string;
  audit_title: string;
  audit_status: string;
  role: string;
  planned_hours: string;
  actual_hours: string;
  start_date: string | null;
  end_date: string | null;
}

interface AuditorRow {
  id: string;
  user_id: string;
  name: string | null;
  email: string;
  seniority: string;
  team: string | null;
  available_hours_year: number;
  logged_hours: string;
}

// GET /api/v1/audit-mgmt/resource-planning?year=YYYY
//
// [OP-375] Capacity of the internal audit function for one year (default:
// the current one). Per auditor profile: available hours, hours planned on
// audits that start in the year, hours logged in the year (time entries),
// and the allocations behind them. An allocation belongs to the year of its
// own start date, else of its audit's planned start; one with neither is
// listed as unscheduled and not counted, rather than guessed into a year.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const query = querySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }
  const year = query.data.year ?? new Date().getUTCFullYear();

  const auditors = (await db.execute(sql`
    SELECT p.id, p.user_id, u.name, u.email, p.seniority, p.team,
           p.available_hours_year,
           COALESCE((SELECT sum(te.hours) FROM audit_time_entry te
                      WHERE te.auditor_id = p.id
                        AND extract(year FROM te.work_date) = ${year}), 0) AS logged_hours
      FROM auditor_profile p
      JOIN "user" u ON u.id = p.user_id
     WHERE p.org_id = ${ctx.orgId}
     ORDER BY u.name
  `)) as unknown as AuditorRow[];

  const allocations = (await db.execute(sql`
    SELECT ara.auditor_id, ara.id AS allocation_id, a.id AS audit_id,
           a.title AS audit_title, a.status::text AS audit_status, ara.role,
           ara.planned_hours, COALESCE(ara.actual_hours, 0) AS actual_hours,
           COALESCE(ara.start_date, a.planned_start)::text AS start_date,
           COALESCE(ara.end_date, a.planned_end)::text AS end_date
      FROM audit_resource_allocation ara
      JOIN audit a ON a.id = ara.audit_id
     WHERE ara.org_id = ${ctx.orgId}
       AND a.deleted_at IS NULL
       AND (COALESCE(ara.start_date, a.planned_start) IS NULL
            OR extract(year FROM COALESCE(ara.start_date, a.planned_start)) = ${year})
     ORDER BY COALESCE(ara.start_date, a.planned_start) NULLS LAST, a.title
  `)) as unknown as AllocationRow[];

  const data = auditors.map((p) => {
    const own = allocations.filter((a) => a.auditor_id === p.id);
    const scheduled = own.filter((a) => a.start_date !== null);
    const plannedHours = scheduled.reduce(
      (n, a) => n + Number(a.planned_hours),
      0,
    );
    return {
      auditorId: p.id,
      userId: p.user_id,
      name: p.name ?? p.email,
      seniority: p.seniority,
      team: p.team,
      availableHours: p.available_hours_year,
      plannedHours,
      loggedHours: Number(p.logged_hours),
      utilisation:
        p.available_hours_year > 0
          ? Math.round((plannedHours / p.available_hours_year) * 100)
          : null,
      allocations: own.map((a) => ({
        id: a.allocation_id,
        auditId: a.audit_id,
        auditTitle: a.audit_title,
        auditStatus: a.audit_status,
        role: a.role,
        plannedHours: Number(a.planned_hours),
        actualHours: Number(a.actual_hours),
        startDate: a.start_date,
        endDate: a.end_date,
        unscheduled: a.start_date === null,
      })),
    };
  });

  return Response.json({ data, year });
});
