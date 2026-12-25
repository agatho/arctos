import { db, auditWorkingPaper, auditWpFolder } from "@grc/db";
import { createWorkingPaperSchema, generateWpReference } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/audit-mgmt/working-papers?auditId=...
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const auditId = url.searchParams.get("auditId");
  if (!auditId)
    return Response.json({ error: "auditId required" }, { status: 400 });

  const { page, limit, offset } = paginate(url.searchParams);

  const where = and(
    eq(auditWorkingPaper.orgId, ctx.orgId),
    eq(auditWorkingPaper.auditId, auditId),
  );
  // [OP-376] The total was the page length.
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(auditWorkingPaper)
      .where(where)
      .orderBy(desc(auditWorkingPaper.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(auditWorkingPaper).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/audit-mgmt/working-papers
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const auditId = url.searchParams.get("auditId");
  if (!auditId)
    return Response.json({ error: "auditId required" }, { status: 400 });

  const body = createWorkingPaperSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-376] The folder was looked up by id alone, inside the transaction,
  // and a missing one threw: an unknown folder answered 500, and a folder
  // of another audit was accepted, filing the paper under that audit's
  // index. It must belong to the audit the paper is created for.
  const [folder] = await db
    .select({ code: auditWpFolder.code })
    .from(auditWpFolder)
    .where(
      and(
        eq(auditWpFolder.id, body.data.folderId),
        eq(auditWpFolder.orgId, ctx.orgId),
        eq(auditWpFolder.auditId, auditId),
      ),
    );
  if (!folder) {
    return Response.json(
      { error: "Folder not found in this audit" },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    // Get existing references in this folder for auto-generation
    const existingWps = await tx
      .select({ reference: auditWorkingPaper.reference })
      .from(auditWorkingPaper)
      .where(
        and(
          eq(auditWorkingPaper.auditId, auditId),
          eq(auditWorkingPaper.folderId, body.data.folderId),
        ),
      );

    const reference = generateWpReference(
      folder.code,
      existingWps
        .map((w: { reference: string | null }) => w.reference)
        .filter((r): r is string => r !== null),
    );

    const [row] = await tx
      .insert(auditWorkingPaper)
      .values({
        orgId: ctx.orgId,
        auditId,
        folderId: body.data.folderId,
        reference,
        title: body.data.title,
        objective: body.data.objective,
        scope: body.data.scope,
        procedurePerformed: body.data.procedurePerformed,
        results: body.data.results,
        conclusion: body.data.conclusion,
        evidenceDocumentIds: body.data.evidenceDocumentIds,
        crossReferenceWpIds: body.data.crossReferenceWpIds,
        crossReferenceFindingIds: body.data.crossReferenceFindingIds,
        preparedBy: ctx.userId,
        preparedAt: new Date(),
      })
      .returning();

    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
