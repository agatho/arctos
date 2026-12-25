import {
  db,
  approvalRequest,
  approvalWorkflow,
  workflowEntityExists,
} from "@grc/db";
import {
  APPROVAL_REQUEST_STATUSES,
  createApprovalRequestSchema,
  openApprovalSteps,
  parseApprovalSteps,
} from "@grc/shared";
import { and, count, desc, eq, or } from "drizzle-orm";
import { z } from "zod";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
  searchParamsToObject,
} from "@/lib/api";
import {
  approverUserIds,
  at,
  insertWorkflowNotifications,
  isOrgAdmin,
  readJsonBody,
} from "@/lib/admin-workflows";
import {
  selectApprovalRequests,
  toApprovalRequestDtos,
} from "@/lib/approval-requests";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Approval requests — one record of some module run through an
// approval workflow.
//
// Admins see every request of the organisation. Everybody else sees the
// requests they raised and the pending ones they may decide, so a named
// approver without the admin role can still act on what was sent to them.

const listQuerySchema = z.object({
  status: z.enum(APPROVAL_REQUEST_STATUSES).optional(),
});

// GET /api/v1/approvals/requests
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = listQuerySchema.parse(searchParamsToObject(searchParams));
  const statusFilter = q.status
    ? eq(approvalRequest.status, q.status)
    : undefined;

  if (isOrgAdmin(ctx)) {
    const where = and(eq(approvalRequest.orgId, ctx.orgId), statusFilter);
    const [rows, [{ value: total }]] = await Promise.all([
      selectApprovalRequests(db)
        .where(where)
        .orderBy(desc(approvalRequest.createdAt))
        .limit(limit)
        .offset(offset),
      db.select({ value: count() }).from(approvalRequest).where(where),
    ]);
    return paginatedResponse(
      await toApprovalRequestDtos(db, ctx, rows),
      total,
      page,
      limit,
    );
  }

  // Non-admins: own requests plus pending requests. Eligibility for a step
  // is a property of the workflow's step list, so it is filtered here rather
  // than in SQL; the candidate set is the organisation's pending requests,
  // which a workflow engine keeps small by design.
  const candidates = await selectApprovalRequests(db)
    .where(
      and(
        eq(approvalRequest.orgId, ctx.orgId),
        statusFilter,
        or(
          eq(approvalRequest.requestedBy, ctx.userId),
          eq(approvalRequest.status, "pending"),
        ),
      ),
    )
    .orderBy(desc(approvalRequest.createdAt))
    .limit(1000);
  const visible = (await toApprovalRequestDtos(db, ctx, candidates)).filter(
    (dto, i) =>
      candidates[i]?.request.requestedBy === ctx.userId || dto.canDecide,
  );
  return paginatedResponse(
    visible.slice(offset, offset + limit),
    visible.length,
    page,
    limit,
  );
});

// POST /api/v1/approvals/requests — start an approval
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const body = createApprovalRequestSchema.parse(await readJsonBody(req));

  const [workflow] = await db
    .select()
    .from(approvalWorkflow)
    .where(
      and(
        eq(approvalWorkflow.id, body.workflowId),
        eq(approvalWorkflow.orgId, ctx.orgId),
      ),
    );
  if (!workflow) {
    return problem.notFound({
      detail: "Approval workflow not found",
      ...at(req),
    });
  }
  if (!workflow.isActive) {
    return problem.conflict({
      detail: "The approval workflow is inactive",
      ...at(req),
    });
  }
  if (workflow.entityType && workflow.entityType !== body.entityType) {
    return problem.validation({
      ...at(req),
      detail: `This workflow approves ${workflow.entityType} records`,
      errors: [
        { path: "entityType", message: `Expected ${workflow.entityType}` },
      ],
    });
  }
  const steps = parseApprovalSteps(workflow.steps);
  if (steps.length === 0) {
    return problem.conflict({
      detail: "The approval workflow has no valid steps",
      ...at(req),
    });
  }
  if (
    !(await workflowEntityExists(db, ctx.orgId, body.entityType, body.entityId))
  ) {
    return problem.validation({
      ...at(req),
      detail: "The record to approve does not exist",
      errors: [{ path: "entityId", message: "Not found in this organisation" }],
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(approvalRequest)
      .values({
        orgId: ctx.orgId,
        workflowId: workflow.id,
        entityType: body.entityType,
        entityId: body.entityId,
        title: body.title,
        description: body.description ?? null,
        currentStep: 0,
        status: "pending",
        requestedBy: ctx.userId,
        dueDate: body.dueDate ?? null,
      })
      .returning();
    if (!row) return null;

    const openSteps = openApprovalSteps(
      workflow.workflowType,
      steps.length,
      0,
      [],
    );
    const notifications = [];
    for (const n of openSteps) {
      const step = steps[n];
      if (!step) continue;
      for (const userId of await approverUserIds(tx, ctx.orgId, [step])) {
        notifications.push({
          userId,
          type: "approval_request" as const,
          entityType: "approval_request" as const,
          entityId: row.id,
          templateKey: "approval_request_assigned",
          bodyKey: "approval_request_assigned",
          bodyParams: { title: row.title, step: step.name },
          title: `Approval requested: ${row.title}`,
          message: `Your decision is needed for "${row.title}" in step "${step.name}".`,
          actionUrl: "/admin/approvals/requests",
        });
      }
    }
    await insertWorkflowNotifications(tx, ctx, notifications);
    return row;
  });

  if (!created) {
    return problem.internal({
      detail: "The request was not stored",
      ...at(req),
    });
  }
  const [dto] = await toApprovalRequestDtos(db, ctx, [
    { request: created, workflow },
  ]);
  return Response.json({ data: dto }, { status: 201 });
});
