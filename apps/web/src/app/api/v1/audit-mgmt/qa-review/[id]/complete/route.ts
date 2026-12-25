import { db, auditQaReview, auditQaChecklistItem } from "@grc/db";
import { computeQaScore } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { loadReviewForReviewer } from "@/lib/qa-review-access";

const completeSchema = z.object({
  observations: z.string().max(10000).optional(),
});

// POST /api/v1/audit-mgmt/qa-review/:id/complete
//
// [OP-374] Completes a QA review with the weighted score of computeQaScore.
// Every item must be assessed first (not_applicable counts as assessed):
// computeQaScore deliberately scores only the assessed items, so completing
// with one item ticked would publish a green rating for a review that was
// never done. The score is computed here from the stored checklist, never
// taken from the client.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = completeSchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const access = await loadReviewForReviewer(ctx.orgId, ctx.userId, id);
  if (access.refusal) return access.refusal;

  const items = await db
    .select({
      compliance: auditQaChecklistItem.compliance,
      weight: auditQaChecklistItem.weight,
    })
    .from(auditQaChecklistItem)
    .where(eq(auditQaChecklistItem.qaReviewId, id));
  const result = computeQaScore(items);
  if (result.total === 0 || result.assessed < result.total) {
    return Response.json(
      {
        error: "Every checklist item must be assessed before completion",
        detailCode: "qa_checklist_incomplete",
        assessed: result.assessed,
        total: result.total,
      },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditQaReview)
      .set({
        status: "completed",
        overallScore: result.score,
        rating: result.rating,
        observations: body.data.observations ?? access.review.observations,
        completedAt: new Date(),
      })
      .where(
        and(eq(auditQaReview.id, id), ne(auditQaReview.status, "completed")),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json({ error: "QA review is completed" }, { status: 409 });
  }

  return Response.json({ data: updated });
});
