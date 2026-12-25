// GET  /api/v1/audit-mgmt/working-papers/folders?auditId=... — folders of an audit
// POST /api/v1/audit-mgmt/working-papers/folders?auditId=... — create a folder
//
// [OP-354] Nothing created working-paper folders, and POST
// /audit-mgmt/working-papers requires one (its reference is built from the
// folder code), so no working paper could be created at all. This route is
// the missing first step, on the schema that existed unused.
import { db, audit, auditWpFolder } from "@grc/db";
import { createWpFolderSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

async function findAudit(orgId: string, auditId: string) {
  const [row] = await db
    .select({ id: audit.id })
    .from(audit)
    .where(
      and(
        eq(audit.id, auditId),
        eq(audit.orgId, orgId),
        isNull(audit.deletedAt),
      ),
    );
  return row;
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const auditId = new URL(req.url).searchParams.get("auditId");
  if (!auditId)
    return Response.json({ error: "auditId required" }, { status: 400 });

  const rows = await db
    .select()
    .from(auditWpFolder)
    .where(
      and(
        eq(auditWpFolder.orgId, ctx.orgId),
        eq(auditWpFolder.auditId, auditId),
      ),
    )
    .orderBy(asc(auditWpFolder.sortOrder), asc(auditWpFolder.code));
  return Response.json({ data: rows });
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const auditId = new URL(req.url).searchParams.get("auditId");
  if (!auditId)
    return Response.json({ error: "auditId required" }, { status: 400 });

  const body = createWpFolderSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  if (!(await findAudit(ctx.orgId, auditId))) {
    return Response.json({ error: "Audit not found" }, { status: 404 });
  }

  if (body.data.parentFolderId) {
    const [parent] = await db
      .select({ id: auditWpFolder.id })
      .from(auditWpFolder)
      .where(
        and(
          eq(auditWpFolder.id, body.data.parentFolderId),
          eq(auditWpFolder.orgId, ctx.orgId),
          eq(auditWpFolder.auditId, auditId),
        ),
      );
    if (!parent) {
      return Response.json(
        { error: "Parent folder not found in this audit" },
        { status: 422 },
      );
    }
  }

  const [existing] = await db
    .select({ id: auditWpFolder.id })
    .from(auditWpFolder)
    .where(
      and(
        eq(auditWpFolder.auditId, auditId),
        eq(auditWpFolder.code, body.data.code),
      ),
    );
  if (existing) {
    return Response.json(
      { error: "A folder with this code already exists in the audit" },
      { status: 409 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditWpFolder)
      .values({
        orgId: ctx.orgId,
        auditId,
        parentFolderId: body.data.parentFolderId ?? null,
        code: body.data.code,
        title: body.data.title,
        sortOrder: body.data.sortOrder,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
