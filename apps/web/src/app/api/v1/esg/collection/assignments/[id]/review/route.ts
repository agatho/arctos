import {
  db,
  esgCollectionAssignment,
  esgCollectionCampaign,
  esgMeasurement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ESG_COLLECTION_ROLES,
  reviewAssignmentSchema,
} from "@/lib/esg-collection";

class NotSubmitted extends Error {}

// POST /api/v1/esg/collection/assignments/:id/review
//
// [OP-384] The reviewer approves or rejects a submitted value. Reviewing is
// for the assignment's reviewer or an ESG manager, never for the person who
// submitted (403). Approval records the value as the metric's measurement
// for the campaign period, verified by the reviewer, in the same
// transaction; rejection needs a reason and sends the assignment back to
// the assignee. Only a submitted assignment can be reviewed (409).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(...ESG_COLLECTION_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = reviewAssignmentSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [row] = await db
    .select({
      assignment: esgCollectionAssignment,
      periodStart: esgCollectionCampaign.reportingPeriodStart,
      periodEnd: esgCollectionCampaign.reportingPeriodEnd,
      campaignTitle: esgCollectionCampaign.title,
    })
    .from(esgCollectionAssignment)
    .innerJoin(
      esgCollectionCampaign,
      eq(esgCollectionCampaign.id, esgCollectionAssignment.campaignId),
    )
    .where(
      and(
        eq(esgCollectionAssignment.id, id),
        eq(esgCollectionAssignment.orgId, ctx.orgId),
      ),
    );
  if (!row) {
    return Response.json({ error: "Assignment not found" }, { status: 404 });
  }
  const a = row.assignment;
  const manager = (ctx.roles ?? []).some((r) =>
    ["admin", "esg_manager"].includes(r),
  );
  if (
    a.assigneeId === ctx.userId ||
    (a.reviewerId !== ctx.userId && !manager)
  ) {
    return Response.json(
      {
        error:
          "Only the assignment's reviewer or an ESG manager, other than the assignee, reviews it",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }

  const now = new Date();
  const result = await withAuditContext(ctx, async (tx) => {
    const approve = body.data.decision === "approve";
    const [updated] = await tx
      .update(esgCollectionAssignment)
      .set(
        approve
          ? { status: "approved", reviewedAt: now, approvedAt: now }
          : {
              status: "rejected",
              reviewedAt: now,
              rejectionReason:
                body.data.decision === "reject" ? body.data.reason : null,
            },
      )
      .where(
        and(
          eq(esgCollectionAssignment.id, id),
          eq(esgCollectionAssignment.status, "submitted"),
        ),
      )
      .returning();
    if (!updated) throw new NotSubmitted();

    let measurementId: string | null = null;
    if (approve && body.data.decision === "approve") {
      const [m] = await tx
        .insert(esgMeasurement)
        .values({
          orgId: ctx.orgId,
          metricId: a.metricId,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          value: a.submittedValue ?? "0",
          unit: a.submittedUnit ?? "",
          dataQuality: body.data.dataQuality ?? "measured",
          source: `ESG data collection: ${row.campaignTitle}`.slice(0, 200),
          verifiedBy: ctx.userId,
          verifiedAt: now,
          notes: a.submittedNotes,
        })
        .returning({ id: esgMeasurement.id });
      measurementId = m!.id;
    }
    return { assignment: updated, measurementId };
  }).catch((err: unknown) => {
    if (err instanceof NotSubmitted) return null;
    throw err;
  });

  if (!result) {
    return Response.json(
      {
        error: `The assignment is ${a.status}; only a submitted value is reviewed`,
      },
      { status: 409 },
    );
  }
  return Response.json({ data: result });
});
