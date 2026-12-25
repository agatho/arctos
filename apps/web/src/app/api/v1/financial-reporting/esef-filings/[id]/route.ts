import { db, esefFiling } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, ne } from "drizzle-orm";
import { updateEsefFilingSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadEsefFiling, presentEsefFiling } from "@/lib/esef-filing";
import {
  conflict,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string }> };

// [OP-474] GET /api/v1/financial-reporting/esef-filings/:id — with the XHTML
// body and the issues of the last validation.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadEsefFiling(ctx.orgId, id);
  if (!row) return notFound("ESEF filing");

  return Response.json({
    data: { ...presentEsefFiling(row), xhtmlContent: row.xhtmlContent },
  });
});

// PUT /api/v1/financial-reporting/esef-filings/:id — drafts only. Any change
// invalidates the previous validation result.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateEsefFilingSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const existing = await loadEsefFiling(ctx.orgId, id);
  if (!existing) return notFound("ESEF filing");
  if (existing.status !== "draft") {
    return conflict("Only a draft ESEF filing can be edited");
  }

  const fiscalYear = body.data.fiscalYear ?? existing.fiscalYear;
  const filingType = body.data.filingType ?? existing.filingType;
  if (
    fiscalYear !== existing.fiscalYear ||
    filingType !== existing.filingType
  ) {
    const [duplicate] = await db
      .select({ id: esefFiling.id })
      .from(esefFiling)
      .where(
        and(
          eq(esefFiling.orgId, ctx.orgId),
          eq(esefFiling.fiscalYear, fiscalYear),
          eq(esefFiling.filingType, filingType),
          ne(esefFiling.id, id),
        ),
      );
    if (duplicate) {
      return conflict(
        `A ${filingType} filing for fiscal year ${fiscalYear} already exists`,
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(esefFiling)
      .set({
        ...body.data,
        validationStatus: "not_validated",
        validationErrors: [],
      })
      .where(and(eq(esefFiling.id, id), eq(esefFiling.orgId, ctx.orgId)))
      .returning();
    return row;
  });

  return Response.json({
    data: { ...presentEsefFiling(updated), xhtmlContent: updated.xhtmlContent },
  });
});

// DELETE /api/v1/financial-reporting/esef-filings/:id — a filed report stays.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadEsefFiling(ctx.orgId, id);
  if (!existing) return notFound("ESEF filing");
  if (existing.status === "filed" || existing.status === "in_review") {
    return conflict("A filing in review or filed cannot be deleted");
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(esefFiling)
      .where(and(eq(esefFiling.id, id), eq(esefFiling.orgId, ctx.orgId)));
  });

  return Response.json({ data: { id, deleted: true } });
});
