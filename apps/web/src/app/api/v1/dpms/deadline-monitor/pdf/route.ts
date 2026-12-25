// GET /api/v1/dpms/deadline-monitor/pdf

import { db, dsr, dataBreach, organization } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildDpmsDeadlineMonitorHtml } from "@/lib/reports/deadline-monitors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type EscalationLevel = "none" | "approaching" | "overdue" | "critical_overdue";

function classify(
  deadlineAt: Date | null,
  closedAt: Date | null,
  now: Date,
): {
  level: EscalationLevel;
  hoursUntilDeadline: number | null;
  hoursOverdue: number | null;
  isClosed: boolean;
} {
  if (closedAt)
    return {
      level: "none",
      hoursUntilDeadline: null,
      hoursOverdue: null,
      isClosed: true,
    };
  if (!deadlineAt)
    return {
      level: "none",
      hoursUntilDeadline: null,
      hoursOverdue: null,
      isClosed: false,
    };
  const h = (deadlineAt.getTime() - now.getTime()) / (1000 * 60 * 60);
  if (h > 24)
    return {
      level: "none",
      hoursUntilDeadline: Math.round(h),
      hoursOverdue: null,
      isClosed: false,
    };
  if (h > 0)
    return {
      level: "approaching",
      hoursUntilDeadline: Math.round(h),
      hoursOverdue: null,
      isClosed: false,
    };
  const overdue = Math.round(-h);
  return {
    level: overdue > 48 ? "critical_overdue" : "overdue",
    hoursUntilDeadline: 0,
    hoursOverdue: overdue,
    isClosed: false,
  };
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));

  const now = new Date();

  const dsrRows = await db.select().from(dsr).where(eq(dsr.orgId, ctx.orgId));
  const breachRows = await db
    .select()
    .from(dataBreach)
    .where(and(eq(dataBreach.orgId, ctx.orgId), isNull(dataBreach.deletedAt)));

  type Item = {
    kind: "dsr" | "breach";
    requestType: string | null;
    title: string | null;
    status: string;
    createdAt: Date;
    deadlineAt: Date | null;
    escalation: ReturnType<typeof classify>;
  };

  const items: Item[] = [
    ...dsrRows.map((r) => {
      const deadline = r.deadline ? new Date(r.deadline) : null;
      const closed = r.closedAt ? new Date(r.closedAt) : null;
      return {
        kind: "dsr" as const,
        requestType: r.requestType,
        title: r.subjectName ?? null,
        status: r.status,
        createdAt: new Date(r.receivedAt),
        deadlineAt: deadline,
        escalation: classify(deadline, closed, now),
      };
    }),
    ...breachRows.map((r) => {
      const requiresNotification =
        r.isDpaNotificationRequired && !r.dpaNotifiedAt;
      const deadline = requiresNotification
        ? new Date(new Date(r.detectedAt).getTime() + 72 * 60 * 60 * 1000)
        : null;
      const closed = r.dpaNotifiedAt
        ? new Date(r.dpaNotifiedAt)
        : r.closedAt
          ? new Date(r.closedAt)
          : null;
      return {
        kind: "breach" as const,
        requestType: null,
        title: r.title,
        status: r.status,
        createdAt: new Date(r.detectedAt),
        deadlineAt: deadline,
        escalation: classify(deadline, closed, now),
      };
    }),
  ];

  const summary = {
    total: items.length,
    criticalOverdue: items.filter(
      (i) => i.escalation.level === "critical_overdue",
    ).length,
    overdue: items.filter((i) => i.escalation.level === "overdue").length,
    approaching: items.filter((i) => i.escalation.level === "approaching")
      .length,
    ok: items.filter((i) => i.escalation.level === "none").length,
  };

  items.sort((a, b) => {
    const order: Record<string, number> = {
      critical_overdue: 0,
      overdue: 1,
      approaching: 2,
      none: 3,
    };
    const cmp = order[a.escalation.level] - order[b.escalation.level];
    if (cmp !== 0) return cmp;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const html = buildDpmsDeadlineMonitorHtml({
    timeZone,
    orgName: org?.name ?? "",
    rows: items.map((i) => ({
      kind: i.kind,
      requestType: i.requestType,
      title: i.title,
      status: i.status,
      createdAt: i.createdAt,
      deadlineAt: i.deadlineAt,
      level: i.escalation.level,
      isClosed: i.escalation.isClosed,
      hoursOverdue: i.escalation.hoursOverdue,
      hoursUntilDeadline: i.escalation.hoursUntilDeadline,
    })),
    summary,
    locale,
    generatedAt: now,
  });

  return renderHtmlToPdfResponse(
    html,
    `DPMS-Deadline-Monitor-${now.toISOString().slice(0, 10)}`,
    locale,
    timeZone,
  );
});
