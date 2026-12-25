import { db, importColumnMapping } from "@grc/db";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/import/mappings/:entityType — List saved mappings for entity type
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ entityType: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { entityType } = await params;

  const mappings = await db
    .select()
    .from(importColumnMapping)
    .where(
      and(
        eq(importColumnMapping.orgId, ctx.orgId),
        eq(importColumnMapping.entityType, entityType),
      ),
    )
    .orderBy(desc(importColumnMapping.createdAt));

  return Response.json({ data: mappings });
});
// DELETE /api/v1/import/mappings/:entityType (with id query param)
// [ARCTOS-FULL-2026-08-31 / Wave 4b-4 · OP-180] The path segment
// `:entityType` was not evaluated by THIS handler: deletion was by
// `?id=` and `org_id` alone. A DELETE on
// `/import/mappings/asset?id=<mapping-of-a-risk-assignment>` thus hit
// a mapping that does not even live under the called URL. No tenant
// leak (the `org_id` condition was there), but the URL named an object
// that the handler never checked — and the response reported
// `success`. The entity type is now part of the WHERE condition; a
// hit under the wrong path is therefore a 404 like any other
// miss.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ entityType: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { entityType } = await params;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");

  if (!id) {
    return Response.json(
      { error: "Missing id query parameter" },
      { status: 400 },
    );
  }

  const [deleted] = await db
    .delete(importColumnMapping)
    .where(
      and(
        eq(importColumnMapping.id, id),
        eq(importColumnMapping.orgId, ctx.orgId),
        eq(importColumnMapping.entityType, entityType),
      ),
    )
    .returning();

  if (!deleted) {
    return Response.json({ error: "Mapping not found" }, { status: 404 });
  }

  return Response.json({ success: true });
});
