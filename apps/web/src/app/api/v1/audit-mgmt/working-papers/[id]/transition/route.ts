import { db, auditWorkingPaper, auditWpReviewNote } from "@grc/db";
import { isValidWpTransition, wpTransitionSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/audit-mgmt/working-papers/:id/transition
//
// [OP-376] Moves a working paper through its review workflow
// (WP_STATUS_TRANSITIONS: draft -> in_review -> reviewed -> approved, with
// needs_revision back to in_review). There was no route: every paper stayed
// a draft, and reviewed_by and approved_by were never written.
//
// Segregation of duties (IIA 2340, supervision of the engagement):
//   * reviewing (reviewed or needs_revision) is refused to the preparer;
//   * approving is refused to the preparer and to the reviewer;
//   * a paper is not marked reviewed while a review note that requires
//     action or blocks is still open.
// The reviewer and approver are the caller, never taken from the body.
// The update is conditional on the status read, so two concurrent
// transitions cannot both apply.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = wpTransitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const next = body.data.newStatus;

  const [paper] = await db
    .select({
      status: auditWorkingPaper.status,
      preparedBy: auditWorkingPaper.preparedBy,
      reviewedBy: auditWorkingPaper.reviewedBy,
    })
    .from(auditWorkingPaper)
    .where(
      and(eq(auditWorkingPaper.id, id), eq(auditWorkingPaper.orgId, ctx.orgId)),
    );
  if (!paper) {
    return Response.json({ error: "Working paper not found" }, { status: 404 });
  }
  if (!isValidWpTransition(paper.status, next)) {
    return Response.json(
      { error: `Transition from ${paper.status} to ${next} is not allowed` },
      { status: 409 },
    );
  }

  const reviewing = next === "reviewed" || next === "needs_revision";
  if (reviewing && paper.preparedBy === ctx.userId) {
    return Response.json(
      {
        error: "The preparer cannot review their own working paper",
        detailCode: "segregation_of_duties",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }
  if (
    next === "approved" &&
    (paper.preparedBy === ctx.userId || paper.reviewedBy === ctx.userId)
  ) {
    return Response.json(
      {
        error:
          "The approver must be neither the preparer nor the reviewer of the working paper",
        detailCode: "segregation_of_duties",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }
  if (next === "reviewed") {
    const open = await db
      .select({ id: auditWpReviewNote.id })
      .from(auditWpReviewNote)
      .where(
        and(
          eq(auditWpReviewNote.workingPaperId, id),
          eq(auditWpReviewNote.status, "open"),
          inArray(auditWpReviewNote.severity, ["requires_action", "blocking"]),
        ),
      );
    if (open.length > 0) {
      return Response.json(
        {
          error:
            "Open review notes require action before the paper is reviewed",
          detailCode: "open_review_notes",
          code: "open_review_notes",
          openNotes: open.length,
        },
        { status: 409 },
      );
    }
  }

  const now = new Date();
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditWorkingPaper)
      .set({
        status: next,
        updatedAt: now,
        ...(reviewing ? { reviewedBy: ctx.userId, reviewedAt: now } : {}),
        ...(next === "approved"
          ? { approvedBy: ctx.userId, approvedAt: now }
          : {}),
      })
      .where(
        and(
          eq(auditWorkingPaper.id, id),
          eq(auditWorkingPaper.status, paper.status),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      {
        error: "The working paper changed in the meantime; reload it",
        detailCode: "concurrent_change",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
