import { db, eamContext } from "@grc/db";
import { requireModule } from "@grc/auth";
import { createContextSchema, updateContextSchema } from "@grc/shared";
import { eq, and, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// GET /api/v1/eam/contexts — List contexts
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

  const contexts = await db
    .select()
    .from(eamContext)
    .where(eq(eamContext.orgId, ctx.orgId))
    .orderBy(desc(eamContext.updatedAt));

  return Response.json({ data: contexts });
});
// POST /api/v1/eam/contexts — Create context
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = createContextSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  // [OP-389] Referenced ids are checked against the organisation; a
  // foreign-key check does not go through row-level security.
  const refError = await checkOrgRefs(ctx.orgId, [
    {
      field: "predecessorContextId",
      id: parsed.data.predecessorContextId,
      table: eamContext,
    },
  ]);
  if (refError) return refError;

  // If isDefault, ensure no other default exists (handled by partial unique index)
  const created = await db
    .insert(eamContext)
    .values({
      ...parsed.data,
      orgId: ctx.orgId,
      createdBy: ctx.userId,
    })
    .returning();

  return Response.json({ data: created[0] }, { status: 201 });
});
// PUT /api/v1/eam/contexts — Update context
export const PUT = withErrorHandler(async function PUT(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const contextId = url.searchParams.get("id");
  if (!contextId)
    return Response.json({ error: "id required" }, { status: 400 });

  const body = await req.json();
  const parsed = updateContextSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  // [OP-389] Referenced ids are checked against the organisation; a
  // foreign-key check does not go through row-level security.
  const refError = await checkOrgRefs(ctx.orgId, [
    {
      field: "predecessorContextId",
      id: parsed.data.predecessorContextId,
      table: eamContext,
    },
  ]);
  if (refError) return refError;

  const updated = await db
    .update(eamContext)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(eamContext.id, contextId), eq(eamContext.orgId, ctx.orgId)))
    .returning();

  if (!updated.length)
    return Response.json({ error: "Context not found" }, { status: 404 });
  return Response.json({ data: updated[0] });
});
// DELETE /api/v1/eam/contexts — Delete context
export const DELETE = withErrorHandler(async function DELETE(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const contextId = url.searchParams.get("id");
  if (!contextId)
    return Response.json({ error: "id required" }, { status: 400 });

  const deleted = await db
    .delete(eamContext)
    .where(and(eq(eamContext.id, contextId), eq(eamContext.orgId, ctx.orgId)))
    .returning();

  if (!deleted.length)
    return Response.json({ error: "Context not found" }, { status: 404 });
  return Response.json({ data: { deleted: true } });
});
