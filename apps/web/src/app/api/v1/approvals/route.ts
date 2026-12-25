import { db, approvalWorkflow } from "@grc/db";
import { createApprovalWorkflowSchema } from "@grc/shared";
import { and, count, desc, eq } from "drizzle-orm";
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
  nonMembers,
  readJsonBody,
  toWorkflowDto,
} from "@/lib/admin-workflows";
import { problem } from "@/lib/api-errors";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Approval workflow definitions — the templates approval requests
// run through. Platform administration: organisation admins only.

const listQuerySchema = z.object({
  active: z.enum(["true", "false"]).optional(),
});

// GET /api/v1/approvals — workflow definitions of the organisation
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = listQuerySchema.parse(searchParamsToObject(searchParams));
  const where = and(
    eq(approvalWorkflow.orgId, ctx.orgId),
    q.active ? eq(approvalWorkflow.isActive, q.active === "true") : undefined,
  );

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(approvalWorkflow)
      .where(where)
      .orderBy(desc(approvalWorkflow.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(approvalWorkflow).where(where),
  ]);

  return paginatedResponse(rows.map(toWorkflowDto), total, page, limit);
});

// POST /api/v1/approvals — create a workflow definition
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createApprovalWorkflowSchema.parse(await readJsonBody(req));
  const strangers = await nonMembers(
    db,
    ctx.orgId,
    body.steps.flatMap((s) => s.approverIds),
  );
  if (strangers.length > 0) {
    return problem.validation({
      ...at(req),
      detail: "Named approvers must be members of the organisation",
      errors: strangers.map((id) => ({
        path: "steps",
        message: `Not a member: ${id}`,
      })),
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(approvalWorkflow)
      .values({
        orgId: ctx.orgId,
        name: body.name,
        description: body.description ?? null,
        workflowType: body.workflowType,
        entityType: body.entityType ?? null,
        steps: body.steps,
        isActive: body.isActive,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    { data: created ? toWorkflowDto(created) : null },
    { status: 201 },
  );
});
