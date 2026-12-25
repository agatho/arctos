import { db, lookupWorkflowEntityLabels, reviewCycle } from "@grc/db";
import {
  canTransitionReviewCycle,
  parseReviewers,
  reviewCycleActionSchema,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  insertWorkflowNotifications,
  readJsonBody,
} from "@/lib/admin-workflows";
import { toReviewCycleDtos } from "@/lib/review-cycles";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/review-cycles/:id/status — { action: start | cancel }
//
// start:  pending → in_review; the first reviewer is notified and the
//         escalation clock starts.
// cancel: any open state → cancelled.
// approved / rejected / escalated are reached through decisions and the
// escalation job, never set directly.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const { action } = reviewCycleActionSchema.parse(await readJsonBody(req));

  const [row] = await db
    .select()
    .from(reviewCycle)
    .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, ctx.orgId)));
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Review cycle not found" });
  }
  const target = action === "start" ? "in_review" : "cancelled";
  if (!canTransitionReviewCycle(row.status, target)) {
    return problem.conflict({
      ...at(req),
      detail: `A ${row.status} cycle cannot be ${action === "start" ? "started" : "cancelled"}`,
    });
  }
  const reviewers = parseReviewers(row.reviewers);
  if (action === "start" && reviewers.length === 0) {
    return problem.conflict({
      ...at(req),
      detail: "The cycle has no reviewers",
    });
  }
  const now = new Date();
  const labels = await lookupWorkflowEntityLabels(db, ctx.orgId, [
    { entityType: row.entityType, entityId: row.entityId },
  ]);
  const entityName = labels.get(`${row.entityType}:${row.entityId}`) ?? "";

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(reviewCycle)
        .set(
          action === "start"
            ? { status: "in_review", startedAt: now, currentReviewerIndex: 0 }
            : { status: "cancelled", completedAt: now },
        )
        .where(
          and(
            eq(reviewCycle.id, id),
            eq(reviewCycle.orgId, ctx.orgId),
            eq(reviewCycle.status, row.status),
          ),
        )
        .returning();
      if (saved && action === "start" && reviewers[0]) {
        await insertWorkflowNotifications(tx, ctx, [
          {
            userId: reviewers[0],
            type: "task_assigned",
            entityType: "review_cycle",
            entityId: id,
            templateKey: "review_cycle_assigned",
            bodyKey: "review_cycle_your_turn",
            bodyParams: { name: saved.name, entityName },
            title: `Review requested: ${saved.name}`,
            message: `It is your turn in the review cycle "${saved.name}" for "${entityName}".`,
            actionUrl: "/admin/review-cycles",
          },
        ]);
      }
      return saved;
    },
    { actionDetail: `review_cycle_${action}` },
  );
  if (!updated) {
    return problem.conflict({
      ...at(req),
      detail: "The cycle changed in the meantime",
    });
  }
  const [dto] = await toReviewCycleDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});
