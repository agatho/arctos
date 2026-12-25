import {
  db,
  academyCourse,
  academyEnrollment,
  academyCertificate,
} from "@grc/db";
import { eq, and, gte, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { academyDashboardQuerySchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

/**
 * Start of the time window for `timeRange`. The three values of the schema
 * are calendar spans; the calculation is relative to the time of the call.
 */
const TIME_RANGE_START: Record<"month" | "quarter" | "year", () => Date> = {
  month: () => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
  quarter: () => new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
  year: () => new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
};

// GET /api/v1/academy/dashboard
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  // [ARCTOS-FULL-2026-08-31 / Wave 4b-4 · OP-176] The result of the
  // validation was not bound: `timeRange` was validated and thrown away.
  // Anyone choosing "Month" saw the same numbers as for "Year" — and
  // because the schema has `quarter` as its default, the response without
  // a parameter was not what the contract promises either.
  const { timeRange } = academyDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const since = TIME_RANGE_START[timeRange]();

  // The window applies to EVENTS, not to the inventory: `totalCourses`,
  // `mandatoryCourses` and `activeCourses` describe the course catalogue, and
  // "Total courses" does not mean "courses created in this quarter".
  // Windowed are the enrolments (via `created_at`, i.e. the cohort that
  // started in the period) and the certificates issued in this period.
  // `completionRate` thus results from the same cohort.

  const [courseStats] = await db
    .select({
      totalCourses: sql<number>`count(*)::int`,
      mandatoryCourses: sql<number>`count(*) filter (where is_mandatory)::int`,
      activeCourses: sql<number>`count(*) filter (where is_active)::int`,
    })
    .from(academyCourse)
    .where(eq(academyCourse.orgId, ctx.orgId));

  const [enrollmentStats] = await db
    .select({
      totalEnrollments: sql<number>`count(*)::int`,
      completedEnrollments: sql<number>`count(*) filter (where status = 'completed')::int`,
      overdueEnrollments: sql<number>`count(*) filter (where status = 'overdue')::int`,
      inProgressEnrollments: sql<number>`count(*) filter (where status = 'in_progress')::int`,
      avgProgressPct: sql<number>`round(avg(progress_pct))::int`,
    })
    .from(academyEnrollment)
    .where(
      and(
        eq(academyEnrollment.orgId, ctx.orgId),
        gte(academyEnrollment.createdAt, since),
      ),
    );

  const [certStats] = await db
    .select({
      totalCertificates: sql<number>`count(*)::int`,
    })
    .from(academyCertificate)
    .where(
      and(
        eq(academyCertificate.orgId, ctx.orgId),
        gte(academyCertificate.issuedAt, since),
      ),
    );

  const completionRate =
    enrollmentStats.totalEnrollments > 0
      ? Math.round(
          (enrollmentStats.completedEnrollments /
            enrollmentStats.totalEnrollments) *
            100,
        )
      : 0;

  return Response.json({
    data: {
      ...courseStats,
      ...enrollmentStats,
      ...certStats,
      completionRate,
      // The applied window is part of the response: otherwise it cannot be
      // told from outside whether a filter took effect.
      timeRange,
      since: since.toISOString(),
    },
  });
});
