import { db, reviewCycle, workflowEntityExists } from "@grc/db";
import { createReviewCycleSchema, REVIEW_CYCLE_STATUSES } from "@grc/shared";
import { and, count, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
  searchParamsToObject,
} from "@/lib/api";
import {
  at,
  isOrgAdmin,
  nonMembers,
  readJsonBody,
} from "@/lib/admin-workflows";
import { toReviewCycleDtos } from "@/lib/review-cycles";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Review cycles — a record goes through an ordered list of
// reviewers; a reviewer who does not decide within `escalation_days` gets
// the cycle escalated (worker job `review-cycle-escalation`).
//
// Admins see every cycle; everybody else the cycles they created or review.

const listQuerySchema = z.object({
  status: z.enum(REVIEW_CYCLE_STATUSES).optional(),
});

// GET /api/v1/review-cycles
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = listQuerySchema.parse(searchParamsToObject(searchParams));
  const where = and(
    eq(reviewCycle.orgId, ctx.orgId),
    q.status ? eq(reviewCycle.status, q.status) : undefined,
    isOrgAdmin(ctx)
      ? undefined
      : or(
          eq(reviewCycle.createdBy, ctx.userId),
          sql`${reviewCycle.reviewers} @> ${JSON.stringify([{ userId: ctx.userId }])}::jsonb`,
          eq(reviewCycle.escalationTo, ctx.userId),
        ),
  );

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(reviewCycle)
      .where(where)
      .orderBy(desc(reviewCycle.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(reviewCycle).where(where),
  ]);

  return paginatedResponse(
    await toReviewCycleDtos(db, ctx, rows),
    total,
    page,
    limit,
  );
});

// POST /api/v1/review-cycles — create a cycle (status pending; started
// separately so the reviewer list can still be corrected)
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createReviewCycleSchema.parse(await readJsonBody(req));
  const strangers = await nonMembers(db, ctx.orgId, [
    ...body.reviewerIds,
    body.escalationTo,
  ]);
  if (strangers.length > 0) {
    return problem.validation({
      ...at(req),
      detail:
        "Reviewers and the escalation contact must be members of the organisation",
      errors: strangers.map((id) => ({
        path: "reviewerIds",
        message: `Not a member: ${id}`,
      })),
    });
  }
  if (
    !(await workflowEntityExists(db, ctx.orgId, body.entityType, body.entityId))
  ) {
    return problem.validation({
      ...at(req),
      detail: "The record to review does not exist",
      errors: [{ path: "entityId", message: "Not found in this organisation" }],
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(reviewCycle)
      .values({
        orgId: ctx.orgId,
        name: body.name,
        entityType: body.entityType,
        entityId: body.entityId,
        reviewers: body.reviewerIds.map((userId, order) => ({ userId, order })),
        currentReviewerIndex: 0,
        status: "pending",
        escalationDays: body.escalationDays,
        escalationTo: body.escalationTo ?? null,
        dueDate: body.dueDate ?? null,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  if (!created) {
    return problem.internal({ ...at(req), detail: "The cycle was not stored" });
  }
  const [dto] = await toReviewCycleDtos(db, ctx, [created]);
  return Response.json({ data: dto }, { status: 201 });
});
