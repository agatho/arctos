import { db, contentRequest, workflowEntityExists } from "@grc/db";
import { createContentRequestSchema } from "@grc/shared";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  or,
  isNull,
} from "drizzle-orm";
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
  insertWorkflowNotifications,
  nonMembers,
  readJsonBody,
  todayIso,
} from "@/lib/admin-workflows";
import {
  contentRequestScope,
  toContentRequestDtos,
} from "@/lib/content-requests";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Content requests — structured requests for information addressed
// to one person, with a deadline and the fields to fill in.

const listQuerySchema = z.object({
  status: z
    .enum(["open", "overdue", "answered", "declined", "cancelled"])
    .optional(),
});

// GET /api/v1/content-requests — admins see all, others what they sent or
// received. `status` filters by what the page shows (overdue is derived).
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = listQuerySchema.parse(searchParamsToObject(searchParams));
  const today = todayIso();
  const open = inArray(contentRequest.status, ["pending", "in_progress"]);
  const statusFilter =
    q.status === "open"
      ? and(
          open,
          or(
            isNull(contentRequest.dueDate),
            gte(contentRequest.dueDate, today),
          ),
        )
      : q.status === "overdue"
        ? and(open, lt(contentRequest.dueDate, today))
        : q.status === "answered"
          ? eq(contentRequest.status, "completed")
          : q.status
            ? eq(contentRequest.status, q.status)
            : undefined;
  const where = and(contentRequestScope(ctx), statusFilter);

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(contentRequest)
      .where(where)
      .orderBy(desc(contentRequest.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(contentRequest).where(where),
  ]);
  return paginatedResponse(
    await toContentRequestDtos(db, ctx, rows),
    total,
    page,
    limit,
  );
});

// POST /api/v1/content-requests — ask somebody for information
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createContentRequestSchema.parse(await readJsonBody(req));
  if ((await nonMembers(db, ctx.orgId, [body.requestedFrom])).length > 0) {
    return problem.validation({
      ...at(req),
      detail: "The recipient must be a member of the organisation",
      errors: [{ path: "requestedFrom", message: "Not a member" }],
    });
  }
  if (
    body.entityType &&
    body.entityId &&
    !(await workflowEntityExists(db, ctx.orgId, body.entityType, body.entityId))
  ) {
    return problem.validation({
      ...at(req),
      detail: "The referenced record does not exist",
      errors: [{ path: "entityId", message: "Not found in this organisation" }],
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(contentRequest)
      .values({
        orgId: ctx.orgId,
        entityType: body.entityType ?? null,
        entityId: body.entityId ?? null,
        title: body.title,
        description: body.description ?? null,
        requestedFields: body.requestedFields,
        requestedFrom: body.requestedFrom,
        requestedBy: ctx.userId,
        dueDate: body.dueDate ?? null,
        priority: body.priority,
        status: "pending",
      })
      .returning();
    if (!row) return null;
    await insertWorkflowNotifications(tx, ctx, [
      {
        userId: row.requestedFrom,
        type: "task_assigned",
        entityType: "content_request",
        entityId: row.id,
        templateKey: "content_request_assigned",
        bodyKey: "content_request_assigned",
        bodyParams: { title: row.title, dueDate: row.dueDate ?? "—" },
        title: `Content request: ${row.title}`,
        message: `You have been asked to provide information on "${row.title}".`,
        actionUrl: "/admin/content-requests",
      },
    ]);
    return row;
  });
  if (!created) {
    return problem.internal({
      ...at(req),
      detail: "The request was not stored",
    });
  }
  const [dto] = await toContentRequestDtos(db, ctx, [created]);
  return Response.json({ data: dto }, { status: 201 });
});
