import { db, exceptionReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { resolveExceptionReportSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { toExceptionReportDto } from "@/lib/exception-reports";

// [OP-472] POST /api/v1/exception-reports/:id/resolve — close an exception
// with a resolution note (unresolved -> resolved).

type IdCtx = { params: Promise<{ id: string }> };

export const POST = withErrorHandler<IdCtx>(async function POST(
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
  if (existing.isResolved) {
    return Response.json(
      { error: "The exception is already resolved" },
      { status: 422 },
    );
  }

  const body = resolveExceptionReportSchema.safeParse(await req.json());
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
          isResolved: true,
          resolvedBy: ctx.userId,
          resolvedAt: new Date(),
          resolutionNote: body.data.resolutionNote,
        })
        .where(and(where, eq(exceptionReport.isResolved, false)))
        .returning();
      return row;
    },
    { actionDetail: "Exception resolved" },
  );
  if (!updated) {
    return Response.json(
      { error: "The exception is already resolved" },
      { status: 409 },
    );
  }
  return Response.json({ data: toExceptionReportDto(updated) });
});
