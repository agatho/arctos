import { auditQaReview, auditQaChecklistItem } from "@grc/db";
import { updateQaChecklistSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, ne } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { loadReviewForReviewer } from "@/lib/qa-review-access";

class ItemNotInReview extends Error {}
class ReviewCompleted extends Error {}

// PATCH /api/v1/audit-mgmt/qa-review/:id/checklist
//
// [OP-374] Records the reviewer's assessment of checklist items. There was
// no route for it: a QA review could be assigned and never filled in. The
// first assessment moves the review from assigned to in_progress. Items of
// another review are refused with 422, and nothing of the request is saved.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = updateQaChecklistSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const access = await loadReviewForReviewer(ctx.orgId, ctx.userId, id);
  if (access.refusal) return access.refusal;

  const result = await withAuditContext(ctx, async (tx) => {
    // Conditional on the status, so a completion that commits between the
    // check above and this write cannot be followed by a changed checklist.
    const [moved] = await tx
      .update(auditQaReview)
      .set({ status: "in_progress" })
      .where(
        and(eq(auditQaReview.id, id), ne(auditQaReview.status, "completed")),
      )
      .returning({ id: auditQaReview.id });
    if (!moved) throw new ReviewCompleted();

    for (const item of body.data.items) {
      const [row] = await tx
        .update(auditQaChecklistItem)
        .set({
          compliance: item.compliance,
          reviewerComment: item.reviewerComment ?? null,
        })
        .where(
          and(
            eq(auditQaChecklistItem.id, item.id),
            eq(auditQaChecklistItem.qaReviewId, id),
          ),
        )
        .returning({ id: auditQaChecklistItem.id });
      if (!row) throw new ItemNotInReview();
    }
    return tx
      .select()
      .from(auditQaChecklistItem)
      .where(eq(auditQaChecklistItem.qaReviewId, id));
  }).catch((err: unknown) => {
    if (err instanceof ItemNotInReview || err instanceof ReviewCompleted) {
      return err;
    }
    throw err;
  });

  if (result instanceof ItemNotInReview) {
    return Response.json(
      { error: "Checklist item does not belong to this QA review" },
      { status: 422 },
    );
  }
  if (result instanceof ReviewCompleted) {
    return Response.json({ error: "QA review is completed" }, { status: 409 });
  }
  return Response.json({ data: result });
});
