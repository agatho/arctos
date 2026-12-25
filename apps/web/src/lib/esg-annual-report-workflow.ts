// [OP-473] Server-side workflow of the ESG annual report (esg_annual_report).
//
// One function behind the four action routes under
// /api/v1/esg/report/[year]/{submit,approve,revert,publish}. Each route
// authenticates with the roles of its action (ESG_REPORT_ACTION_RULES in
// @grc/shared, mirrored as literals in the route so the role matrix test can
// read them) and checks the module; this function validates the year, the
// transition and writes the new status in an audited transaction.
//
// The update is conditional on the status the transition was validated
// against, so two concurrent actions cannot both succeed: the loser gets 409.

import { db, esgAnnualReport } from "@grc/db";
import {
  esgReportingYearSchema,
  validateEsgReportAction,
  type EsgReportAction,
  type ReportStatus,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuditContext, type ApiContext } from "@/lib/api";
import { loadEsrsCompleteness } from "@/lib/esg-report-completeness";

type AnnualReportRow = typeof esgAnnualReport.$inferSelect;

export async function runEsgReportAction(
  ctx: ApiContext,
  yearParam: string,
  action: EsgReportAction,
): Promise<Response> {
  const parsedYear = esgReportingYearSchema.safeParse(yearParam);
  if (!parsedYear.success) {
    return Response.json(
      { error: "Validation failed", details: parsedYear.error.flatten() },
      { status: 422 },
    );
  }
  const reportingYear = parsedYear.data;

  const [existing] = await db
    .select()
    .from(esgAnnualReport)
    .where(
      and(
        eq(esgAnnualReport.orgId, ctx.orgId),
        eq(esgAnnualReport.reportingYear, reportingYear),
      ),
    );

  // A report row is created lazily (completeness check, export). Submitting
  // is the one action that may start from "no row yet": the row is the draft.
  if (!existing && action !== "submit") {
    return Response.json(
      { error: `No annual report for ${reportingYear}` },
      { status: 404 },
    );
  }

  const from: ReportStatus = existing?.status ?? "draft";
  const transition = validateEsgReportAction(from, action);
  if (!transition.ok) {
    return Response.json(
      {
        error: "Invalid status transition",
        reason: transition.reason,
        from,
        action,
      },
      { status: 422 },
    );
  }

  // Submitting and publishing record the completeness at that moment; the
  // published figure is the one the disclosure was made with.
  const completenessPercent =
    action === "submit" || action === "publish"
      ? (await loadEsrsCompleteness(ctx.orgId, reportingYear))
          .completenessPercent
      : undefined;

  const now = new Date();
  const changes: Partial<typeof esgAnnualReport.$inferInsert> = {
    status: transition.to,
    updatedAt: now,
    ...(completenessPercent !== undefined ? { completenessPercent } : {}),
  };
  if (action === "approve") {
    changes.approvedBy = ctx.userId;
    changes.approvedAt = now;
  }
  if (action === "revert" || action === "submit") {
    // A reverted or resubmitted report needs a fresh approval.
    changes.approvedBy = null;
    changes.approvedAt = null;
  }

  const updated = await withAuditContext(
    ctx,
    async (tx): Promise<AnnualReportRow | undefined> => {
      if (!existing) {
        const [created] = await tx
          .insert(esgAnnualReport)
          .values({ orgId: ctx.orgId, reportingYear, ...changes })
          .onConflictDoNothing()
          .returning();
        return created;
      }
      const [row] = await tx
        .update(esgAnnualReport)
        .set(changes)
        .where(
          and(
            eq(esgAnnualReport.id, existing.id),
            eq(esgAnnualReport.orgId, ctx.orgId),
            eq(esgAnnualReport.status, from),
          ),
        )
        .returning();
      return row;
    },
  );

  if (!updated) {
    return Response.json(
      {
        error: "The report was changed concurrently; reload and try again",
      },
      { status: 409 },
    );
  }

  return Response.json({ data: updated });
}
