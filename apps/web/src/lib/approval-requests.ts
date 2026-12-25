// [OP-470] Reading approval requests the way the approval pages show them.

import {
  approvalDecision,
  approvalRequest,
  approvalWorkflow,
  lookupWorkflowEntityLabels,
} from "@grc/db";
import {
  isEligibleApprover,
  openApprovalSteps,
  parseApprovalSteps,
  type ApprovalStep,
} from "@grc/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { ApiContext } from "@/lib/api";
import type { DbReader } from "@/lib/db-types";
import { isOrgAdmin, loadUserNames } from "@/lib/admin-workflows";

interface ApprovalRequestRow {
  request: typeof approvalRequest.$inferSelect;
  workflow: typeof approvalWorkflow.$inferSelect | null;
}

/** Requests joined with their workflow, by id or by an org-wide filter. */
export function selectApprovalRequests(reader: DbReader) {
  return reader
    .select({ request: approvalRequest, workflow: approvalWorkflow })
    .from(approvalRequest)
    .leftJoin(
      approvalWorkflow,
      eq(approvalWorkflow.id, approvalRequest.workflowId),
    );
}

/** Approved step numbers per request (parallel workflows need them). */
export async function approvedStepsByRequest(
  reader: DbReader,
  requestIds: readonly string[],
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (requestIds.length === 0) return out;
  const rows = await reader
    .select({
      requestId: approvalDecision.requestId,
      stepNumber: approvalDecision.stepNumber,
    })
    .from(approvalDecision)
    .where(
      and(
        inArray(approvalDecision.requestId, [...requestIds]),
        eq(approvalDecision.decision, "approved"),
      ),
    );
  for (const row of rows) {
    const list = out.get(row.requestId) ?? [];
    list.push(row.stepNumber);
    out.set(row.requestId, list);
  }
  return out;
}

/** Steps of a request the caller may decide right now. */
export function decidableSteps(
  ctx: ApiContext,
  row: ApprovalRequestRow,
  steps: readonly ApprovalStep[],
  approved: readonly number[],
): number[] {
  if (row.request.status !== "pending") return [];
  // Segregation of duties: nobody approves their own request.
  if (row.request.requestedBy === ctx.userId) return [];
  const roles = ctx.roles ?? [];
  return openApprovalSteps(
    row.workflow?.workflowType ?? "sequential",
    steps.length,
    row.request.currentStep,
    approved,
  ).filter((n) => {
    const step = steps[n];
    return step !== undefined && isEligibleApprover(step, ctx.userId, roles);
  });
}

export async function toApprovalRequestDtos(
  reader: DbReader,
  ctx: ApiContext,
  rows: readonly ApprovalRequestRow[],
) {
  const ids = rows.map((r) => r.request.id);
  const [approved, users, labels] = await Promise.all([
    approvedStepsByRequest(reader, ids),
    loadUserNames(
      reader,
      rows.map((r) => r.request.requestedBy),
    ),
    lookupWorkflowEntityLabels(
      reader,
      ctx.orgId,
      rows.map((r) => ({
        entityType: r.request.entityType,
        entityId: r.request.entityId,
      })),
    ),
  ]);
  const admin = isOrgAdmin(ctx);

  return rows.map((row) => {
    const r = row.request;
    const steps = parseApprovalSteps(row.workflow?.steps);
    const approvedSteps = approved.get(r.id) ?? [];
    const open =
      r.status === "pending"
        ? openApprovalSteps(
            row.workflow?.workflowType ?? "sequential",
            steps.length,
            r.currentStep,
            approvedSteps,
          )
        : [];
    const requester = users.get(r.requestedBy);
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      entityType: r.entityType,
      entityId: r.entityId,
      entityName: labels.get(`${r.entityType}:${r.entityId}`) ?? null,
      workflowId: r.workflowId,
      workflowName: row.workflow?.name ?? null,
      workflowType: row.workflow?.workflowType ?? null,
      stepsCount: steps.length,
      approvedSteps: approvedSteps.length,
      currentStep:
        open.length > 0
          ? open.map((n) => steps[n]?.name ?? `#${n + 1}`).join(", ")
          : null,
      requesterName: requester?.name ?? null,
      requesterEmail: requester?.email ?? null,
      dueDate: r.dueDate,
      status: r.status,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
      canDecide: decidableSteps(ctx, row, steps, approvedSteps).length > 0,
      canCancel:
        r.status === "pending" && (admin || r.requestedBy === ctx.userId),
    };
  });
}
