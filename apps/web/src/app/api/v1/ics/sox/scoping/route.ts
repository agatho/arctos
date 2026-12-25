import { db, soxScoping } from "@grc/db";
import { upsertSoxScopingSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-407] PUT /api/v1/ics/sox/scoping — Create or update the SOX scope of
// a fiscal year (materiality, accounts, locations, assertions). An approved
// scope is fixed until an admin reopens it (…/scoping/status).
export const PUT = withErrorHandler(async function PUT(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = upsertSoxScopingSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { fiscalYear, materialityThreshold, ...rest } = body.data;

  const [existing] = await db
    .select({ status: soxScoping.status })
    .from(soxScoping)
    .where(
      and(
        eq(soxScoping.orgId, ctx.orgId),
        eq(soxScoping.fiscalYear, fiscalYear),
      ),
    );
  if (existing?.status === "approved") {
    return Response.json(
      {
        error: "The scope of this fiscal year is approved; reopen it first",
        detailCode: "scope_approved",
      },
      { status: 409 },
    );
  }

  const values = {
    ...rest,
    ...(materialityThreshold !== undefined && {
      materialityThreshold:
        materialityThreshold === null ? null : String(materialityThreshold),
    }),
  };
  const saved = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(soxScoping)
      .values({
        orgId: ctx.orgId,
        fiscalYear,
        createdBy: ctx.userId,
        ...values,
      })
      .onConflictDoUpdate({
        target: [soxScoping.orgId, soxScoping.fiscalYear],
        set: values,
      })
      .returning();
    return row;
  });

  return Response.json({ data: saved });
});
