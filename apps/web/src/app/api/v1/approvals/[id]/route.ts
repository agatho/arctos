import { db, approvalWorkflow, approvalRequest } from "@grc/db";
import { updateApprovalWorkflowSchema } from "@grc/shared";
import { and, count, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  at,
  nonMembers,
  readJsonBody,
  toWorkflowDto,
} from "@/lib/admin-workflows";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One approval workflow definition.

type Params = { params: Promise<{ id: string }> };

async function loadWorkflow(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(approvalWorkflow)
    .where(and(eq(approvalWorkflow.id, id), eq(approvalWorkflow.orgId, orgId)));
  return row;
}

// GET /api/v1/approvals/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const row = await loadWorkflow(ctx.orgId, id);
  if (!row) {
    return problem.notFound({
      detail: "Approval workflow not found",
      ...at(req),
    });
  }
  return Response.json({ data: toWorkflowDto(row) });
});

// PATCH /api/v1/approvals/:id — edit or (de)activate a workflow
//
// Changing the steps of a workflow that has pending requests would re-number
// the steps those requests are on; that is refused, deactivating is not.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateApprovalWorkflowSchema.parse(await readJsonBody(req));

  const existing = await loadWorkflow(ctx.orgId, id);
  if (!existing) {
    return problem.notFound({
      detail: "Approval workflow not found",
      ...at(req),
    });
  }

  if (body.steps) {
    const strangers = await nonMembers(
      db,
      ctx.orgId,
      body.steps.flatMap((s) => s.approverIds),
    );
    if (strangers.length > 0) {
      return problem.validation({
        ...at(req),
        detail: "Named approvers must be members of the organisation",
        errors: strangers.map((uid) => ({
          path: "steps",
          message: `Not a member: ${uid}`,
        })),
      });
    }
  }

  if (body.steps !== undefined || body.workflowType !== undefined) {
    const [{ value: pending }] = await db
      .select({ value: count() })
      .from(approvalRequest)
      .where(
        and(
          eq(approvalRequest.workflowId, id),
          eq(approvalRequest.orgId, ctx.orgId),
          eq(approvalRequest.status, "pending"),
        ),
      );
    if (pending > 0) {
      return problem.conflict({
        detail:
          "The workflow has pending requests; its steps and type cannot change until they are decided or cancelled",
        ...at(req),
      });
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(approvalWorkflow)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.workflowType !== undefined
          ? { workflowType: body.workflowType }
          : {}),
        ...(body.entityType !== undefined
          ? { entityType: body.entityType }
          : {}),
        ...(body.steps !== undefined ? { steps: body.steps } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      })
      .where(
        and(eq(approvalWorkflow.id, id), eq(approvalWorkflow.orgId, ctx.orgId)),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated ? toWorkflowDto(updated) : null });
});

// DELETE /api/v1/approvals/:id — only a workflow no request has used
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const existing = await loadWorkflow(ctx.orgId, id);
  if (!existing) {
    return problem.notFound({
      detail: "Approval workflow not found",
      ...at(req),
    });
  }

  const [{ value: used }] = await db
    .select({ value: count() })
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.workflowId, id),
        eq(approvalRequest.orgId, ctx.orgId),
      ),
    );
  if (used > 0) {
    return problem.conflict({
      detail:
        "Requests have run through this workflow; deactivate it instead of deleting it, so their history keeps its definition",
      ...at(req),
    });
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(approvalWorkflow)
      .where(
        and(eq(approvalWorkflow.id, id), eq(approvalWorkflow.orgId, ctx.orgId)),
      );
  });
  return Response.json({ data: { id, deleted: true } });
});
