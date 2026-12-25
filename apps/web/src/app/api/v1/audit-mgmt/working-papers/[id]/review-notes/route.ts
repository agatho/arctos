import { db, auditWorkingPaper, auditWpReviewNote } from "@grc/db";
import { createReviewNoteSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/audit-mgmt/working-papers/:id/review-notes
//
// [OP-376] A reviewer's note on a working paper under review. There was no
// route for review notes. Notes are written during review (status
// in_review, 409 otherwise) and not by the preparer (403): a note is the
// reviewer's instrument. A note that requires action or blocks keeps the
// paper from being marked reviewed until it is addressed or closed.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = createReviewNoteSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [paper] = await db
    .select({
      status: auditWorkingPaper.status,
      preparedBy: auditWorkingPaper.preparedBy,
    })
    .from(auditWorkingPaper)
    .where(
      and(eq(auditWorkingPaper.id, id), eq(auditWorkingPaper.orgId, ctx.orgId)),
    );
  if (!paper) {
    return Response.json({ error: "Working paper not found" }, { status: 404 });
  }
  if (paper.status !== "in_review") {
    return Response.json(
      {
        error: `Review notes are written during review; paper is ${paper.status}`,
        detailCode: "status_precondition",
      },
      { status: 409 },
    );
  }
  if (paper.preparedBy === ctx.userId) {
    return Response.json(
      {
        error: "The preparer cannot write review notes on their own paper",
        detailCode: "segregation_of_duties",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditWpReviewNote)
      .values({
        workingPaperId: id,
        section: body.data.section,
        noteText: body.data.noteText,
        severity: body.data.severity,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
