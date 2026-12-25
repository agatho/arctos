import { db, ddSession, vendor, vendorDueDiligence } from "@grc/db";
import { acceptDdSessionSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { readOptionalJson } from "@/lib/optional-json-body";
import { assessmentDates } from "@/lib/tprm/vendor-reassessment";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/dd-sessions/:id/accept — Accept a submitted questionnaire
//
// [OP-475] The reviewer's decision on the supplier's submission. Only a
// 'submitted' session can be accepted, and only once (409 otherwise). The
// decision is recorded on the session (accepted_at/by, optional comment —
// migration 0511; the status stays 'submitted' so the portal keeps the
// questionnaire closed) and closes the linked vendor due-diligence record
// (status 'completed', reviewer + review time). Both writes run in one
// audited transaction. The conditional UPDATE (`accepted_at IS NULL`) makes
// two concurrent accepts resolve to one winner.
//
// [OP-491] Accepting is the vendor's assessment, so the same transaction
// records it on the vendor: last_assessment_date is the day of acceptance,
// next_assessment_date follows the tier's reassessment interval
// (lib/tprm/vendor-reassessment.ts). Before, the vendor overview still showed
// no last assessment after an accepted questionnaire.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager", "vendor_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const raw = await readOptionalJson(req);
  if (!raw.ok) {
    return Response.json(
      { error: "Validation failed", details: { formErrors: [raw.error] } },
      { status: 422 },
    );
  }
  const body = acceptDdSessionSchema.safeParse(raw.value);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const session = await db.query.ddSession.findFirst({
    where: and(eq(ddSession.id, id), eq(ddSession.orgId, ctx.orgId)),
  });
  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (session.status !== "submitted") {
    return Response.json(
      {
        error: `Only a submitted questionnaire can be accepted (status: ${session.status})`,
        detailCode: "not_submitted",
        code: "not_submitted",
      },
      { status: 409 },
    );
  }
  if (session.acceptedAt) {
    return Response.json(
      {
        error: "The questionnaire has already been accepted",
        detailCode: "already_accepted",
        code: "already_accepted",
      },
      { status: 409 },
    );
  }

  const now = new Date();
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(ddSession)
      .set({
        acceptedAt: now,
        acceptedBy: ctx.userId,
        acceptanceComment: body.data.comment ?? null,
        updatedAt: now,
      })
      .where(
        and(
          eq(ddSession.id, id),
          eq(ddSession.orgId, ctx.orgId),
          eq(ddSession.status, "submitted"),
          isNull(ddSession.acceptedAt),
        ),
      )
      .returning();
    if (!row) return null;

    if (row.dueDiligenceId) {
      await tx
        .update(vendorDueDiligence)
        .set({
          status: "completed",
          completedAt: row.submittedAt ?? now,
          reviewedBy: ctx.userId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(vendorDueDiligence.id, row.dueDiligenceId),
            eq(vendorDueDiligence.orgId, ctx.orgId),
          ),
        );
    }

    const [vendorRow] = await tx
      .select({ tier: vendor.tier })
      .from(vendor)
      .where(and(eq(vendor.id, row.vendorId), eq(vendor.orgId, ctx.orgId)));
    await tx
      .update(vendor)
      .set({
        ...assessmentDates(vendorRow?.tier, now),
        updatedBy: ctx.userId,
        updatedAt: now,
      })
      .where(and(eq(vendor.id, row.vendorId), eq(vendor.orgId, ctx.orgId)));
    return row;
  });

  if (!updated) {
    return Response.json(
      {
        error: "The questionnaire has already been accepted",
        detailCode: "already_accepted",
        code: "already_accepted",
      },
      { status: 409 },
    );
  }

  return Response.json({
    data: {
      id: updated.id,
      status: updated.status,
      acceptedAt: updated.acceptedAt,
      acceptedBy: updated.acceptedBy,
      acceptanceComment: updated.acceptanceComment,
    },
  });
});
