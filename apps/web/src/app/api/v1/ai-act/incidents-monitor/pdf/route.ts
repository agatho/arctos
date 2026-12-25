// GET /api/v1/ai-act/incidents-monitor/pdf
//
// PDF variant of the AI-Act Incidents Monitor. Same aggregation logic as the
// JSON endpoint, but rendered into a printable audit trail.

import { db, aiIncident, organization } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  checkIncidentOverdue,
  classifyIncidentDeadline,
  type IncidentClassification,
  type AiActIncidentSnapshot,
} from "@grc/shared";
import { desc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildAiIncidentsMonitorHtml } from "@/lib/reports/deadline-monitors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));

  const rows = await db
    .select()
    .from(aiIncident)
    .where(eq(aiIncident.orgId, ctx.orgId))
    .orderBy(desc(aiIncident.detectedAt));

  const enriched = rows.map((r) => {
    let deadlineAt: Date;
    if (r.authorityDeadline) {
      deadlineAt = new Date(r.authorityDeadline);
    } else {
      const criteria = (r.seriousCriteria ?? []) as string[];
      const classification: IncidentClassification = {
        resultedInDeath: criteria.includes("death"),
        resultedInSeriousHealthDamage: criteria.includes(
          "serious_health_damage",
        ),
        isWidespreadInfringement: criteria.includes("widespread"),
        violatesUnionLaw: criteria.includes("union_law_violation"),
        affectsCriticalInfrastructure: criteria.includes(
          "critical_infrastructure",
        ),
        affectedPersonsCount: r.affectedPersonsCount ?? 0,
      };
      deadlineAt = classifyIncidentDeadline(
        classification,
        new Date(r.detectedAt),
      ).deadlineAt;
    }

    const status: AiActIncidentSnapshot = {
      detectedAt: new Date(r.detectedAt),
      authorityNotifiedAt: r.authorityNotifiedAt
        ? new Date(r.authorityNotifiedAt)
        : null,
      deadlineAt,
      isSerious: r.isSerious ?? false,
    };
    return { row: r, deadlineAt, overdue: checkIncidentOverdue(status) };
  });

  const summary = {
    total: enriched.length,
    criticalOverdue: enriched.filter(
      (e) => e.overdue.escalationLevel === "critical_overdue",
    ).length,
    overdue: enriched.filter((e) => e.overdue.escalationLevel === "overdue")
      .length,
    approaching: enriched.filter(
      (e) => e.overdue.escalationLevel === "approaching",
    ).length,
    ok: enriched.filter((e) => e.overdue.escalationLevel === "none").length,
  };

  enriched.sort((a, b) => {
    const order: Record<string, number> = {
      critical_overdue: 0,
      overdue: 1,
      approaching: 2,
      none: 3,
    };
    const cmp =
      order[a.overdue.escalationLevel] - order[b.overdue.escalationLevel];
    if (cmp !== 0) return cmp;
    return a.row.detectedAt > b.row.detectedAt ? -1 : 1;
  });

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const html = buildAiIncidentsMonitorHtml({
    timeZone,
    orgName: org?.name ?? "",
    rows: enriched.map((e) => ({
      title: e.row.title,
      severity: e.row.severity,
      isSerious: e.row.isSerious ?? false,
      detectedAt: new Date(e.row.detectedAt),
      deadlineAt: e.deadlineAt,
      level: e.overdue.escalationLevel,
      isNotified: e.overdue.isNotified,
      isOverdue: e.overdue.isOverdue,
      hoursOverdue: e.overdue.hoursOverdue,
      hoursUntilDeadline: e.overdue.hoursUntilDeadline,
    })),
    summary,
    locale,
  });

  return renderHtmlToPdfResponse(
    html,
    `AI-Act-Incidents-Monitor-${new Date().toISOString().slice(0, 10)}`,
    locale,
    timeZone,
  );
});
