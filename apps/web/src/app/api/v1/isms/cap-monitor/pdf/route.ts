// GET /api/v1/isms/cap-monitor/pdf

import {
  db,
  ismsNonconformity,
  ismsCorrectiveAction,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, not, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildCapMonitorHtml } from "@/lib/reports/deadline-monitors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const DAY_MS = 24 * 60 * 60 * 1000;

type EscalationLevel = "none" | "approaching" | "overdue" | "critical_overdue";

function classify(
  dueDate: Date | null,
  now: Date,
): {
  level: EscalationLevel;
  daysUntilDeadline: number | null;
  daysOverdue: number | null;
} {
  if (!dueDate)
    return { level: "none", daysUntilDeadline: null, daysOverdue: null };
  const diffDays = Math.round((dueDate.getTime() - now.getTime()) / DAY_MS);
  if (diffDays > 7)
    return { level: "none", daysUntilDeadline: diffDays, daysOverdue: null };
  if (diffDays >= 0)
    return {
      level: "approaching",
      daysUntilDeadline: diffDays,
      daysOverdue: null,
    };
  const overdue = -diffDays;
  return {
    level: overdue > 30 ? "critical_overdue" : "overdue",
    daysUntilDeadline: 0,
    daysOverdue: overdue,
  };
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));

  const now = new Date();

  const ncRows = await db
    .select()
    .from(ismsNonconformity)
    .where(
      and(
        eq(ismsNonconformity.orgId, ctx.orgId),
        not(inArray(ismsNonconformity.status, ["closed"])),
      ),
    );

  const caRows = await db
    .select()
    .from(ismsCorrectiveAction)
    .where(eq(ismsCorrectiveAction.orgId, ctx.orgId));
  const caOpen = caRows.filter((r) => !r.completedAt && r.status !== "closed");

  const ncEnriched = ncRows.map((r) => ({
    r,
    c: classify(r.dueDate ? new Date(r.dueDate) : null, now),
  }));
  const caEnriched = caOpen.map((r) => ({
    r,
    c: classify(r.dueDate ? new Date(r.dueDate) : null, now),
  }));

  const summary = {
    ncTotal: ncEnriched.length,
    ncOverdue: ncEnriched.filter((e) =>
      ["overdue", "critical_overdue"].includes(e.c.level),
    ).length,
    ncCriticalOverdue: ncEnriched.filter(
      (e) => e.c.level === "critical_overdue",
    ).length,
    caTotal: caEnriched.length,
    caOverdue: caEnriched.filter((e) =>
      ["overdue", "critical_overdue"].includes(e.c.level),
    ).length,
    caCriticalOverdue: caEnriched.filter(
      (e) => e.c.level === "critical_overdue",
    ).length,
  };

  const sortFn = (
    a: { c: { level: EscalationLevel; daysOverdue: number | null } },
    b: { c: { level: EscalationLevel; daysOverdue: number | null } },
  ) => {
    const order: Record<string, number> = {
      critical_overdue: 0,
      overdue: 1,
      approaching: 2,
      none: 3,
    };
    const cmp = order[a.c.level] - order[b.c.level];
    if (cmp !== 0) return cmp;
    return (b.c.daysOverdue ?? 0) - (a.c.daysOverdue ?? 0);
  };
  ncEnriched.sort(sortFn);
  caEnriched.sort(sortFn);

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const html = buildCapMonitorHtml({
    timeZone,
    orgName: org?.name ?? "",
    nonconformities: ncEnriched.map(({ r, c }) => ({
      code: r.ncCode,
      title: r.title,
      severity: r.severity,
      status: r.status,
      isoClause: r.isoClause,
      dueDate: r.dueDate ?? null,
      level: c.level,
      daysOverdue: c.daysOverdue,
      daysUntilDeadline: c.daysUntilDeadline,
    })),
    correctiveActions: caEnriched.map(({ r, c }) => ({
      title: r.title,
      actionType: r.actionType,
      status: r.status,
      dueDate: r.dueDate ?? null,
      level: c.level,
      daysOverdue: c.daysOverdue,
      daysUntilDeadline: c.daysUntilDeadline,
    })),
    summary,
    locale,
    generatedAt: now,
  });

  return renderHtmlToPdfResponse(
    html,
    `ISMS-CAP-Monitor-${now.toISOString().slice(0, 10)}`,
    locale,
    timeZone,
  );
});
