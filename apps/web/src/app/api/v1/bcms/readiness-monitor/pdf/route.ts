// GET /api/v1/bcms/readiness-monitor/pdf

import { db, crisisScenario, bcp, bcExercise, organization } from "@grc/db";
import { requireModule } from "@grc/auth";
import { computeDoraDeadlines } from "@grc/shared";
import { and, eq, isNull, gte } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildBcmsReadinessMonitorHtml } from "@/lib/reports/deadline-monitors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const DAY_MS = 24 * 60 * 60 * 1000;

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bcms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));

  const now = new Date();
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const yearStartIso = yearStart.toISOString().slice(0, 10);

  const crises = await db
    .select()
    .from(crisisScenario)
    .where(eq(crisisScenario.orgId, ctx.orgId));

  const activeCrises = crises
    .filter((c) => c.status === "activated")
    .map((c) => {
      const classifiedAt = c.activatedAt ? new Date(c.activatedAt) : now;
      const dora = computeDoraDeadlines(classifiedAt, now);
      return { c, dora, classifiedAt };
    });

  const bcps = await db
    .select()
    .from(bcp)
    .where(and(eq(bcp.orgId, ctx.orgId), isNull(bcp.deletedAt)));

  const bcpIssues = bcps
    .filter((b) => b.status === "published" || b.status === "approved")
    .map((b) => {
      const nextReview = b.nextReviewDate ? new Date(b.nextReviewDate) : null;
      const reviewOverdueDays = nextReview
        ? Math.floor((now.getTime() - nextReview.getTime()) / DAY_MS)
        : null;
      const lastTested = b.lastTestedDate ? new Date(b.lastTestedDate) : null;
      const testAgeDays = lastTested
        ? Math.floor((now.getTime() - lastTested.getTime()) / DAY_MS)
        : null;
      const reviewOverdue = reviewOverdueDays !== null && reviewOverdueDays > 0;
      const untested = lastTested === null;
      const testStale = testAgeDays !== null && testAgeDays > 365;
      return {
        b,
        reviewOverdueDays,
        testAgeDays,
        reviewOverdue,
        untested,
        testStale,
        hasIssue: reviewOverdue || untested || testStale,
      };
    })
    .filter((x) => x.hasIssue);

  const exercisesYtd = await db
    .select({ id: bcExercise.id })
    .from(bcExercise)
    .where(
      and(
        eq(bcExercise.orgId, ctx.orgId),
        eq(bcExercise.status, "completed"),
        gte(bcExercise.actualDate, yearStartIso),
      ),
    );

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const html = buildBcmsReadinessMonitorHtml({
    timeZone,
    orgName: org?.name ?? "",
    crises: activeCrises.map(({ c, dora }) => ({
      name: c.name,
      severity: c.severity,
      activatedAt: c.activatedAt ? new Date(c.activatedAt) : null,
      earlyWarningDueAt: dora.earlyWarningDueAt,
      earlyWarningOverdue: dora.earlyWarningOverdue,
      intermediateReportDueAt: dora.intermediateReportDueAt,
      intermediateOverdue: dora.intermediateOverdue,
      finalReportDueAt: dora.finalReportDueAt,
      finalOverdue: dora.finalOverdue,
      nextDeadlineLabel: dora.nextDeadlineLabel,
    })),
    bcpIssues: bcpIssues.map((x) => ({
      title: x.b.title,
      status: x.b.status,
      nextReviewDate: x.b.nextReviewDate ?? null,
      lastTestedDate: x.b.lastTestedDate ?? null,
      reviewOverdue: x.reviewOverdue,
      reviewOverdueDays: x.reviewOverdueDays,
      untested: x.untested,
      testStale: x.testStale,
      testAgeDays: x.testAgeDays,
    })),
    bcpCount: bcps.length,
    exercisesYtd: exercisesYtd.length,
    locale,
    generatedAt: now,
  });

  return renderHtmlToPdfResponse(
    html,
    `BCMS-Readiness-Monitor-${now.toISOString().slice(0, 10)}`,
    locale,
    timeZone,
  );
});
