// [OP-470] Shared pieces of the platform administration workflow routes
// (approvals, review cycles, content requests, data links, data quality,
// messaging integrations, reminder rules).

import {
  notification,
  user,
  userOrganizationRole,
  type approvalWorkflow,
  type reminderRule,
} from "@grc/db";
import { parseApprovalSteps, type ApprovalStep } from "@grc/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { ApiContext } from "@/lib/api";
import { getRequestId } from "@/lib/api-errors";
import type { DbReader, DbTransaction } from "@/lib/db-types";

/** `requestId` and `instance` for a problem+json answer to `req`. */
export function at(req: Request): { requestId: string; instance: string } {
  return { requestId: getRequestId(req), instance: req.url };
}

/** Holds the organisation's `admin` role (the role the admin pages need). */
export function isOrgAdmin(ctx: ApiContext): boolean {
  return (ctx.roles ?? []).includes("admin");
}

/**
 * The request body, or `undefined` when it is not JSON. Handing `undefined`
 * to a Zod object schema yields the ordinary 422 instead of a 500 from a
 * SyntaxError.
 */
export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/** Today as YYYY-MM-DD (UTC), for comparisons with `date` columns. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** `{ id → { name, email } }` for the users referenced by a listing. */
export async function loadUserNames(
  reader: DbReader,
  ids: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, { name: string; email: string }>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  const out = new Map<string, { name: string; email: string }>();
  if (unique.length === 0) return out;
  const rows = await reader
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, unique));
  for (const row of rows) {
    out.set(row.id, { name: row.name ?? row.email, email: row.email });
  }
  return out;
}

export interface WorkflowNotification {
  userId: string;
  type:
    | "approval_request"
    | "status_change"
    | "escalation"
    | "task_assigned"
    | "deadline_approaching";
  entityType: "approval_request" | "review_cycle" | "content_request";
  entityId: string;
  templateKey: string;
  bodyKey: string;
  bodyParams: Record<string, string | number>;
  /** Fallback text for readers that do not resolve `bodyKey`. */
  title: string;
  message: string;
  actionUrl: string;
}

/**
 * In-app notification with mail (`channel: "both"`). The body is resolved
 * from `bodyKey` in the recipient's language when it is read; `title` and
 * `message` are the stored fallback.
 */
export async function insertWorkflowNotifications(
  tx: DbTransaction,
  ctx: ApiContext,
  items: readonly WorkflowNotification[],
): Promise<void> {
  const rows = items
    .filter((n) => n.userId !== ctx.userId)
    .map((n) => ({
      userId: n.userId,
      orgId: ctx.orgId,
      type: n.type,
      entityType: n.entityType,
      entityId: n.entityId,
      title: n.title.slice(0, 500),
      message: n.message,
      channel: "both" as const,
      templateKey: n.templateKey,
      templateData: {
        bodyKey: n.bodyKey,
        bodyParams: n.bodyParams,
        actionUrl: n.actionUrl,
      },
      createdBy: ctx.userId,
    }));
  if (rows.length === 0) return;
  await tx.insert(notification).values(rows);
}

/** Shape the approval pages read for a workflow definition. */
export function toWorkflowDto(row: typeof approvalWorkflow.$inferSelect) {
  const steps = parseApprovalSteps(row.steps);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.workflowType,
    entityType: row.entityType,
    steps,
    stepsCount: steps.length,
    active: row.isActive,
    createdAt: row.createdAt,
  };
}

/**
 * Users who may decide `steps`: the named approvers plus every member of the
 * organisation holding a step's role. Used to address notifications; the
 * decision itself re-checks eligibility.
 */
export async function approverUserIds(
  reader: DbReader,
  orgId: string,
  steps: readonly ApprovalStep[],
): Promise<string[]> {
  const ids = new Set<string>();
  const roles = new Set<string>();
  for (const step of steps) {
    for (const id of step.approverIds) ids.add(id);
    if (step.role) roles.add(step.role);
  }
  if (roles.size > 0) {
    const rows = await reader
      .select({ userId: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.orgId, orgId),
          inArray(userOrganizationRole.role, [...roles] as Array<
            (typeof userOrganizationRole.$inferSelect)["role"]
          >),
          isNull(userOrganizationRole.deletedAt),
        ),
      );
    for (const row of rows) ids.add(row.userId);
  }
  return [...ids];
}

/** Ids from `ids` that are not members of the organisation. */
export async function nonMembers(
  reader: DbReader,
  orgId: string,
  ids: ReadonlyArray<string | null | undefined>,
): Promise<string[]> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return [];
  const rows = await reader
    .select({ userId: userOrganizationRole.userId })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.orgId, orgId),
        inArray(userOrganizationRole.userId, unique),
        isNull(userOrganizationRole.deletedAt),
      ),
    );
  const members = new Set(rows.map((r) => r.userId));
  return unique.filter((id) => !members.has(id));
}

/** Shape the reminder page reads for a rule. */
export function toReminderRuleDto(row: typeof reminderRule.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    entityType: row.entityType,
    conditionType: row.conditionType,
    conditionField: row.conditionField,
    conditionValue: row.conditionValue,
    channel: row.channel,
    template: row.template,
    isActive: row.isActive,
    lastExecuted: row.lastExecuted,
    createdAt: row.createdAt,
  };
}
