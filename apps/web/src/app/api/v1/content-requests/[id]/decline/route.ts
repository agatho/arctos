import { db, contentRequest } from "@grc/db";
import { declineContentRequestSchema } from "@grc/shared";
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

// [OP-470] POST /api/v1/content-requests/:id/decline — the recipient
// declines, with a reason the requester is told.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const { reason } = declineContentRequestSchema.parse(await readJsonBody(req));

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
      detail: "Only the recipient can decline a content request",
    });
  }
  if (!isOpenContentRequest(row)) {
    return problem.conflict({
      ...at(req),
      detail: "The request is no longer open",
    });
  }
  const recipient = ctx.session.user.name ?? ctx.session.user.email ?? "";

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(contentRequest)
        .set({
          status: "declined",
          responseData: { declineReason: reason },
          respondedAt: new Date(),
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
          bodyKey: "content_request_declined",
          bodyParams: { title: saved.title, recipient, reason },
          title: `Content request declined: ${saved.title}`,
          message: `${recipient} declined the content request "${saved.title}": ${reason}`,
          actionUrl: "/admin/content-requests",
        },
      ]);
      return saved;
    },
    { actionDetail: "content_request_declined", reason },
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
