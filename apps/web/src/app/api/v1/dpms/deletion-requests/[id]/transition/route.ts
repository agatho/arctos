import { db, deletionRequest, retentionException } from "@grc/db";
import { requireModule } from "@grc/auth";
import { isValidDeletionTransition, verifyDeletionSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const bodySchema = z.discriminatedUnion("to", [
  z.object({ to: z.literal("pending_approval") }),
  z.object({
    to: z.literal("approved"),
    justification: z.string().max(2000).optional(),
  }),
  z.object({
    to: z.literal("rejected"),
    rejectionReason: z.string().min(1).max(5000),
  }),
  z.object({ to: z.literal("deletion_in_progress") }),
  z.object({ to: z.literal("verified") }).merge(verifyDeletionSchema),
  z.object({ to: z.literal("closed") }),
]);

// POST /api/v1/dpms/deletion-requests/:id/transition
//
// [OP-383] Deletion requests could be created and never moved on: no route
// applied DELETION_TRANSITIONS, so nothing was ever approved, deleted,
// verified or closed, and approved_by, verified_by and the evidence stayed
// empty. This route runs the lifecycle
//
//   identified -> pending_approval -> approved | rejected
//   approved -> deletion_in_progress -> verified -> closed
//
// with these rules:
//   * approval is a four-eyes decision: whoever created the request does not
//     approve it (403);
//   * a rejection needs a reason, a verification its method and evidence
//     (verifyDeletionSchema);
//   * an active retention exception on the schedule (a legal hold) blocks
//     approval and the start of the deletion (409): the check at creation
//     time does not cover a hold placed afterwards;
//   * the update is conditional on the status read, so two concurrent
//     transitions cannot both apply.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dpms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = bodySchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const v = body.data;

  const [current] = await db
    .select()
    .from(deletionRequest)
    .where(
      and(eq(deletionRequest.id, id), eq(deletionRequest.orgId, ctx.orgId)),
    );
  if (!current) {
    return Response.json(
      { error: "Deletion request not found" },
      { status: 404 },
    );
  }
  if (!isValidDeletionTransition(current.status, v.to)) {
    return Response.json(
      { error: `Transition from ${current.status} to ${v.to} is not allowed` },
      { status: 409 },
    );
  }
  if (v.to === "approved" && current.createdBy === ctx.userId) {
    return Response.json(
      {
        error: "The creator of a deletion request cannot approve it",
        detailCode: "segregation_of_duties",
        code: "segregation_of_duties",
      },
      { status: 403 },
    );
  }
  if (v.to === "approved" || v.to === "deletion_in_progress") {
    const holds = await db
      .select({ id: retentionException.id, reason: retentionException.reason })
      .from(retentionException)
      .where(
        and(
          eq(retentionException.scheduleId, current.scheduleId),
          eq(retentionException.status, "active"),
          eq(retentionException.orgId, ctx.orgId),
        ),
      );
    if (holds.length > 0) {
      return Response.json(
        {
          error:
            "An active retention exception blocks this deletion (legal hold)",
          detailCode: "retention_exception_active",
          code: "retention_exception_active",
          exceptions: holds,
        },
        { status: 409 },
      );
    }
  }

  const now = new Date();
  const set: Partial<typeof deletionRequest.$inferInsert> = { status: v.to };
  switch (v.to) {
    case "approved":
      set.approvedBy = ctx.userId;
      set.approvedAt = now;
      break;
    case "rejected":
      set.rejectedBy = ctx.userId;
      set.rejectionReason = v.rejectionReason;
      break;
    case "deletion_in_progress":
      set.deletionStartedAt = now;
      break;
    case "verified":
      set.deletionCompletedAt = now;
      set.verifiedBy = ctx.userId;
      set.verifiedAt = now;
      set.verificationMethod = v.verificationMethod;
      set.evidenceDescription = v.evidenceDescription;
      set.evidenceDocumentId = v.evidenceDocumentId ?? null;
      break;
    case "closed":
      set.closedAt = now;
      break;
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(deletionRequest)
      .set(set)
      .where(
        and(
          eq(deletionRequest.id, id),
          eq(deletionRequest.status, current.status),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      {
        error: "The deletion request changed in the meantime; reload it",
        detailCode: "concurrent_change",
      },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
