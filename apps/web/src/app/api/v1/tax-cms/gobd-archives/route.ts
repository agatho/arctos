import { db, taxGobdArchive } from "@grc/db";
import { createTaxGobdArchiveSchema, taxGobdQuerySchema } from "@grc/shared";
import { and, eq, desc, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const body = createTaxGobdArchiveSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(taxGobdArchive)
      .values({ ...body.data, orgId: ctx.orgId })
      .returning();
    return created;
  });
  return Response.json({ data: result }, { status: 201 });
});
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "auditor", "viewer");
  if (ctx instanceof Response) return ctx;
  const url = new URL(req.url);
  const query = taxGobdQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!query.success)
    return Response.json(
      { error: "Invalid query", details: query.error.flatten() },
      { status: 422 },
    );
  // [OP-176] The filters were validated and dropped; each matches its
  // column.
  const { page, limit, documentType, taxYear, gobdCompliant, status } =
    query.data;
  const offset = (page - 1) * limit;
  const conditions = [eq(taxGobdArchive.orgId, ctx.orgId)];
  if (documentType !== undefined)
    conditions.push(eq(taxGobdArchive.documentType, documentType));
  if (taxYear !== undefined)
    conditions.push(eq(taxGobdArchive.taxYear, taxYear));
  if (gobdCompliant !== undefined)
    conditions.push(eq(taxGobdArchive.gobdCompliant, gobdCompliant));
  if (status !== undefined) conditions.push(eq(taxGobdArchive.status, status));
  const [rows, countResult] = await Promise.all([
    db
      .select()
      .from(taxGobdArchive)
      .where(and(...conditions))
      .orderBy(desc(taxGobdArchive.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)` })
      .from(taxGobdArchive)
      .where(and(...conditions)),
  ]);
  return Response.json({
    data: rows,
    pagination: { page, limit, total: Number(countResult[0]?.count ?? 0) },
  });
});
