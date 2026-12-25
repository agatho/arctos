import { db, grcTimeEntry } from "@grc/db";
import { budgetTimeQuerySchema } from "@grc/shared";
import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { withAuth, searchParamsToObject } from "@/lib/api";
import { problem } from "@/lib/api-errors";
import {
  buildDepartmentAnalysis,
  hourlyRates,
} from "@/lib/budget/time-analysis";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/budget/time/department-analysis?from=&to=&area=
//
// [OP-471] Recorded hours per department and GRC area, and what they cost at
// the department's booked hourly rate (lib/budget/time-analysis). It covers
// the whole organisation, so only the budget owners and auditors may read it.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  const parsed = budgetTimeQuerySchema.safeParse(
    searchParamsToObject(new URL(req.url).searchParams),
  );
  if (!parsed.success) {
    return problem.validation({
      requestId: req.headers.get("x-request-id") ?? "",
      instance: req.url,
      errors: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    });
  }
  const q = parsed.data;

  const conditions: SQL[] = [eq(grcTimeEntry.orgId, ctx.orgId)];
  if (q.area) conditions.push(eq(grcTimeEntry.grcArea, q.area));
  if (q.from) conditions.push(gte(grcTimeEntry.date, q.from));
  if (q.to) conditions.push(lte(grcTimeEntry.date, q.to));

  const [rows, rates] = await Promise.all([
    db
      .select({
        department: grcTimeEntry.department,
        grcArea: grcTimeEntry.grcArea,
        hours: sql<string>`sum(${grcTimeEntry.hours})`,
      })
      .from(grcTimeEntry)
      .where(and(...conditions))
      .groupBy(grcTimeEntry.department, grcTimeEntry.grcArea),
    hourlyRates(ctx.orgId),
  ]);

  const data = buildDepartmentAnalysis(
    rows.map((r) => ({
      department: r.department,
      grcArea: r.grcArea,
      hours: Number(r.hours ?? 0),
    })),
    rates,
  );

  return Response.json({ data });
});
