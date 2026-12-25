import { db, boardReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import {
  BOARD_REPORT_TRANSITIONS,
  boardReportStatusSchema,
  isAllowedTransition,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  conflict,
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/financial-reporting/board-reports/:id/status
//
// draft -> in_review -> approved -> presented, with in_review -> draft for
// rework. Approval is four-eyes: the author of the report cannot approve it.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = boardReportStatusSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);
  const to = body.data.status;

  const [existing] = await db
    .select()
    .from(boardReport)
    .where(and(eq(boardReport.id, id), eq(boardReport.orgId, ctx.orgId)));
  if (!existing) return notFound("Board report");

  if (!isAllowedTransition(BOARD_REPORT_TRANSITIONS, existing.status, to)) {
    return invalidTransition(existing.status, to);
  }
  if (
    to === "in_review" &&
    (!Array.isArray(existing.sections) || existing.sections.length === 0)
  ) {
    return conflict("A board report needs at least one section for review");
  }
  if (to === "approved" && existing.createdBy === ctx.userId) {
    return conflict("The author of a board report cannot approve it");
  }

  const now = new Date();
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(boardReport)
      .set({
        status: to,
        updatedAt: now,
        ...(to === "approved"
          ? { approvedBy: ctx.userId, approvedAt: now }
          : {}),
        ...(to === "draft" ? { approvedBy: null, approvedAt: null } : {}),
        ...(to === "presented"
          ? {
              presentedTo: body.data.presentedTo,
              presentedAt:
                body.data.presentedAt ?? now.toISOString().slice(0, 10),
            }
          : {}),
      })
      .where(and(eq(boardReport.id, id), eq(boardReport.orgId, ctx.orgId)))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});
