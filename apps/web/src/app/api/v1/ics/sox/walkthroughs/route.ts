import { db, control, soxWalkthrough } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, count, desc, getTableColumns, sql } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { createSoxWalkthroughSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// GET /api/v1/ics/sox/walkthroughs — List SOX walkthroughs
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const conditions = [eq(soxWalkthrough.orgId, ctx.orgId)];
  const year = searchParams.get("year");
  if (year) conditions.push(eq(soxWalkthrough.fiscalYear, parseInt(year)));

  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    // [OP-354] With the names of performer and reviewer, so the SOX page
    // can show who signed a walkthrough off.
    db
      .select({
        ...getTableColumns(soxWalkthrough),
        performedByName: sql<
          string | null
        >`(SELECT u.name FROM "user" u WHERE u.id = ${soxWalkthrough.performedBy})`,
        reviewedByName: sql<
          string | null
        >`(SELECT u.name FROM "user" u WHERE u.id = ${soxWalkthrough.reviewedBy})`,
      })
      .from(soxWalkthrough)
      .where(where)
      .orderBy(desc(soxWalkthrough.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(soxWalkthrough).where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});
// POST /api/v1/ics/sox/walkthroughs — Create SOX walkthrough
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "control_owner", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createSoxWalkthroughSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  // [OP-407] The foreign key does not go through RLS: a walkthrough could
  // name another organisation's control.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: body.data.controlId, table: control },
  ]);
  if (refError) return refError;

  const created = await withAuditContext(ctx, async (tx) => {
    const [item] = await tx
      .insert(soxWalkthrough)
      .values({
        orgId: ctx.orgId,
        performedBy: ctx.userId,
        performedAt: new Date(),
        ...body.data,
      })
      .returning();
    return item;
  });

  return Response.json({ data: created }, { status: 201 });
});
