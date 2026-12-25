// [OP-472] Shared read model of `evidence_request` for the list and detail
// routes: one projection (with the requester, the assignee and the control
// reference resolved) and one mapper to the shape the page reads.

import { db, evidenceRequest, control, workItem, user } from "@grc/db";
import { displayEvidenceRequestStatus } from "@grc/shared";
import { alias } from "drizzle-orm/pg-core";
import { eq, type SQL } from "drizzle-orm";

const requester = alias(user, "requester");
const assignee = alias(user, "assignee");

/** Does the caller hold one of these roles in the current organisation? */
export function hasOrgRole(
  ctx: { roles?: string[] },
  ...roles: string[]
): boolean {
  return roles.some((r) => ctx.roles?.includes(r) ?? false);
}

/** Today as an ISO date (UTC), the reference for "overdue". */
export function isoToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function selectEvidenceRequests(where: SQL | undefined) {
  return db
    .select({
      id: evidenceRequest.id,
      title: evidenceRequest.title,
      description: evidenceRequest.description,
      controlId: evidenceRequest.controlId,
      controlTitle: control.title,
      controlElementId: workItem.elementId,
      auditId: evidenceRequest.auditId,
      requestedById: evidenceRequest.requestedBy,
      requestedByName: requester.name,
      requestedFromId: evidenceRequest.requestedFrom,
      requestedFromName: assignee.name,
      dueDate: evidenceRequest.dueDate,
      priority: evidenceRequest.priority,
      status: evidenceRequest.status,
      evidenceId: evidenceRequest.evidenceId,
      responseNote: evidenceRequest.responseNote,
      respondedAt: evidenceRequest.respondedAt,
      reminderCount: evidenceRequest.reminderCount,
      lastReminder: evidenceRequest.lastReminder,
      createdAt: evidenceRequest.createdAt,
    })
    .from(evidenceRequest)
    .leftJoin(control, eq(control.id, evidenceRequest.controlId))
    .leftJoin(workItem, eq(workItem.id, control.workItemId))
    .leftJoin(requester, eq(requester.id, evidenceRequest.requestedBy))
    .leftJoin(assignee, eq(assignee.id, evidenceRequest.requestedFrom))
    .where(where);
}

type EvidenceRequestRow = Awaited<
  ReturnType<typeof selectEvidenceRequests>
>[number];

export function toEvidenceRequestDto(row: EvidenceRequestRow, today: string) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    controlId: row.controlId,
    // The work-item element id (CTL…) where there is one, else the title.
    controlRef: row.controlElementId ?? row.controlTitle ?? "",
    controlTitle: row.controlTitle,
    auditId: row.auditId,
    requestedById: row.requestedById,
    requestedBy: row.requestedByName ?? "",
    requestedFromId: row.requestedFromId,
    requestedFromName: row.requestedFromName,
    deadline: row.dueDate,
    priority: row.priority ?? "medium",
    status: displayEvidenceRequestStatus(row.status, row.dueDate, today),
    evidenceId: row.evidenceId,
    responseNote: row.responseNote,
    respondedAt: row.respondedAt,
    reminderCount: row.reminderCount ?? 0,
    lastReminder: row.lastReminder,
    createdAt: row.createdAt,
  };
}
