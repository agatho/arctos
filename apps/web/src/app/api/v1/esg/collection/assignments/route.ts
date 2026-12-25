import {
  db,
  esgCollectionAssignment,
  esgCollectionCampaign,
  esrsMetric,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { ESG_COLLECTION_ROLES } from "@/lib/esg-collection";

const querySchema = z.object({
  campaignId: z.string().guid().optional(),
  mine: z.enum(["1"]).optional(),
});

// GET /api/v1/esg/collection/assignments?campaignId=&mine=1
//
// [OP-384] Assignments with metric, unit, campaign, period and the names of
// assignee and reviewer. mine=1 restricts to the caller's own assignments
// and reviews, which is what a contributor works through.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...ESG_COLLECTION_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const q = querySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!q.success) {
    return Response.json(
      { error: "Validation failed", details: q.error.flatten() },
      { status: 422 },
    );
  }

  const conditions: SQL[] = [eq(esgCollectionAssignment.orgId, ctx.orgId)];
  if (q.data.campaignId) {
    conditions.push(eq(esgCollectionAssignment.campaignId, q.data.campaignId));
  }

  const rows = await db
    .select({
      assignment: esgCollectionAssignment,
      metricName: esrsMetric.name,
      metricUnit: esrsMetric.unit,
      campaignTitle: esgCollectionCampaign.title,
      periodStart: esgCollectionCampaign.reportingPeriodStart,
      periodEnd: esgCollectionCampaign.reportingPeriodEnd,
      deadline: esgCollectionCampaign.deadline,
      assigneeName: user.name,
    })
    .from(esgCollectionAssignment)
    .innerJoin(
      esgCollectionCampaign,
      eq(esgCollectionCampaign.id, esgCollectionAssignment.campaignId),
    )
    .innerJoin(esrsMetric, eq(esrsMetric.id, esgCollectionAssignment.metricId))
    .leftJoin(user, eq(user.id, esgCollectionAssignment.assigneeId))
    .where(and(...conditions))
    .orderBy(asc(esgCollectionCampaign.deadline), asc(esrsMetric.name));

  const data = rows
    .map((r) => ({
      ...r.assignment,
      metricName: r.metricName,
      metricUnit: r.metricUnit,
      campaignTitle: r.campaignTitle,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      deadline: r.deadline,
      assigneeName: r.assigneeName,
      canSubmit: r.assignment.assigneeId === ctx.userId,
      canReview:
        r.assignment.assigneeId !== ctx.userId &&
        (r.assignment.reviewerId === ctx.userId ||
          (ctx.roles ?? []).some((role) =>
            ["admin", "esg_manager"].includes(role),
          )),
    }))
    .filter(
      (r) =>
        q.data.mine !== "1" ||
        r.assigneeId === ctx.userId ||
        r.reviewerId === ctx.userId,
    );

  return Response.json({ data });
});
