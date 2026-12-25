import { db, exceptionReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { reopenExceptionReportSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { toExceptionReportDto } from "@/lib/exception-reports";

// [OP-472] POST /api/v1/exception-reports/:id/reopen — the deviation
// recurred or the resolution did not hold (resolved -> unresolved). The
// reason goes into the audit log; the previous resolution stays readable
// there as well.

type IdCtx = { params: Promise<{ id: string }> };

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const where = and(
    eq(exceptionReport.id, id),
    eq(exceptionReport.orgId, ctx.orgId),
  );
  const [existing] = await db
    .select({ isResolved: exceptionReport.isResolved })
    .from(exceptionReport)
    .where(where);
  if (!existing) {
    return Response.json(
      { error: "Exception report not found" },
      { status: 404 },
    );
  }
  if (!existing.isResolved) {
    return Response.json(
      {
        error: "The exception is not resolved",
        detailCode: "exception_not_resolved",
      },
      { status: 422 },
    );
  }

  const body = reopenExceptionReportSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(exceptionReport)
        .set({
          isResolved: false,
          resolvedBy: null,
          resolvedAt: null,
          resolutionNote: null,
        })
        .where(and(where, eq(exceptionReport.isResolved, true)))
        .returning();
      return row;
    },
    { actionDetail: "Exception reopened", reason: body.data.reason },
  );
  if (!updated) {
    return Response.json(
      {
        error: "The exception is not resolved",
        detailCode: "exception_not_resolved",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: toExceptionReportDto(updated) });
});
