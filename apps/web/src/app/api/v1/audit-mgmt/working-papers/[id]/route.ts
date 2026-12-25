import {
  db,
  auditWorkingPaper,
  auditWpFolder,
  auditWpReviewNote,
  auditWpReviewNoteReply,
  user,
} from "@grc/db";
import { updateWorkingPaperSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

// Content is editable while the preparer works on it; once submitted for
// review it changes only after the reviewer sends it back.
const EDITABLE = ["draft", "needs_revision"];

// GET /api/v1/audit-mgmt/working-papers/:id
//
// [OP-376] One working paper with its folder and its review notes, each
// note with its replies and author names. There was no detail route.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [paper] = await db
    .select({
      paper: auditWorkingPaper,
      folderCode: auditWpFolder.code,
      folderTitle: auditWpFolder.title,
    })
    .from(auditWorkingPaper)
    .innerJoin(auditWpFolder, eq(auditWpFolder.id, auditWorkingPaper.folderId))
    .where(
      and(eq(auditWorkingPaper.id, id), eq(auditWorkingPaper.orgId, ctx.orgId)),
    );
  if (!paper) {
    return Response.json({ error: "Working paper not found" }, { status: 404 });
  }

  const notes = await db
    .select({
      note: auditWpReviewNote,
      authorName: user.name,
    })
    .from(auditWpReviewNote)
    .leftJoin(user, eq(user.id, auditWpReviewNote.createdBy))
    .where(eq(auditWpReviewNote.workingPaperId, id))
    .orderBy(asc(auditWpReviewNote.createdAt));

  const replies =
    notes.length === 0
      ? []
      : await db
          .select({
            reply: auditWpReviewNoteReply,
            authorName: user.name,
          })
          .from(auditWpReviewNoteReply)
          .leftJoin(user, eq(user.id, auditWpReviewNoteReply.createdBy))
          .where(
            inArray(
              auditWpReviewNoteReply.reviewNoteId,
              notes.map((n) => n.note.id),
            ),
          )
          .orderBy(asc(auditWpReviewNoteReply.createdAt));

  return Response.json({
    data: {
      ...paper.paper,
      folderCode: paper.folderCode,
      folderTitle: paper.folderTitle,
      reviewNotes: notes.map((n) => ({
        ...n.note,
        authorName: n.authorName,
        replies: replies
          .filter((r) => r.reply.reviewNoteId === n.note.id)
          .map((r) => ({ ...r.reply, authorName: r.authorName })),
      })),
    },
  });
});

// PATCH /api/v1/audit-mgmt/working-papers/:id
//
// [OP-376] Edits the content of a working paper while it is a draft or was
// sent back for revision (409 otherwise): a paper under review or reviewed
// must not change underneath its reviewer. The folder cannot be moved here.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = updateWorkingPaperSchema
    .omit({ folderId: true })
    .strict()
    .safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({ status: auditWorkingPaper.status })
    .from(auditWorkingPaper)
    .where(
      and(eq(auditWorkingPaper.id, id), eq(auditWorkingPaper.orgId, ctx.orgId)),
    );
  if (!existing) {
    return Response.json({ error: "Working paper not found" }, { status: 404 });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditWorkingPaper)
      .set({ ...body.data, updatedAt: new Date() })
      .where(
        and(
          eq(auditWorkingPaper.id, id),
          eq(auditWorkingPaper.orgId, ctx.orgId),
          inArray(auditWorkingPaper.status, EDITABLE),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      {
        error: `Working paper is ${existing.status}; content can only change in draft or needs_revision`,
        detailCode: "status_precondition",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
