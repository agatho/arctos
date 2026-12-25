import { db, approvalDecision, approvalRequest } from "@grc/db";
import {
  approvalDecisionSchema,
  nextApprovalState,
  parseApprovalSteps,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  approverUserIds,
  at,
  insertWorkflowNotifications,
  readJsonBody,
  type WorkflowNotification,
} from "@/lib/admin-workflows";
import {
  approvedStepsByRequest,
  decidableSteps,
  selectApprovalRequests,
  toApprovalRequestDtos,
} from "@/lib/approval-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/approvals/requests/:id/decide
//
// Records the caller's decision on the first open step they are eligible
// for (named approver, or holder of the step's role). The requester can
// never decide their own request. Sequential workflows advance one step per
// approval; parallel workflows complete when every step is approved. One
// rejection ends the request.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = approvalDecisionSchema.parse(await readJsonBody(req));

  const [row] = await selectApprovalRequests(db).where(
    and(eq(approvalRequest.id, id), eq(approvalRequest.orgId, ctx.orgId)),
  );
  if (!row) {
    return problem.notFound({
      detail: "Approval request not found",
      ...at(req),
    });
  }
  if (row.request.status !== "pending") {
    return problem.conflict({
      detail: `The request is already ${row.request.status}`,
      ...at(req),
    });
  }
  const steps = parseApprovalSteps(row.workflow?.steps);
  const approved = (await approvedStepsByRequest(db, [id])).get(id) ?? [];
  if (decidableSteps(ctx, row, steps, approved).length === 0) {
    return problem.forbidden({
      detail:
        row.request.requestedBy === ctx.userId
          ? "A request cannot be decided by the person who raised it"
          : "You are not an approver of an open step of this request",
      ...at(req),
    });
  }
  const workflowType = row.workflow?.workflowType ?? "sequential";
  const now = new Date();

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      // Lock the request, then decide against what is committed NOW: two
      // approvers of a parallel workflow approving the last two steps at the
      // same moment must not both see the other step as still open.
      const [locked] = await tx
        .select()
        .from(approvalRequest)
        .where(
          and(eq(approvalRequest.id, id), eq(approvalRequest.orgId, ctx.orgId)),
        )
        .for("update");
      if (!locked || locked.status !== "pending") return null;
      const approvedNow =
        (await approvedStepsByRequest(tx, [id])).get(id) ?? [];
      const [stepNumber] = decidableSteps(
        ctx,
        { request: locked, workflow: row.workflow },
        steps,
        approvedNow,
      );
      if (stepNumber === undefined) return null;
      const step = steps[stepNumber];
      const next = nextApprovalState({
        workflowType,
        stepCount: steps.length,
        currentStep: locked.currentStep,
        approvedSteps: approvedNow,
        stepNumber,
        decision: body.decision,
      });

      const [saved] = await tx
        .update(approvalRequest)
        .set({
          status: next.status,
          currentStep: next.currentStep,
          completedAt: next.status === "pending" ? null : now,
        })
        .where(
          and(eq(approvalRequest.id, id), eq(approvalRequest.orgId, ctx.orgId)),
        )
        .returning();
      if (!saved) return null;
      await tx.insert(approvalDecision).values({
        requestId: id,
        stepNumber,
        approverId: ctx.userId,
        decision: body.decision,
        comment: body.comment ?? null,
        decidedAt: now,
      });

      const notifications: WorkflowNotification[] = [];
      const stepName = step?.name ?? `#${stepNumber + 1}`;
      if (next.status === "approved" || next.status === "rejected") {
        notifications.push({
          userId: saved.requestedBy,
          type: "status_change",
          entityType: "approval_request",
          entityId: id,
          templateKey: "approval_request_decided",
          bodyKey:
            next.status === "approved"
              ? "approval_request_approved"
              : "approval_request_rejected",
          bodyParams: {
            title: saved.title,
            step: stepName,
            comment: body.comment ?? "",
          },
          title:
            next.status === "approved"
              ? `Approval granted: ${saved.title}`
              : `Approval rejected: ${saved.title}`,
          message:
            next.status === "approved"
              ? `The approval request "${saved.title}" was approved in every step.`
              : `The approval request "${saved.title}" was rejected in step "${stepName}": ${body.comment ?? ""}`,
          actionUrl: "/admin/approvals/requests",
        });
      } else if (workflowType !== "parallel") {
        // Sequential: the next step's approvers are now asked. (In a
        // parallel workflow they were all asked when the request started.)
        const nextStep = steps[next.currentStep];
        if (nextStep) {
          for (const userId of await approverUserIds(tx, ctx.orgId, [
            nextStep,
          ])) {
            notifications.push({
              userId,
              type: "approval_request",
              entityType: "approval_request",
              entityId: id,
              templateKey: "approval_request_assigned",
              bodyKey: "approval_request_assigned",
              bodyParams: { title: saved.title, step: nextStep.name },
              title: `Approval requested: ${saved.title}`,
              message: `Your decision is needed for "${saved.title}" in step "${nextStep.name}".`,
              actionUrl: "/admin/approvals/requests",
            });
          }
        }
      }
      await insertWorkflowNotifications(tx, ctx, notifications);
      return saved;
    },
    {
      actionDetail: `approval_${body.decision}`,
      reason: body.comment ?? "",
    },
  );

  if (!updated) {
    return problem.conflict({
      detail: "The request was decided by someone else in the meantime",
      ...at(req),
    });
  }
  const [dto] = await toApprovalRequestDtos(db, ctx, [
    { request: updated, workflow: row.workflow },
  ]);
  return Response.json({ data: dto });
});
