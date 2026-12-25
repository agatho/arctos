import {
  db,
  lookupWorkflowEntityLabels,
  reviewCycle,
  reviewDecision,
} from "@grc/db";
import {
  nextReviewState,
  parseReviewers,
  reviewDecisionSchema,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  insertWorkflowNotifications,
  readJsonBody,
  type WorkflowNotification,
} from "@/lib/admin-workflows";
import { canDecideReviewCycle, toReviewCycleDtos } from "@/lib/review-cycles";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/review-cycles/:id/decide — the current reviewer
// (or, after an escalation, the escalation contact) approves or rejects.
// Approval hands the cycle to the next reviewer and restarts the escalation
// clock; the last approval completes it. A rejection ends it.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = reviewDecisionSchema.parse(await readJsonBody(req));

  const [row] = await db
    .select()
    .from(reviewCycle)
    .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, ctx.orgId)));
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Review cycle not found" });
  }
  if (row.status !== "in_review" && row.status !== "escalated") {
    return problem.conflict({
      ...at(req),
      detail: `A ${row.status} cycle takes no decisions`,
    });
  }
  if (!canDecideReviewCycle(ctx, row)) {
    return problem.forbidden({
      ...at(req),
      detail: "It is not your turn in this review cycle",
    });
  }
  const labels = await lookupWorkflowEntityLabels(db, ctx.orgId, [
    { entityType: row.entityType, entityId: row.entityId },
  ]);
  const entityName = labels.get(`${row.entityType}:${row.entityId}`) ?? "";
  const now = new Date();

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [locked] = await tx
        .select()
        .from(reviewCycle)
        .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, ctx.orgId)))
        .for("update");
      if (!locked || !canDecideReviewCycle(ctx, locked)) return null;
      const reviewers = parseReviewers(locked.reviewers);
      const next = nextReviewState(
        reviewers.length,
        locked.currentReviewerIndex ?? 0,
        body.decision,
      );
      const [saved] = await tx
        .update(reviewCycle)
        .set({
          status: next.status,
          currentReviewerIndex: next.currentIndex,
          completedAt: next.status === "in_review" ? null : now,
        })
        .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, ctx.orgId)))
        .returning();
      if (!saved) return null;
      await tx.insert(reviewDecision).values({
        cycleId: id,
        reviewerId: ctx.userId,
        decision: body.decision,
        comment: body.comment ?? null,
        decidedAt: now,
      });

      const notifications: WorkflowNotification[] = [];
      const nextReviewer = reviewers[next.currentIndex];
      if (next.status === "in_review" && nextReviewer) {
        notifications.push({
          userId: nextReviewer,
          type: "task_assigned",
          entityType: "review_cycle",
          entityId: id,
          templateKey: "review_cycle_assigned",
          bodyKey: "review_cycle_your_turn",
          bodyParams: { name: saved.name, entityName },
          title: `Review requested: ${saved.name}`,
          message: `It is your turn in the review cycle "${saved.name}" for "${entityName}".`,
          actionUrl: "/admin/review-cycles",
        });
      } else if (next.status === "approved" || next.status === "rejected") {
        notifications.push({
          userId: saved.createdBy,
          type: "status_change",
          entityType: "review_cycle",
          entityId: id,
          templateKey: "review_cycle_completed",
          bodyKey:
            next.status === "approved"
              ? "review_cycle_approved"
              : "review_cycle_rejected",
          bodyParams: { name: saved.name, comment: body.comment ?? "" },
          title:
            next.status === "approved"
              ? `Review completed: ${saved.name}`
              : `Review rejected: ${saved.name}`,
          message:
            next.status === "approved"
              ? `Every reviewer approved the review cycle "${saved.name}".`
              : `The review cycle "${saved.name}" was rejected: ${body.comment ?? ""}`,
          actionUrl: "/admin/review-cycles",
        });
      }
      await insertWorkflowNotifications(tx, ctx, notifications);
      return saved;
    },
    {
      actionDetail: `review_${body.decision}`,
      reason: body.comment ?? "",
    },
  );
  if (!updated) {
    return problem.conflict({
      ...at(req),
      detail: "The cycle moved on in the meantime",
    });
  }
  const [dto] = await toReviewCycleDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});
