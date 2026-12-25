import { db, auditWorkingPaper, auditWpReviewNote } from "@grc/db";
import { resolveReviewNoteSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/audit-mgmt/wp-review-notes/:id  { status }
//
// [OP-376] Resolves a review note. "addressed" is the preparer's answer
// (open -> addressed); "closed" is the reviewer's acceptance (open or
// addressed -> closed) and only the note's author or an admin closes a note
// (403 otherwise), so a preparer cannot clear the notes that hold the paper
// back. A closed note is final (409).
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = resolveReviewNoteSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const next = body.data.status;

  // The note has no org_id of its own; its tenant is its working paper's.
  const [note] = await db
    .select({
      status: auditWpReviewNote.status,
      createdBy: auditWpReviewNote.createdBy,
    })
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
  if (
    next === "closed" &&
    note.createdBy !== ctx.userId &&
    !(ctx.roles ?? []).includes("admin")
  ) {
    return Response.json(
      {
        error: "Only the author of the note or an admin can close it",
        detailCode: "not_record_owner",
      },
      { status: 403 },
    );
  }

  const from = next === "addressed" ? ["open"] : ["open", "addressed"];
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditWpReviewNote)
      .set({ status: next, resolvedBy: ctx.userId, resolvedAt: new Date() })
      .where(
        and(
          eq(auditWpReviewNote.id, id),
          inArray(auditWpReviewNote.status, from),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      {
        error: `Review note is ${note.status}; it cannot become ${next}`,
        detailCode: "invalid_transition",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
