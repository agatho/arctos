import { db, contentRequest } from "@grc/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  insertWorkflowNotifications,
  isOrgAdmin,
} from "@/lib/admin-workflows";
import {
  isOpenContentRequest,
  toContentRequestDtos,
} from "@/lib/content-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/content-requests/:id/remind — send the recipient a
// reminder (in-app and mail) and count it on the request.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(contentRequest)
    .where(and(eq(contentRequest.id, id), eq(contentRequest.orgId, ctx.orgId)));
  if (!row || (!isOrgAdmin(ctx) && row.requestedBy !== ctx.userId)) {
    return problem.notFound({
      ...at(req),
      detail: "Content request not found",
    });
  }
  if (!isOpenContentRequest(row)) {
    return problem.conflict({
      ...at(req),
      detail: "The request is no longer open",
    });
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(contentRequest)
        .set({
          reminderCount: sql`coalesce(${contentRequest.reminderCount}, 0) + 1`,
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
      // The sender is never the recipient's own reminder: when an admin
      // asked themselves, insertWorkflowNotifications drops the row.
      await insertWorkflowNotifications(tx, ctx, [
        {
          userId: saved.requestedFrom,
          type: "deadline_approaching",
          entityType: "content_request",
          entityId: id,
          templateKey: "content_request_reminder",
          bodyKey: "content_request_reminder",
          bodyParams: { title: saved.title, dueDate: saved.dueDate ?? "—" },
          title: `Reminder: content request ${saved.title}`,
          message: `Your response to the content request "${saved.title}" is still outstanding.`,
          actionUrl: "/admin/content-requests",
        },
      ]);
      return saved;
    },
    { actionDetail: "content_request_reminder" },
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
