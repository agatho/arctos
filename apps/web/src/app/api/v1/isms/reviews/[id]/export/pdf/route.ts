// GET /api/v1/isms/reviews/[id]/export/pdf
//
// Minutes of the management review (ISO 27001 9.3.3) as a PDF: title, date,
// period, participants, every review item with its decision and linked
// action, signature lines. Uses the pdfkit-based structured PDF pipeline
// (lib/pdf.ts). [OP-497] The document model is built in the requester's
// language by lib/reports/management-review-pdf.ts.

import {
  db,
  managementReview,
  managementReviewItem,
  workItem,
  organization,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, asc, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { buildManagementReviewPdfReport } from "@/lib/reports/management-review-pdf";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const reviewRows = await db
    .select()
    .from(managementReview)
    .where(
      and(eq(managementReview.id, id), eq(managementReview.orgId, ctx.orgId)),
    );
  const review = reviewRows[0];
  if (!review) {
    return Response.json({ error: "Review not found" }, { status: 404 });
  }

  const participantIds = review.participantIds ?? [];
  const personIds = [
    ...new Set(
      [review.chairId, ...participantIds].filter((v): v is string =>
        Boolean(v),
      ),
    ),
  ];

  const [orgRows, personRows, itemRows] = await Promise.all([
    db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, ctx.orgId)),
    personIds.length > 0
      ? db
          .select({ id: user.id, name: user.name, email: user.email })
          .from(user)
          .where(inArray(user.id, personIds))
      : Promise.resolve(
          [] as Array<{ id: string; name: string | null; email: string }>,
        ),
    db
      .select({
        category: managementReviewItem.category,
        content: managementReviewItem.content,
        decision: managementReviewItem.decision,
        actionElementId: workItem.elementId,
        actionName: workItem.name,
        actionStatus: workItem.status,
      })
      .from(managementReviewItem)
      .leftJoin(
        workItem,
        eq(managementReviewItem.actionWorkItemId, workItem.id),
      )
      .where(
        and(
          eq(managementReviewItem.orgId, ctx.orgId),
          eq(managementReviewItem.reviewId, id),
        ),
      )
      .orderBy(
        asc(managementReviewItem.sortOrder),
        asc(managementReviewItem.createdAt),
      ),
  ]);

  const personById = new Map(personRows.map((p) => [p.id, p]));
  const displayName = (uid: string): string => {
    const p = personById.get(uid);
    return p?.name || p?.email || uid;
  };

  const chairName = review.chairId ? displayName(review.chairId) : "—";
  const participantNames = participantIds.map((pid) => displayName(pid));

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  return renderStructuredPdfResponse(
    buildManagementReviewPdfReport(
      {
        orgName: orgRows[0]?.name,
        review,
        chairName,
        participantNames,
        items: itemRows,
      },
      locale,
      timeZone,
    ),
    `management_review_${review.reviewDate}`,
  );
});
