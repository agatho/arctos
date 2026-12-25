import { db, approvalDecision, approvalRequest, user } from "@grc/db";
import { and, asc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { at, isOrgAdmin } from "@/lib/admin-workflows";
import {
  selectApprovalRequests,
  toApprovalRequestDtos,
} from "@/lib/approval-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] GET /api/v1/approvals/requests/:id — one request with its
// decision history. Visible to admins, the requester and anybody who may
// decide it now.
export const GET = withErrorHandler(async function GET(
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
  const [dto] = await toApprovalRequestDtos(db, ctx, [row]);
  if (
    !dto ||
    (!isOrgAdmin(ctx) &&
      row.request.requestedBy !== ctx.userId &&
      !dto.canDecide)
  ) {
    return problem.notFound({
      detail: "Approval request not found",
      ...at(req),
    });
  }

  const decisions = await db
    .select({
      id: approvalDecision.id,
      stepNumber: approvalDecision.stepNumber,
      decision: approvalDecision.decision,
      comment: approvalDecision.comment,
      decidedAt: approvalDecision.decidedAt,
      approverName: user.name,
      approverEmail: user.email,
    })
    .from(approvalDecision)
    .leftJoin(user, eq(user.id, approvalDecision.approverId))
    .where(eq(approvalDecision.requestId, id))
    .orderBy(asc(approvalDecision.decidedAt));

  return Response.json({ data: { ...dto, decisions } });
});
