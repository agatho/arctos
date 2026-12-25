import {
  db,
  auditWorkingPaper,
  auditWpReviewNote,
  auditWpReviewNoteReply,
} from "@grc/db";
import { createReviewNoteReplySchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/audit-mgmt/wp-review-notes/:id/replies
//
// [OP-376] A reply in the thread of a review note, typically the preparer
// explaining what was changed. Refused on a closed note (409).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = createReviewNoteReplySchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [note] = await db
    .select({ status: auditWpReviewNote.status })
    .from(auditWpReviewNote)
    .innerJoin(
      auditWorkingPaper,
      eq(auditWorkingPaper.id, auditWpReviewNote.workingPaperId),
    )
    .where(
      and(eq(auditWpReviewNote.id, id), eq(auditWorkingPaper.orgId, ctx.orgId)),
    );
  if (!note) {
    return Response.json({ error: "Review note not found" }, { status: 404 });
  }
  if (note.status === "closed") {
    return Response.json({ error: "Review note is closed" }, { status: 409 });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditWpReviewNoteReply)
      .values({
        reviewNoteId: id,
        replyText: body.data.replyText,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
