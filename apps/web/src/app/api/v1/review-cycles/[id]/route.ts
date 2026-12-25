import { db, reviewCycle, reviewDecision, user } from "@grc/db";
import { parseReviewers, updateReviewCycleSchema } from "@grc/shared";
import { and, asc, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  isOrgAdmin,
  nonMembers,
  readJsonBody,
} from "@/lib/admin-workflows";
import { toReviewCycleDtos } from "@/lib/review-cycles";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One review cycle.

type Params = { params: Promise<{ id: string }> };

async function loadCycle(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(reviewCycle)
    .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, orgId)));
  return row;
}

// GET /api/v1/review-cycles/:id — with the decision history
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const row = await loadCycle(ctx.orgId, id);
  const involved =
    row &&
    (isOrgAdmin(ctx) ||
      row.createdBy === ctx.userId ||
      row.escalationTo === ctx.userId ||
      parseReviewers(row.reviewers).includes(ctx.userId));
  if (!row || !involved) {
    return problem.notFound({ ...at(req), detail: "Review cycle not found" });
  }

  const [[dto], decisions] = await Promise.all([
    toReviewCycleDtos(db, ctx, [row]),
    db
      .select({
        id: reviewDecision.id,
        decision: reviewDecision.decision,
        comment: reviewDecision.comment,
        decidedAt: reviewDecision.decidedAt,
        reviewerName: user.name,
      })
      .from(reviewDecision)
      .leftJoin(user, eq(user.id, reviewDecision.reviewerId))
      .where(eq(reviewDecision.cycleId, id))
      .orderBy(asc(reviewDecision.decidedAt)),
  ]);
  return Response.json({ data: { ...dto, decisions } });
});

// PATCH /api/v1/review-cycles/:id — correct a cycle that has not started
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateReviewCycleSchema.parse(await readJsonBody(req));

  const row = await loadCycle(ctx.orgId, id);
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Review cycle not found" });
  }
  if (row.status !== "pending") {
    return problem.conflict({
      ...at(req),
      detail: "Only a cycle that has not started can be edited",
    });
  }
  const strangers = await nonMembers(db, ctx.orgId, [
    ...(body.reviewerIds ?? []),
    body.escalationTo,
  ]);
  if (strangers.length > 0) {
    return problem.validation({
      ...at(req),
      detail:
        "Reviewers and the escalation contact must be members of the organisation",
      errors: strangers.map((uid) => ({
        path: "reviewerIds",
        message: `Not a member: ${uid}`,
      })),
    });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(reviewCycle)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.reviewerIds !== undefined
          ? {
              reviewers: body.reviewerIds.map((userId, order) => ({
                userId,
                order,
              })),
            }
          : {}),
        ...(body.escalationDays !== undefined
          ? { escalationDays: body.escalationDays }
          : {}),
        ...(body.escalationTo !== undefined
          ? { escalationTo: body.escalationTo }
          : {}),
        ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
      })
      .where(
        and(
          eq(reviewCycle.id, id),
          eq(reviewCycle.orgId, ctx.orgId),
          eq(reviewCycle.status, "pending"),
        ),
      )
      .returning();
    return saved;
  });
  if (!updated) {
    return problem.conflict({
      ...at(req),
      detail: "The cycle started in the meantime",
    });
  }
  const [dto] = await toReviewCycleDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});

// DELETE /api/v1/review-cycles/:id — only a cycle without decisions
// (pending, or cancelled before anyone decided); a decided cycle is evidence.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const row = await loadCycle(ctx.orgId, id);
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Review cycle not found" });
  }
  const [decided] = await db
    .select({ id: reviewDecision.id })
    .from(reviewDecision)
    .where(eq(reviewDecision.cycleId, id))
    .limit(1);
  if (decided || (row.status !== "pending" && row.status !== "cancelled")) {
    return problem.conflict({
      ...at(req),
      detail:
        "A cycle that has started or has decisions is kept as evidence; cancel it instead",
    });
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(reviewCycle)
      .where(and(eq(reviewCycle.id, id), eq(reviewCycle.orgId, ctx.orgId)));
  });
  return Response.json({ data: { id, deleted: true } });
});
