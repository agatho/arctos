import { db, importJob } from "@grc/db";
import { createImportJobSchema } from "@grc/shared";
import { eq, desc, sql, getTableColumns } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/import-jobs — Create import job
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createImportJobSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [created] = await db
    .insert(importJob)
    .values({
      orgId: ctx.orgId,
      entityType: body.data.entityType,
      source: body.data.source,
      fileName: body.data.sourceFile ?? `${body.data.source}-${Date.now()}`,
      fileSize: 0,
      mimeType: body.data.source,
      templatePackId: body.data.templatePackId,
      columnMapping: body.data.mapping,
      createdBy: ctx.userId,
    })
    .returning();

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/import-jobs — List import jobs
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);

  // [OP-367] Without raw_rows: it holds every row of the upload.
  const { rawRows: _rawRows, ...listColumns } = getTableColumns(importJob);
  const rows = await db
    .select(listColumns)
    .from(importJob)
    .where(eq(importJob.orgId, ctx.orgId))
    .orderBy(desc(importJob.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(importJob)
    .where(eq(importJob.orgId, ctx.orgId));

  return paginatedResponse(rows, Number(count), page, limit);
});
