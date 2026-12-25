// [OP-470] Reading review cycles the way the review-cycle page shows them.

import { lookupWorkflowEntityLabels, type reviewCycle } from "@grc/db";
import { parseReviewers } from "@grc/shared";
import type { ApiContext } from "@/lib/api";
import type { DbReader } from "@/lib/db-types";
import { loadUserNames } from "@/lib/admin-workflows";

type ReviewCycleRow = typeof reviewCycle.$inferSelect;

/**
 * May the caller decide `row` now? The reviewer whose turn it is — and, once
 * the cycle has been escalated, the person it was escalated to.
 */
export function canDecideReviewCycle(
  ctx: ApiContext,
  row: ReviewCycleRow,
): boolean {
  if (row.status !== "in_review" && row.status !== "escalated") return false;
  const reviewers = parseReviewers(row.reviewers);
  const current = reviewers[row.currentReviewerIndex ?? 0];
  if (current === ctx.userId) return true;
  return row.status === "escalated" && row.escalationTo === ctx.userId;
}

export async function toReviewCycleDtos(
  reader: DbReader,
  ctx: ApiContext,
  rows: readonly ReviewCycleRow[],
) {
  const reviewerLists = rows.map((r) => parseReviewers(r.reviewers));
  const [users, labels] = await Promise.all([
    loadUserNames(reader, [
      ...reviewerLists.flat(),
      ...rows.map((r) => r.escalationTo),
      ...rows.map((r) => r.createdBy),
    ]),
    lookupWorkflowEntityLabels(
      reader,
      ctx.orgId,
      rows.map((r) => ({ entityType: r.entityType, entityId: r.entityId })),
    ),
  ]);
  return rows.map((row, i) => {
    const reviewers = reviewerLists[i] ?? [];
    const index = row.currentReviewerIndex ?? 0;
    const open = row.status === "in_review" || row.status === "escalated";
    return {
      id: row.id,
      name: row.name,
      entityType: row.entityType,
      entityId: row.entityId,
      entityName: labels.get(`${row.entityType}:${row.entityId}`) ?? null,
      reviewers: reviewers.map((userId) => ({
        userId,
        name: users.get(userId)?.name ?? null,
      })),
      reviewerCount: reviewers.length,
      currentReviewerIndex: index,
      currentReviewerName: open
        ? (users.get(reviewers[index] ?? "")?.name ?? null)
        : null,
      status: row.status,
      deadline: row.dueDate,
      escalationDays: row.escalationDays ?? 5,
      escalationTo: row.escalationTo,
      escalationToName: row.escalationTo
        ? (users.get(row.escalationTo)?.name ?? null)
        : null,
      createdByName: users.get(row.createdBy)?.name ?? null,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      createdAt: row.createdAt,
      canDecide: canDecideReviewCycle(ctx, row),
    };
  });
}
