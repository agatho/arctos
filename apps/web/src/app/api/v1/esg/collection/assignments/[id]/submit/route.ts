import {
  db,
  esgCollectionAssignment,
  esgCollectionCampaign,
  esrsMetric,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ESG_COLLECTION_ROLES,
  submitAssignmentSchema,
} from "@/lib/esg-collection";

// POST /api/v1/esg/collection/assignments/:id/submit
//
// [OP-384] The assignee submits the value for the metric (from pending, or
// again after a rejection). Only the assignee submits (403); a campaign that
// is not active takes no submissions (409). The unit defaults to the
// metric's own unit.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(...ESG_COLLECTION_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = submitAssignmentSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [row] = await db
    .select({
      assignment: esgCollectionAssignment,
      campaignStatus: esgCollectionCampaign.status,
      metricUnit: esrsMetric.unit,
    })
    .from(esgCollectionAssignment)
    .innerJoin(
      esgCollectionCampaign,
      eq(esgCollectionCampaign.id, esgCollectionAssignment.campaignId),
    )
    .innerJoin(esrsMetric, eq(esrsMetric.id, esgCollectionAssignment.metricId))
    .where(
      and(
        eq(esgCollectionAssignment.id, id),
        eq(esgCollectionAssignment.orgId, ctx.orgId),
      ),
    );
  if (!row) {
    return Response.json({ error: "Assignment not found" }, { status: 404 });
  }
  if (row.assignment.assigneeId !== ctx.userId) {
    return Response.json(
      { error: "Only the assignee submits this value" },
      { status: 403 },
    );
  }
  if (row.campaignStatus !== "active") {
    return Response.json(
      { error: `The campaign is ${row.campaignStatus}` },
      { status: 409 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [r] = await tx
      .update(esgCollectionAssignment)
      .set({
        status: "submitted",
        submittedValue: String(body.data.value),
        submittedUnit: body.data.unit ?? row.metricUnit,
        submittedEvidence: body.data.evidence ?? null,
        submittedNotes: body.data.notes ?? null,
        submittedAt: new Date(),
        rejectionReason: null,
      })
      .where(
        and(
          eq(esgCollectionAssignment.id, id),
          inArray(esgCollectionAssignment.status, ["pending", "rejected"]),
        ),
      )
      .returning();
    return r;
  });
  if (!updated) {
    return Response.json(
      { error: `The assignment is ${row.assignment.status}` },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
