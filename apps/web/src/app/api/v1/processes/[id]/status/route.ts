import {
  db,
  process,
  processVersion,
  processApprovalStep,
  notification,
} from "@grc/db";
import { transitionProcessStatusSchema } from "@grc/shared";
import {
  validateStatusTransition,
  TRANSITIONS_REQUIRING_COMMENT,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, sql } from "drizzle-orm";
import { withAuth, withAuditContext, withReadContext } from "@/lib/api";
import { emitEntityStatusChanged } from "@/lib/entity-events";
import type { ProcessStatus } from "@grc/shared";
import { evaluateTransitionGates } from "@/lib/process-gates";
import { promoteWorkingVersion } from "@/lib/process-working-version";
// [ARCTOS-FULL-2026-08-31 · OP-002] see `../../_lib/bpmn-lanes.ts`.
import { syncLanesFromCurrentVersion } from "../../_lib/sync-process-lanes";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";

// PUT /api/v1/processes/:id/status — Status transition
// (also exported as PATCH below for client robustness — B1.3)
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  // [OP-523] The roles of PROCESS_TRANSITION_ROLES. The auditor (third
  // line) is not among them: it approves, rejects and sends back nothing.
  const ctx = await withAuth(
    "admin",
    "process_owner",
    "risk_manager",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const body = transitionProcessStatusSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Fetch existing process
  const [existing] = await db
    .select({
      id: process.id,
      status: process.status,
      processOwnerId: process.processOwnerId,
      reviewerId: process.reviewerId,
      name: process.name,
    })
    .from(process)
    .where(
      and(
        eq(process.id, id),
        eq(process.orgId, ctx.orgId),
        isNull(process.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Process not found" }, { status: 404 });
  }

  const currentStatus = existing.status as ProcessStatus;
  const targetStatus = body.data.status;

  // [ARCTOS-FULL-2026-08-31 · OP-099] The same single query as in the
  // resolve route: the FIRST role row without ORDER BY decided the status
  // change. The index `uor_user_org_role_active_uniq` sorts by the enum
  // declaration order of `user_role`, not by strength of permissions — a
  // user with `process_owner` and `auditor` was evaluated as `auditor` and
  // got 403 on a transition that `process_owner` allows.
  //
  // A membership is not a ranking: the user HAS all of their roles at the
  // same time. The transition is therefore allowed as soon as ANY of them
  // allows it. `ctx.roles` returns exactly the roles of this org, freshly
  // read from the database (apps/web/src/auth.ts, fetchFreshRoles) — the
  // same source that `withAuth` above already checked against.
  const rolesInOrg = ctx.roles?.length ? ctx.roles : ["viewer"];
  const isReviewer = existing.reviewerId === ctx.userId;

  // Validate transition — allowed if one of the held roles allows it. On
  // rejection the message of the FIRST role is returned; it names the
  // transition, and that is the actual reason.
  let validation: { valid: boolean; error?: string } = { valid: false };
  for (const candidate of rolesInOrg) {
    validation = validateStatusTransition(
      currentStatus,
      targetStatus,
      candidate,
      isReviewer,
    );
    if (validation.valid) break;
  }

  if (!validation.valid) {
    return Response.json({ error: validation.error }, { status: 403 });
  }

  // Check comment requirement
  const transitionKey = `${currentStatus}->${targetStatus}`;
  if (
    TRANSITIONS_REQUIRING_COMMENT.includes(transitionKey) &&
    !body.data.comment
  ) {
    return Response.json(
      { error: `Comment is required for transition ${transitionKey}` },
      { status: 422 },
    );
  }

  // BPM Overhaul Phase 3: structured gate-checks via evaluateTransitionGates.
  // Replaces the ad-hoc version pre-condition; the gate library now owns it.
  if (["in_review", "approved", "published"].includes(targetStatus)) {
    // withReadContext sets app.current_org_id — required because the gate
    // library reads FORCE-RLS tables (process_sign_off) since B2.2.
    const blockers = await withReadContext(ctx, async (tx) =>
      evaluateTransitionGates({
        tx,
        processId: id,
        orgId: ctx.orgId,
        // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] `targetStatus`
        // comes from `transitionProcessStatusSchema` and thus has exactly
        // the five values that `ProcessStatus` names; the assertion was
        // superfluous.
        target: targetStatus,
      }),
    );
    const errorBlockers = blockers.filter((b) => b.severity === "error");
    if (errorBlockers.length > 0) {
      return Response.json(
        {
          error: "Transition blocked by unmet gates",
          blockers,
          targetStatus,
        },
        { status: 422 },
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const updateData: Record<string, unknown> = {
      status: targetStatus,
      updatedBy: ctx.userId,
      updatedAt: new Date(),
    };

    // Set publishedAt when publishing
    if (targetStatus === "published") {
      updateData.publishedAt = new Date();
    }

    const [row] = await tx
      .update(process)
      .set(updateData)
      .where(and(eq(process.id, id), eq(process.orgId, ctx.orgId)))
      .returning();

    // BPM Overhaul Phase 6 P6: auto-version on major status transitions.
    // Snapshots the current bpmn_xml of the active version into a new version
    // row so the audit trail and diff-view have a stable per-status anchor.
    if (["approved", "published", "archived"].includes(targetStatus)) {
      try {
        // B2.4 Release-Cycle: if a working copy exists it is promoted to
        // the next released version on (re-)approval / publication —
        // instead of snapshotting the old released state.
        let promoted: { id: string; versionNumber: number } | null = null;
        if (targetStatus === "approved" || targetStatus === "published") {
          promoted = await promoteWorkingVersion({
            tx,
            processId: id,
            orgId: ctx.orgId,
            userId: ctx.userId,
          });
          // [ARCTOS-FULL-2026-08-31 · OP-002] The promotion synchronises
          // `process_step`, but not `process_lane`. Without this call the
          // lane table showed the state before the working copy after a
          // publication.
          if (promoted) {
            try {
              await syncLanesFromCurrentVersion({
                tx,
                processId: id,
                orgId: ctx.orgId,
                userId: ctx.userId,
              });
            } catch (e) {
              log.error(
                "[processes/status] process_lane sync after promotion failed",
                {
                  err: e,
                },
              );
            }
          }
        }

        if (!promoted) {
          const [curr] = await tx
            .select({
              bpmnXml: processVersion.bpmnXml,
              diagramJson: processVersion.diagramJson,
              versionNumber: processVersion.versionNumber,
            })
            .from(processVersion)
            .where(
              and(
                eq(processVersion.processId, id),
                eq(processVersion.isCurrent, true),
              ),
            )
            .limit(1);

          if (curr) {
            // Number past ALL rows (incl. a possible working copy) so the
            // (process_id, version_number) unique index cannot collide.
            const [maxRow] = await tx
              .select({
                max: sql<number>`COALESCE(MAX(${processVersion.versionNumber}), 0)`,
              })
              .from(processVersion)
              .where(eq(processVersion.processId, id));
            const nextNumber = Number(maxRow?.max ?? 0) + 1;

            await tx
              .update(processVersion)
              .set({ isCurrent: false })
              .where(
                and(
                  eq(processVersion.processId, id),
                  eq(processVersion.isCurrent, true),
                ),
              );

            await tx.insert(processVersion).values({
              processId: id,
              orgId: ctx.orgId,
              versionNumber: nextNumber,
              bpmnXml: curr.bpmnXml,
              diagramJson: curr.diagramJson,
              isCurrent: true,
              versionType: "released",
              changeSummary: `Auto-version on status -> ${targetStatus}`,
              createdBy: ctx.userId,
            });

            await tx
              .update(process)
              .set({ currentVersion: nextNumber })
              .where(eq(process.id, id));
          }
        }
      } catch (e) {
        // Auto-versioning is best-effort; do not block the state transition.
        log.error("[processes/status] auto-versioning failed", { err: e });
      }
    }

    // B2.3 Acknowledgement: on publish, pending acknowledgment steps become
    // active and every assignee is notified.
    if (targetStatus === "published") {
      try {
        const ackSteps = await tx
          .select({
            id: processApprovalStep.id,
            assigneeUserId: processApprovalStep.assigneeUserId,
          })
          .from(processApprovalStep)
          .where(
            and(
              eq(processApprovalStep.processId, id),
              eq(processApprovalStep.orgId, ctx.orgId),
              eq(processApprovalStep.stepType, "acknowledgment"),
              eq(processApprovalStep.status, "pending"),
            ),
          );

        for (const step of ackSteps) {
          await tx
            .update(processApprovalStep)
            .set({
              status: "in_progress",
              updatedAt: new Date(),
              updatedBy: ctx.userId,
            })
            .where(eq(processApprovalStep.id, step.id));

          if (step.assigneeUserId) {
            await tx.insert(notification).values({
              userId: step.assigneeUserId,
              orgId: ctx.orgId,
              type: "approval_request",
              entityType: "process",
              entityId: id,
              title: `Acknowledgment requested: ${existing.name}`,
              message: body.data.comment ?? null,
              channel: "both",
              templateKey: "process_acknowledgment_requested",
              templateData: {
                processId: id,
                processName: existing.name,
                requestedBy: ctx.userId,
                // [OP-448] Resolved in the reader's language (app and mail).
                bodyKey: "process_acknowledgment_requested",
                bodyParams: {
                  processName: existing.name,
                  comment: body.data.comment ?? "",
                },
              },
              createdBy: ctx.userId,
            });
          }
        }
      } catch (e) {
        log.error("[processes/status] acknowledgment activation failed", {
          err: e,
        });
      }
    }

    // Send notifications based on transition type
    if (targetStatus === "in_review" && existing.reviewerId) {
      await tx.insert(notification).values({
        userId: existing.reviewerId,
        orgId: ctx.orgId,
        type: "approval_request",
        entityType: "process",
        entityId: id,
        title: `Process review requested: ${existing.name}`,
        message: body.data.comment ?? null,
        channel: "both",
        templateKey: "process_review_requested",
        templateData: {
          processId: id,
          processName: existing.name,
          requestedBy: ctx.userId,
          bodyKey: "process_review_requested",
          bodyParams: {
            processName: existing.name,
            comment: body.data.comment ?? "",
          },
        },
        createdBy: ctx.userId,
      });
    }

    if (
      (targetStatus === "approved" || targetStatus === "draft") &&
      existing.processOwnerId
    ) {
      const notifType =
        targetStatus === "approved" ? "status_change" : "status_change";
      const title =
        targetStatus === "approved"
          ? `Process approved: ${existing.name}`
          : `Process returned to draft: ${existing.name}`;

      await tx.insert(notification).values({
        userId: existing.processOwnerId,
        orgId: ctx.orgId,
        type: notifType,
        entityType: "process",
        entityId: id,
        title,
        message: body.data.comment ?? null,
        channel: "both",
        templateKey:
          targetStatus === "approved" ? "process_approved" : "process_rejected",
        templateData: {
          processId: id,
          processName: existing.name,
          reviewedBy: ctx.userId,
          comment: body.data.comment,
          bodyKey:
            targetStatus === "approved"
              ? "process_approved"
              : "process_returned_to_draft",
          bodyParams: {
            processName: existing.name,
            comment: body.data.comment ?? "",
          },
        },
        createdBy: ctx.userId,
      });
    }

    return row;
  });

  // Webhook fan-out (best-effort, after commit — never fails the request)
  if (updated) {
    emitEntityStatusChanged({
      orgId: ctx.orgId,
      entityType: "process",
      entityId: id,
      userId: ctx.userId,
      oldStatus: currentStatus,
      newStatus: targetStatus,
      data: { name: existing.name },
    });
  }

  return Response.json({ data: updated });
});
// B1.3: PATCH alias — the UI historically called PATCH while only PUT was
// exported; accept both so older clients keep working.
export { PUT as PATCH };
