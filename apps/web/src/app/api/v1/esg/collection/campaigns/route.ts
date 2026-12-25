import {
  db,
  esgCollectionAssignment,
  esgCollectionCampaign,
  esrsMetric,
  userOrganizationRole,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ESG_COLLECTION_MANAGERS,
  ESG_COLLECTION_ROLES,
  createCampaignSchema,
} from "@/lib/esg-collection";

// GET /api/v1/esg/collection/campaigns
//
// [OP-384] Campaigns of the organisation, newest first, with how many of
// their assignments are pending, submitted, approved and rejected.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...ESG_COLLECTION_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({
      campaign: esgCollectionCampaign,
      pending: sql<number>`count(*) filter (where ${esgCollectionAssignment.status} = 'pending')::int`,
      submitted: sql<number>`count(*) filter (where ${esgCollectionAssignment.status} = 'submitted')::int`,
      approved: sql<number>`count(*) filter (where ${esgCollectionAssignment.status} = 'approved')::int`,
      rejected: sql<number>`count(*) filter (where ${esgCollectionAssignment.status} = 'rejected')::int`,
    })
    .from(esgCollectionCampaign)
    .leftJoin(
      esgCollectionAssignment,
      eq(esgCollectionAssignment.campaignId, esgCollectionCampaign.id),
    )
    .where(eq(esgCollectionCampaign.orgId, ctx.orgId))
    .groupBy(esgCollectionCampaign.id)
    .orderBy(desc(esgCollectionCampaign.createdAt));

  return Response.json({
    data: rows.map((r) => ({
      ...r.campaign,
      progress: {
        pending: Number(r.pending),
        submitted: Number(r.submitted),
        approved: Number(r.approved),
        rejected: Number(r.rejected),
      },
    })),
  });
});

// POST /api/v1/esg/collection/campaigns
//
// [OP-384] Starts a campaign: one assignment per metric with its assignee
// and optional reviewer. Every metric must be an active metric of the
// organisation and every person a member of it (422 otherwise); a foreign
// key does not check the tenant. The campaign is active at once, so the
// reminder job picks it up two weeks before the deadline.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...ESG_COLLECTION_MANAGERS);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createCampaignSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const v = body.data;

  const metricIds = [...new Set(v.assignments.map((a) => a.metricId))];
  const metrics = await db
    .select({ id: esrsMetric.id })
    .from(esrsMetric)
    .where(
      and(
        eq(esrsMetric.orgId, ctx.orgId),
        eq(esrsMetric.isActive, true),
        inArray(esrsMetric.id, metricIds),
      ),
    );
  if (metrics.length !== metricIds.length) {
    return Response.json(
      { error: "Every metric must be an active metric of this organization" },
      { status: 422 },
    );
  }
  const people = [
    ...new Set(
      v.assignments.flatMap((a) =>
        a.reviewerId ? [a.assigneeId, a.reviewerId] : [a.assigneeId],
      ),
    ),
  ];
  const members = await db
    .selectDistinct({ userId: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.orgId, ctx.orgId),
        inArray(userOrganizationRole.userId, people),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  if (members.length !== people.length) {
    return Response.json(
      { error: "Every assignee and reviewer must belong to this organization" },
      { status: 422 },
    );
  }
  if (v.assignments.some((a) => a.reviewerId === a.assigneeId)) {
    return Response.json(
      { error: "The reviewer of an assignment must not be its assignee" },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [campaign] = await tx
      .insert(esgCollectionCampaign)
      .values({
        orgId: ctx.orgId,
        title: v.title,
        reportingPeriodStart: v.reportingPeriodStart,
        reportingPeriodEnd: v.reportingPeriodEnd,
        deadline: v.deadline,
        status: "active",
        createdBy: ctx.userId,
      })
      .returning();
    await tx.insert(esgCollectionAssignment).values(
      v.assignments.map((a) => ({
        campaignId: campaign.id,
        orgId: ctx.orgId,
        metricId: a.metricId,
        assigneeId: a.assigneeId,
        reviewerId: a.reviewerId ?? null,
      })),
    );
    return campaign;
  });

  return Response.json({ data: created }, { status: 201 });
});
