import { db, control, soxScoping } from "@grc/db";
import { soxScopingStatusSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-407] POST /api/v1/ics/sox/scoping/status — Approve the SOX scope of a
// fiscal year, or reopen it. Approval records who approved it and the
// control counts at that moment (all controls, those with a financial
// statement assertion, and the share of scoped assertions they cover).
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = soxScopingStatusSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { fiscalYear, status } = body.data;
  const where = and(
    eq(soxScoping.orgId, ctx.orgId),
    eq(soxScoping.fiscalYear, fiscalYear),
  );
  const [scope] = await db.select().from(soxScoping).where(where);
  if (!scope) {
    return Response.json(
      { error: "No scope for this fiscal year" },
      { status: 404 },
    );
  }
  if (scope.status === status) {
    return Response.json(
      {
        error: `The scope is already ${status}`,
        detailCode: "already_processed",
      },
      { status: 409 },
    );
  }

  let set: Partial<typeof soxScoping.$inferInsert>;
  if (status === "approved") {
    const live = and(eq(control.orgId, ctx.orgId), isNull(control.deletedAt));
    const [[total], [inScope]] = await Promise.all([
      db.select({ n: count() }).from(control).where(live),
      db
        .select({ n: count() })
        .from(control)
        .where(and(live, sql`cardinality(${control.assertions}) > 0`)),
    ]);
    const scoped = Array.isArray(scope.scopedAssertions)
      ? (scope.scopedAssertions as string[])
      : [];
    let coveragePct: string | null = null;
    if (scoped.length > 0) {
      const used = await db
        .selectDistinct({ a: sql<string>`unnest(${control.assertions})` })
        .from(control)
        .where(live);
      const covered = new Set(used.map((u) => u.a));
      const n = scoped.filter((a) => covered.has(a)).length;
      coveragePct = ((100 * n) / scoped.length).toFixed(2);
    }
    set = {
      status,
      approvedBy: ctx.userId,
      approvedAt: new Date(),
      totalControls: total?.n ?? 0,
      inScopeControls: inScope?.n ?? 0,
      coveragePct,
    };
  } else {
    set = { status, approvedBy: null, approvedAt: null };
  }

  const saved = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx.update(soxScoping).set(set).where(where).returning();
    return row;
  });
  return Response.json({ data: saved });
});
