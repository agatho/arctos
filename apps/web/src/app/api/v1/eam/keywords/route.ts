import { db, eamKeyword } from "@grc/db";
import { requireModule } from "@grc/auth";
import { createKeywordSchema } from "@grc/shared";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";
import { isUuidParam, invalidUuidParam } from "@/lib/query-schema";

// GET /api/v1/eam/keywords — List all keywords
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const keywords = await db
    .select()
    .from(eamKeyword)
    .where(eq(eamKeyword.orgId, ctx.orgId))
    .orderBy(desc(eamKeyword.usageCount));

  return Response.json({ data: keywords });
});
// POST /api/v1/eam/keywords — Create keyword
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = createKeywordSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  // [OP-389] Referenced ids are checked against the organisation; a
  // foreign-key check does not go through row-level security.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "parentId", id: parsed.data.parentId, table: eamKeyword },
  ]);
  if (refError) return refError;

  const created = await db
    .insert(eamKeyword)
    .values({
      ...parsed.data,
      orgId: ctx.orgId,
    })
    .returning();

  return Response.json({ data: created[0] }, { status: 201 });
});
// DELETE /api/v1/eam/keywords — Delete keyword
export const DELETE = withErrorHandler(async function DELETE(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const keywordId = url.searchParams.get("id");
  if (!keywordId)
    return Response.json({ error: "id required" }, { status: 400 });
  // [Wave 4b-7 · OP-116] Check the UUID form before the query — otherwise
  // Postgres decides (22P02) and the response does not name the parameter.
  if (!isUuidParam(keywordId)) return invalidUuidParam(req, "id");

  const deleted = await db
    .delete(eamKeyword)
    .where(and(eq(eamKeyword.id, keywordId), eq(eamKeyword.orgId, ctx.orgId)))
    .returning();

  if (!deleted.length)
    return Response.json({ error: "Keyword not found" }, { status: 404 });
  return Response.json({ data: { deleted: true } });
});
