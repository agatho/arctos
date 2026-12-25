import { db, contentRequest } from "@grc/db";
import {
  contentResponseProblems,
  parseRequestedFields,
  respondContentRequestSchema,
} from "@grc/shared";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  insertWorkflowNotifications,
  readJsonBody,
} from "@/lib/admin-workflows";
import {
  isOpenContentRequest,
  toContentRequestDtos,
} from "@/lib/content-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/content-requests/:id/respond — the recipient answers.
// Every required field must be filled; fields the request did not ask for
// are refused. The requester is notified.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = respondContentRequestSchema.parse(await readJsonBody(req));

  const [row] = await db
    .select()
    .from(contentRequest)
    .where(and(eq(contentRequest.id, id), eq(contentRequest.orgId, ctx.orgId)));
  if (
    !row ||
    (row.requestedFrom !== ctx.userId && row.requestedBy !== ctx.userId)
  ) {
    return problem.notFound({
      ...at(req),
      detail: "Content request not found",
    });
  }
  if (row.requestedFrom !== ctx.userId) {
    return problem.forbidden({
      ...at(req),
      detail: "Only the recipient can answer a content request",
    });
  }
  if (!isOpenContentRequest(row)) {
    return problem.conflict({
      ...at(req),
      detail: "The request is no longer open",
    });
  }
  const problems = contentResponseProblems(
    parseRequestedFields(row.requestedFields),
    body.responses,
  );
  if (problems.length > 0) {
    return problem.validation({
      ...at(req),
      detail: "The answer does not match the requested fields",
      errors: problems.map((message) => ({ path: "responses", message })),
    });
  }
  const now = new Date();
  const recipient = ctx.session.user.name ?? ctx.session.user.email ?? "";

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(contentRequest)
        .set({
          status: "completed",
          responseData: {
            responses: body.responses,
            ...(body.comment ? { comment: body.comment } : {}),
          },
          respondedAt: now,
        })
        .where(
          and(
            eq(contentRequest.id, id),
            eq(contentRequest.orgId, ctx.orgId),
            inArray(contentRequest.status, ["pending", "in_progress"]),
          ),
        )
        .returning();
      if (!saved) return null;
      await insertWorkflowNotifications(tx, ctx, [
        {
          userId: saved.requestedBy,
          type: "status_change",
          entityType: "content_request",
          entityId: id,
          templateKey: "content_request_responded",
          bodyKey: "content_request_answered",
          bodyParams: { title: saved.title, recipient },
          title: `Content request answered: ${saved.title}`,
          message: `${recipient} answered the content request "${saved.title}".`,
          actionUrl: "/admin/content-requests",
        },
      ]);
      return saved;
    },
    { actionDetail: "content_request_answered" },
  );
  if (!updated) {
    return problem.conflict({
      ...at(req),
      detail: "The request is no longer open",
    });
  }
  const [dto] = await toContentRequestDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});
