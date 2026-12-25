// [OP-394] Governance lifecycle of EAM architecture elements, shared by
// POST /eam/governance/publish (one element) and /eam/governance/bulk.
//
// Before: the single route allowed approved -> "published", a status no
// action leads to, so an approved element could never be archived; its
// comment said an admin may always approve, its code refused every admin who
// was not the examiner. The bulk route checked nothing at all: any element
// went to any status (archived back to draft, draft straight to approved),
// without examiner, without the rejection reason.

import { db, architectureElement, eamGovernanceLog } from "@grc/db";
import { and, desc, eq, inArray } from "drizzle-orm";

import { withAuditContext, type ApiContext } from "@/lib/api";

type GovernanceAction =
  "publish" | "approve" | "reject" | "archive" | "change_to_suggestion";

/** Which statuses each action leaves from, and where it leads. */
const TRANSITIONS: Record<GovernanceAction, { from: string[]; to: string }> = {
  // "publish" submits the element for review.
  publish: { from: ["draft", "rejected"], to: "pending_review" },
  approve: { from: ["pending_review"], to: "approved" },
  reject: { from: ["pending_review"], to: "rejected" },
  // "published" is accepted as a source for rows written by the old map.
  archive: { from: ["approved", "published"], to: "archived" },
  change_to_suggestion: {
    from: ["pending_review", "approved", "published", "rejected"],
    to: "draft",
  },
};

interface GovernanceOutcome {
  elementId: string;
  success: boolean;
  fromStatus?: string;
  toStatus?: string;
  error?: string;
}

/**
 * Applies `action` to each element of the organisation. An element that may
 * not take the step is reported and left unchanged; the others change in one
 * transaction with their log rows.
 */
export async function applyGovernanceAction(
  ctx: ApiContext,
  elementIds: string[],
  action: GovernanceAction,
  justification: string | undefined,
): Promise<GovernanceOutcome[]> {
  const step = TRANSITIONS[action];
  const isAdmin = (ctx.roles ?? []).includes("admin");

  const elements = await db
    .select({
      id: architectureElement.id,
      type: architectureElement.type,
      governanceStatus: architectureElement.governanceStatus,
      examinerId: architectureElement.examinerId,
    })
    .from(architectureElement)
    .where(
      and(
        eq(architectureElement.orgId, ctx.orgId),
        inArray(architectureElement.id, elementIds),
      ),
    );
  const byId = new Map(elements.map((e) => [e.id, e]));

  // Who submitted each element for review: four eyes on approve and reject.
  const submitter = new Map<string, string>();
  if (action === "approve" || action === "reject") {
    const logs = await db
      .select({
        elementId: eamGovernanceLog.elementId,
        performedBy: eamGovernanceLog.performedBy,
      })
      .from(eamGovernanceLog)
      .where(
        and(
          eq(eamGovernanceLog.orgId, ctx.orgId),
          inArray(eamGovernanceLog.elementId, elementIds),
          eq(eamGovernanceLog.toStatus, "pending_review"),
        ),
      )
      .orderBy(desc(eamGovernanceLog.performedAt));
    for (const l of logs) {
      if (l.performedBy && !submitter.has(l.elementId)) {
        submitter.set(l.elementId, l.performedBy);
      }
    }
  }

  const outcomes: GovernanceOutcome[] = [];
  const allowed: Array<{ id: string; type: string; from: string }> = [];
  for (const id of elementIds) {
    const el = byId.get(id);
    if (!el) {
      outcomes.push({ elementId: id, success: false, error: "not_found" });
      continue;
    }
    const from = el.governanceStatus ?? "draft";
    let error: string | undefined;
    if (!step.from.includes(from)) {
      error = `cannot ${action} an element in status '${from}'`;
    } else if (action === "approve" || action === "reject") {
      if (!isAdmin && el.examinerId !== ctx.userId) {
        error = "only the examiner or an admin can approve or reject";
      } else if (submitter.get(id) === ctx.userId) {
        error = "the person who submitted the element cannot review it";
      } else if (action === "reject" && !justification?.trim()) {
        error = "a justification is required for a rejection";
      }
    }
    if (error) {
      outcomes.push({ elementId: id, success: false, fromStatus: from, error });
      continue;
    }
    allowed.push({ id, type: el.type, from });
    outcomes.push({
      elementId: id,
      success: true,
      fromStatus: from,
      toStatus: step.to,
    });
  }

  if (allowed.length > 0) {
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(architectureElement)
        .set({ governanceStatus: step.to, updatedAt: new Date() })
        .where(
          and(
            eq(architectureElement.orgId, ctx.orgId),
            inArray(
              architectureElement.id,
              allowed.map((a) => a.id),
            ),
          ),
        );
      await tx.insert(eamGovernanceLog).values(
        allowed.map((a) => ({
          orgId: ctx.orgId,
          elementId: a.id,
          elementType: a.type,
          fromStatus: a.from,
          toStatus: step.to,
          action,
          performedBy: ctx.userId,
          justification,
        })),
      );
    });
  }
  return outcomes;
}
