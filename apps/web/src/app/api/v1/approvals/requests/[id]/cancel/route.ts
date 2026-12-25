import { db, approvalRequest } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, isOrgAdmin } from "@/lib/admin-workflows";
import {
  selectApprovalRequests,
  toApprovalRequestDtos,
} from "@/lib/approval-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/approvals/requests/:id/cancel — withdraw a pending
// request. The requester or an admin; a decided request stays decided.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await selectApprovalRequests(db).where(
    and(eq(approvalRequest.id, id), eq(approvalRequest.orgId, ctx.orgId)),
  );
  if (!row) {
    return problem.notFound({
      detail: "Approval request not found",
      ...at(req),
    });
  }
  if (!isOrgAdmin(ctx) && row.request.requestedBy !== ctx.userId) {
    return problem.forbidden({
      detail: "Only the requester or an admin can cancel a request",
      ...at(req),
    });
  }
  if (row.request.status !== "pending") {
    return problem.conflict({
      detail: `The request is already ${row.request.status}`,
      ...at(req),
    });
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(approvalRequest)
        .set({ status: "cancelled", completedAt: new Date() })
        .where(
          and(
            eq(approvalRequest.id, id),
            eq(approvalRequest.orgId, ctx.orgId),
            eq(approvalRequest.status, "pending"),
          ),
        )
        .returning();
      return saved;
    },
    { actionDetail: "approval_cancelled" },
  );
  if (!updated) {
    return problem.conflict({
      detail: "The request was decided in the meantime",
      ...at(req),
    });
  }
  const [dto] = await toApprovalRequestDtos(db, ctx, [
    { request: updated, workflow: row.workflow },
  ]);
  return Response.json({ data: dto });
});
