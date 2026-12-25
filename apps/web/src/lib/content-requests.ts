// [OP-470] Reading content requests the way the content-request page shows
// them.

import { contentRequest, lookupWorkflowEntityLabels } from "@grc/db";
import { contentRequestDisplayStatus, parseRequestedFields } from "@grc/shared";
import { and, eq, or, type SQL } from "drizzle-orm";
import type { ApiContext } from "@/lib/api";
import type { DbReader } from "@/lib/db-types";
import { isOrgAdmin, loadUserNames, todayIso } from "@/lib/admin-workflows";

type ContentRequestRow = typeof contentRequest.$inferSelect;

const OPEN = new Set(["pending", "in_progress"]);

/** Rows the caller may see: all for admins, else requester or recipient. */
export function contentRequestScope(ctx: ApiContext): SQL | undefined {
  return and(
    eq(contentRequest.orgId, ctx.orgId),
    isOrgAdmin(ctx)
      ? undefined
      : or(
          eq(contentRequest.requestedFrom, ctx.userId),
          eq(contentRequest.requestedBy, ctx.userId),
        ),
  );
}

export function isOpenContentRequest(row: ContentRequestRow): boolean {
  return OPEN.has(row.status);
}

export async function toContentRequestDtos(
  reader: DbReader,
  ctx: ApiContext,
  rows: readonly ContentRequestRow[],
) {
  const [users, labels] = await Promise.all([
    loadUserNames(reader, [
      ...rows.map((r) => r.requestedBy),
      ...rows.map((r) => r.requestedFrom),
    ]),
    lookupWorkflowEntityLabels(
      reader,
      ctx.orgId,
      rows.map((r) => ({ entityType: r.entityType, entityId: r.entityId })),
    ),
  ]);
  const today = todayIso();
  const admin = isOrgAdmin(ctx);
  return rows.map((row) => {
    const open = isOpenContentRequest(row);
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      entityType: row.entityType,
      entityId: row.entityId,
      entityName:
        row.entityType && row.entityId
          ? (labels.get(`${row.entityType}:${row.entityId}`) ?? null)
          : null,
      requestedBy: row.requestedBy,
      requestedByName: users.get(row.requestedBy)?.name ?? null,
      requestedFrom: row.requestedFrom,
      recipientName: users.get(row.requestedFrom)?.name ?? null,
      deadline: row.dueDate,
      priority: row.priority ?? "medium",
      status: contentRequestDisplayStatus(row.status, row.dueDate, today),
      requestedFields: parseRequestedFields(row.requestedFields),
      responseData: row.responseData ?? {},
      respondedAt: row.respondedAt,
      reminderCount: row.reminderCount ?? 0,
      createdAt: row.createdAt,
      canRespond: open && row.requestedFrom === ctx.userId,
      canManage: open && (admin || row.requestedBy === ctx.userId),
    };
  });
}
