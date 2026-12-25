import { db, boardReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { updateBoardReportSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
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

// [OP-474] A board report's content can change while it is a draft; review,
// approval and presentation go through …/status.

async function loadReport(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(boardReport)
    .where(and(eq(boardReport.id, id), eq(boardReport.orgId, orgId)));
  return row;
}

// GET /api/v1/financial-reporting/board-reports/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadReport(ctx.orgId, id);
  if (!row) return notFound("Board report");

  return Response.json({
    data: {
      ...row,
      type: row.reportType,
      sectionCount: Array.isArray(row.sections) ? row.sections.length : 0,
    },
  });
});

// PUT /api/v1/financial-reporting/board-reports/:id
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateBoardReportSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const existing = await loadReport(ctx.orgId, id);
  if (!existing) return notFound("Board report");
  if (existing.status !== "draft") {
    return conflict("Only a draft board report can be edited");
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(boardReport)
      .set({ ...body.data, updatedAt: new Date() })
      .where(and(eq(boardReport.id, id), eq(boardReport.orgId, ctx.orgId)))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/financial-reporting/board-reports/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadReport(ctx.orgId, id);
  if (!existing) return notFound("Board report");
  // An approved or presented report is a record of what the board saw.
  if (existing.status === "approved" || existing.status === "presented") {
    return conflict("An approved or presented board report cannot be deleted");
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(boardReport)
      .where(and(eq(boardReport.id, id), eq(boardReport.orgId, ctx.orgId)));
  });

  return Response.json({ data: { id, deleted: true } });
});
