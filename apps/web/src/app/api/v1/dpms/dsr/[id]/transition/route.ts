// POST /api/v1/dpms/dsr/[id]/transition
//
// Sprint 3.3: DSR status transitions with gates G6/G7/G8 + 30-day deadline.

import { db, dsr, dsrActivity } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  dsrRejectionProblem,
  validateDsrTransition,
  type DsrSnapshot,
  type DsrStatus,
} from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { apiError } from "@/lib/route-responses";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  targetStatus: z.enum([
    "received",
    "verified",
    "processing",
    "response_sent",
    "closed",
    "rejected",
  ]),
  identityVerificationDocumented: z.boolean().optional(),
  article19NotificationsSent: z.boolean().optional(),
  extensionApplied: z.boolean().optional(),
  reason: z.string().max(2000).optional(),
  // [OP-523] Art. 12(4) GDPR: a rejection states its reason and records
  // that the data subject was told (reasons + right to complain).
  rejectionReason: z.string().max(5000).optional(),
  subjectNotified: z.boolean().optional(),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const [row] = await db
    .select()
    .from(dsr)
    .where(and(eq(dsr.id, id), eq(dsr.orgId, ctx.orgId)));
  if (!row) {
    return Response.json({ error: "DSR not found" }, { status: 404 });
  }

  const target = parsed.data.targetStatus;
  const rejectionReason = parsed.data.rejectionReason?.trim() ?? "";
  if (target === "rejected") {
    const problem = dsrRejectionProblem({
      rejectionReason,
      subjectNotified: parsed.data.subjectNotified,
    });
    if (problem === "dsr_rejection_reason_required") {
      return apiError(422, problem, "A rejection needs a written reason");
    }
    if (problem === "dsr_rejection_notice_required") {
      return apiError(
        422,
        problem,
        "A rejection needs the recorded notice to the data subject",
      );
    }
  }

  const [{ activityCount }] = await db
    .select({ activityCount: sql<number>`count(*)::int` })
    .from(dsrActivity)
    .where(eq(dsrActivity.dsrId, id));

  const snapshot: DsrSnapshot = {
    status: row.status,
    requestType: row.requestType,
    subjectName: row.subjectName,
    subjectEmail: row.subjectEmail,
    receivedAt: row.receivedAt,
    deadline: row.deadline,
    verifiedAt: row.verifiedAt,
    respondedAt: row.respondedAt,
    closedAt: row.closedAt,
    handlerId: row.handlerId,
    responseArtifactsCount: activityCount ?? 0,
    identityVerificationDocumented:
      parsed.data.identityVerificationDocumented ?? row.verifiedAt !== null,
    article19NotificationsSent: parsed.data.article19NotificationsSent ?? false,
    extensionApplied: parsed.data.extensionApplied ?? false,
  };

  const validation = validateDsrTransition({
    currentStatus: row.status as DsrStatus,
    targetStatus: parsed.data.targetStatus,
    snapshot,
  });

  if (!validation.allowed) {
    return Response.json(
      {
        blocked: true,
        currentStatus: row.status,
        targetStatus: parsed.data.targetStatus,
        blockers: validation.blockers,
      },
      { status: 422 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const updates: Record<string, unknown> = {
      status: parsed.data.targetStatus,
      updatedAt: new Date(),
    };
    if (parsed.data.targetStatus === "verified")
      updates.verifiedAt = new Date();
    if (parsed.data.targetStatus === "response_sent")
      updates.respondedAt = new Date();
    if (parsed.data.targetStatus === "closed") updates.closedAt = new Date();
    if (target === "rejected") {
      updates.rejectionReason = rejectionReason;
      updates.rejectionNotifiedAt = new Date();
    }
    // [OP-523] Reopening clears the rejection; the activity log and the
    // audit trail keep it.
    if (row.status === "rejected" && target === "received") {
      updates.rejectionReason = null;
      updates.rejectionNotifiedAt = null;
    }

    const [updated] = await tx
      .update(dsr)
      .set(updates)
      .where(and(eq(dsr.id, id), eq(dsr.orgId, ctx.orgId)))
      .returning();
    return updated;
  });

  // Automatic activity log entry
  await withAuditContext(ctx, async (tx) => {
    await tx.insert(dsrActivity).values({
      dsrId: id,
      orgId: ctx.orgId,
      activityType: "status_change",
      // [ARCTOS-FULL-2026-08-31 / Remaining work] `dsr_activity` has the columns
      // `details` and `created_by`, not `description`/`performed_by`.
      details: `${row.status} -> ${parsed.data.targetStatus}${parsed.data.reason ? ": " + parsed.data.reason : ""}`,
      createdBy: ctx.userId,
    });
    // [OP-523] The notice to the data subject, with the reason given.
    if (target === "rejected") {
      await tx.insert(dsrActivity).values({
        dsrId: id,
        orgId: ctx.orgId,
        activityType: "response_sent",
        details: rejectionReason,
        createdBy: ctx.userId,
      });
    }
  });

  return Response.json({
    data: result,
    previousStatus: row.status,
    blockers: validation.blockers,
  });
});
