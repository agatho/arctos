import { db, boardReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createBoardReportSchema,
  listBoardReportsQuerySchema,
} from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import { readJsonBody, validationFailed } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] Board reports — reports for the management and supervisory board.

// GET /api/v1/financial-reporting/board-reports
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listBoardReportsQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [eq(boardReport.orgId, ctx.orgId)];
  if (q.data.status) conditions.push(eq(boardReport.status, q.data.status));
  if (q.data.reportType)
    conditions.push(eq(boardReport.reportType, q.data.reportType));

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: boardReport.id,
        title: boardReport.title,
        reportType: boardReport.reportType,
        reportingPeriod: boardReport.reportingPeriod,
        sections: boardReport.sections,
        status: boardReport.status,
        presentedAt: boardReport.presentedAt,
        presentedTo: boardReport.presentedTo,
        approvedAt: boardReport.approvedAt,
        createdAt: boardReport.createdAt,
        updatedAt: boardReport.updatedAt,
      })
      .from(boardReport)
      .where(and(...conditions))
      .orderBy(desc(boardReport.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(boardReport)
      .where(and(...conditions)),
  ]);

  const data = rows.map(({ sections, ...r }) => ({
    ...r,
    type: r.reportType,
    sectionCount: Array.isArray(sections) ? sections.length : 0,
  }));

  return Response.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/financial-reporting/board-reports
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createBoardReportSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(boardReport)
      .values({
        orgId: ctx.orgId,
        title: body.data.title,
        reportType: body.data.reportType,
        reportingPeriod: body.data.reportingPeriod ?? null,
        sections: body.data.sections,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
