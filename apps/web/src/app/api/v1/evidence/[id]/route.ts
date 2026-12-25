import { db, evidence, user } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import {
  evidenceColumns,
  withEvidenceEntities,
  EVIDENCE_DELETE_ROLES,
} from "@/lib/evidence-files";

// GET /api/v1/evidence/:id — Evidence detail
//
// [OP-495] With the object the evidence is attached to (title and in-app
// link) and what the caller may do with it: `canDownload` only for an
// uploaded file, `canDelete` for the roles DELETE accepts.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select({ ...evidenceColumns(), uploaderEmail: user.email })
    .from(evidence)
    .leftJoin(user, eq(evidence.uploadedBy, user.id))
    .where(
      and(
        eq(evidence.id, id),
        eq(evidence.orgId, ctx.orgId),
        isNull(evidence.deletedAt),
      ),
    );

  if (!row) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const [withEntity] = await withEvidenceEntities(ctx.orgId, [row]);
  const roles = ctx.roles ?? [];
  return Response.json({
    data: {
      ...withEntity,
      permissions: {
        canDownload: row.kind === "file",
        canDelete: EVIDENCE_DELETE_ROLES.some((r) => roles.includes(r)),
      },
    },
  });
});

// DELETE /api/v1/evidence/:id — Soft delete
//
// The stored file is kept: the row stays in the audit trail as deleted, and
// the object is what it pointed to.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(...EVIDENCE_DELETE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(evidence)
      .set({
        deletedAt: new Date(),
        deletedBy: ctx.userId,
      })
      .where(
        and(
          eq(evidence.id, id),
          eq(evidence.orgId, ctx.orgId),
          isNull(evidence.deletedAt),
        ),
      )
      .returning({ id: evidence.id });

    return row;
  });

  if (!deleted) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  return Response.json({ data: { id, deleted: true } });
});
