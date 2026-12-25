import { db, exceptionReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateExceptionReportSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { toExceptionReportDto } from "@/lib/exception-reports";

// [OP-472] /api/v1/exception-reports/:id — detail, edit while unresolved,
// delete. Resolution goes through /:id/resolve and /:id/reopen.

type IdCtx = { params: Promise<{ id: string }> };

function reportWhere(orgId: string, id: string) {
  return and(eq(exceptionReport.id, id), eq(exceptionReport.orgId, orgId));
}

// GET /api/v1/exception-reports/:id
export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(exceptionReport)
    .where(reportWhere(ctx.orgId, id));
  if (!row) {
    return Response.json(
      { error: "Exception report not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: toExceptionReportDto(row) });
});

// PATCH /api/v1/exception-reports/:id
export const PATCH = withErrorHandler<IdCtx>(async function PATCH(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select({ isResolved: exceptionReport.isResolved })
    .from(exceptionReport)
    .where(reportWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json(
      { error: "Exception report not found" },
      { status: 404 },
    );
  }
  if (existing.isResolved) {
    return Response.json(
      {
        error: "A resolved exception cannot be edited; reopen it first",
        detailCode: "exception_resolved",
      },
      { status: 422 },
    );
  }

  const body = updateExceptionReportSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(exceptionReport)
      .set({
        ...(d.exceptionType !== undefined
          ? { exceptionType: d.exceptionType }
          : {}),
        ...(d.severity !== undefined ? { severity: d.severity } : {}),
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.detectedMethod !== undefined
          ? { detectedMethod: d.detectedMethod }
          : {}),
        ...(d.expectedValue !== undefined
          ? { expectedValue: d.expectedValue }
          : {}),
        ...(d.actualValue !== undefined ? { actualValue: d.actualValue } : {}),
        ...(d.deviation !== undefined
          ? { deviation: d.deviation === null ? null : String(d.deviation) }
          : {}),
      })
      .where(reportWhere(ctx.orgId, id))
      .returning();
    return row;
  });

  return Response.json({ data: toExceptionReportDto(updated) });
});

// DELETE /api/v1/exception-reports/:id — for reports raised in error; a
// resolved exception documents a closed deviation and stays.
export const DELETE = withErrorHandler<IdCtx>(async function DELETE(
  req,
  { params },
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select({ isResolved: exceptionReport.isResolved })
    .from(exceptionReport)
    .where(reportWhere(ctx.orgId, id));
  if (!existing) {
    return Response.json(
      { error: "Exception report not found" },
      { status: 404 },
    );
  }
  if (existing.isResolved) {
    return Response.json(
      {
        error: "A resolved exception cannot be deleted",
        detailCode: "exception_resolved",
      },
      { status: 422 },
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx.delete(exceptionReport).where(reportWhere(ctx.orgId, id));
  });
  return Response.json({ data: { id, deleted: true } });
});
