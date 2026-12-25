// [OP-374] Shared guard of the QA review write routes.
//
// Only the assigned reviewer assesses and completes a QA review: the route
// that assigns one checks the reviewer's independence from the engagement
// team (IIA 1130), and that check means nothing if someone else, an engaged
// auditor included, can fill in the checklist afterwards. A completed review
// is final.

import { db, auditQaReview } from "@grc/db";
import { and, eq } from "drizzle-orm";

export async function loadReviewForReviewer(
  orgId: string,
  userId: string,
  id: string,
): Promise<
  | { review: typeof auditQaReview.$inferSelect; refusal?: undefined }
  | { review?: undefined; refusal: Response }
> {
  const [review] = await db
    .select()
    .from(auditQaReview)
    .where(and(eq(auditQaReview.id, id), eq(auditQaReview.orgId, orgId)));
  if (!review) {
    return {
      refusal: Response.json({ error: "QA review not found" }, { status: 404 }),
    };
  }
  if (review.reviewerId !== userId) {
    return {
      refusal: Response.json(
        { error: "Only the assigned QA reviewer can assess this review" },
        { status: 403 },
      ),
    };
  }
  if (review.status === "completed") {
    return {
      refusal: Response.json(
        { error: "QA review is completed" },
        { status: 409 },
      ),
    };
  }
  return { review };
}
