import { db, process, processComment } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PUT /api/v1/processes/:id/comments/:commentId/resolve — Resolve comment
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string; commentId: string }> },
) {
  // [ARCTOS-FULL-2026-08-31 · OP-099] The role check here was a hand-written
  // single query: `const [role] = await db.select(...)` without ORDER BY and
  // without a filter on the role value sought. It therefore took ANY one of
  // the user's memberships in this org and discarded the rest. Which one that
  // is, the execution plan decides: today an index-only scan over
  // `uor_user_org_role_active_uniq (user_id, org_id, role)`, i.e. the
  // DECLARATION ORDER of the `user_role` enum — not the strength of
  // permissions. A user with `process_owner` AND `auditor` thus got
  // `auditor` back (auditor is at position 4, process_owner at 6) and with
  // it a 403 on an action they are entitled to. With different statistics it
  // would be a seq scan and thus the heap order.
  //
  // `withAuth(...)` checks against ALL of the user's roles in the current org
  // (requireRole -> roles.some), reads them freshly from the database and is
  // the place where every other route asks the same question. This also
  // removes the second shortcoming of the single query: it ran BEFORE the
  // central role floor and could not benefit from the custom roles (S02-02).
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id, commentId } = await params;

  // Verify process exists
  const [proc] = await db
    .select({ id: process.id })
    .from(process)
    .where(
      and(
        eq(process.id, id),
        eq(process.orgId, ctx.orgId),
        isNull(process.deletedAt),
      ),
    );

  if (!proc) {
    return Response.json({ error: "Process not found" }, { status: 404 });
  }

  // Fetch comment
  const [existing] = await db
    .select({
      id: processComment.id,
      isResolved: processComment.isResolved,
    })
    .from(processComment)
    .where(
      and(
        eq(processComment.id, commentId),
        eq(processComment.processId, id),
        eq(processComment.orgId, ctx.orgId),
        isNull(processComment.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }

  if (existing.isResolved) {
    return Response.json(
      { error: "Comment is already resolved" },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(processComment)
      .set({
        isResolved: true,
        resolvedAt: new Date(),
        resolvedBy: ctx.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(processComment.id, commentId),
          eq(processComment.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});
