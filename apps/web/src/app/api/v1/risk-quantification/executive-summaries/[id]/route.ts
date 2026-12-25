import { db, riskExecutiveSummary } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  rqSummaryNextStatuses,
  updateRiskExecutiveSummarySchema,
} from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { apiError } from "@/lib/route-responses";

// GET /api/v1/risk-quantification/executive-summaries/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const [row] = await db
    .select()
    .from(riskExecutiveSummary)
    .where(
      and(
        eq(riskExecutiveSummary.id, id),
        eq(riskExecutiveSummary.orgId, ctx.orgId),
      ),
    );
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: row });
});
// PATCH /api/v1/risk-quantification/executive-summaries/:id
//
// [OP-521] PATCH accepted any status and any edit: a finalised board
// summary could be rewritten, an archived one revived as a draft. The
// status now follows rqSummaryNextStatuses (draft -> final -> archived, no
// way back; 409 rq_summary_transition_not_allowed), and the content of a
// summary can only change while it is a draft (409 rq_summary_not_draft).
// A draft can be edited and finalised in one request.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const body = updateRiskExecutiveSummarySchema.parse(await req.json());

  const [current] = await db
    .select({ status: riskExecutiveSummary.status })
    .from(riskExecutiveSummary)
    .where(
      and(
        eq(riskExecutiveSummary.id, id),
        eq(riskExecutiveSummary.orgId, ctx.orgId),
      ),
    );
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });

  const { status, ...content } = body;
  const changesStatus = status !== undefined && status !== current.status;
  if (
    changesStatus &&
    !rqSummaryNextStatuses(current.status).includes(status)
  ) {
    return apiError(
      409,
      "rq_summary_transition_not_allowed",
      `A ${current.status} summary cannot become ${status}`,
      { params: { from: current.status, to: status } },
    );
  }
  const editsContent = Object.values(content).some((v) => v !== undefined);
  if (editsContent && current.status !== "draft") {
    return apiError(
      409,
      "rq_summary_not_draft",
      "Only a draft summary can be edited",
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(riskExecutiveSummary)
      .set({ ...body, updatedAt: new Date() })
      .where(
        and(
          eq(riskExecutiveSummary.id, id),
          eq(riskExecutiveSummary.orgId, ctx.orgId),
          // Guards against a concurrent change between the check and here.
          eq(riskExecutiveSummary.status, current.status),
        ),
      )
      .returning();
    return updated;
  });
  if (!result) {
    return apiError(
      409,
      "rq_summary_transition_not_allowed",
      "The summary changed in the meantime",
    );
  }
  return Response.json({ data: result });
});
