// PATCH  /api/v1/programmes/journeys/[id]/steps/[stepId]/subtasks/[subtaskId]
// DELETE /api/v1/programmes/journeys/[id]/steps/[stepId]/subtasks/[subtaskId]

import {
  db,
  programmeJourneySubtask,
  programmeJourneyEvent,
  PROGRAMME_SUBTASK_STATUS_VALUES,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { reverseSyncSubtaskCompletion } from "@grc/db";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";

const patchSubtaskSchema = z
  .object({
    title: z.string().min(2).max(300).optional(),
    description: z.string().max(5000).nullable().optional(),
    status: z.enum(PROGRAMME_SUBTASK_STATUS_VALUES).optional(),
    ownerId: z.string().guid().nullable().optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    completionNotes: z.string().max(5000).nullable().optional(),
    deliverableType: z.string().max(80).nullable().optional(),
    // Cost + effort tracking (Sprint 4)
    costEstimate: z.number().min(0).max(99999999).nullable().optional(),
    costActual: z.number().min(0).max(99999999).nullable().optional(),
    costCurrency: z.string().length(3).optional(),
    effortHours: z.number().int().min(0).max(99999).nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "Empty body" });

export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; stepId: string; subtaskId: string }>;
  },
) {
  const ctx = await withAuth("admin", "risk_manager", "control_owner");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id, stepId, subtaskId } = await params;

  const [existing] = await db
    .select()
    .from(programmeJourneySubtask)
    .where(
      and(
        eq(programmeJourneySubtask.id, subtaskId),
        eq(programmeJourneySubtask.journeyStepId, stepId),
        eq(programmeJourneySubtask.orgId, ctx.orgId),
      ),
    )
    .limit(1);
  if (!existing) {
    return Response.json({ error: "Subtask not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = patchSubtaskSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const update: Record<string, unknown> = { ...parsed.data };
  // [OP-533] A subtask copied from a template carries its text in English
  // (`title`) and German (`titleDe`). A text sent back unchanged in either
  // language is no edit; a changed text is the user's own and replaces both,
  // so it shows in every language.
  if (parsed.data.title !== undefined) {
    if (
      parsed.data.title === existing.title ||
      parsed.data.title === existing.titleDe
    ) {
      delete update.title;
    } else {
      update.titleDe = null;
    }
  }
  if (parsed.data.description !== undefined) {
    if (
      parsed.data.description === existing.description ||
      (parsed.data.description !== null &&
        parsed.data.description === existing.descriptionDe)
    ) {
      delete update.description;
    } else {
      update.descriptionDe = null;
    }
  }
  // Status transitions: set startedAt / completedAt automatically
  if (parsed.data.status === "in_progress" && !existing.startedAt) {
    update.startedAt = new Date();
  }
  if (parsed.data.status === "completed") {
    update.completedAt = new Date();
    if (!existing.startedAt) update.startedAt = new Date();
  }
  if (parsed.data.status && parsed.data.status !== "completed") {
    update.completedAt = null;
  }
  update.updatedAt = new Date();
  update.updatedBy = ctx.userId;

  const [updated] = await withAuditContext(ctx, async () =>
    db
      .update(programmeJourneySubtask)
      .set(update)
      .where(eq(programmeJourneySubtask.id, subtaskId))
      .returning(),
  );

  await db.insert(programmeJourneyEvent).values({
    orgId: ctx.orgId,
    journeyId: id,
    stepId,
    eventType: "subtask.updated",
    actorId: ctx.userId,
    payload: { subtaskId, fields: Object.keys(parsed.data) },
  });

  // Reverse-sync: if the subtask was projected from a SoA entry and is now
  // completed, bump the SoA entry's implementation status to "implemented".
  let soaSync: Awaited<ReturnType<typeof reverseSyncSubtaskCompletion>> | null =
    null;
  if (parsed.data.status === "completed") {
    try {
      soaSync = await reverseSyncSubtaskCompletion(db, subtaskId, ctx.orgId);
    } catch (err) {
      log.error("[subtask PATCH] reverse SoA sync failed", { err });
    }
  }

  return Response.json({ data: updated, soaSync });
});
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; stepId: string; subtaskId: string }>;
  },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("programme", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id, stepId, subtaskId } = await params;

  const [existing] = await db
    .select({ id: programmeJourneySubtask.id })
    .from(programmeJourneySubtask)
    .where(
      and(
        eq(programmeJourneySubtask.id, subtaskId),
        eq(programmeJourneySubtask.journeyStepId, stepId),
        eq(programmeJourneySubtask.orgId, ctx.orgId),
      ),
    )
    .limit(1);
  if (!existing) {
    return Response.json({ error: "Subtask not found" }, { status: 404 });
  }

  await withAuditContext(ctx, async () =>
    db
      .delete(programmeJourneySubtask)
      .where(eq(programmeJourneySubtask.id, subtaskId)),
  );

  await db.insert(programmeJourneyEvent).values({
    orgId: ctx.orgId,
    journeyId: id,
    stepId,
    eventType: "subtask.deleted",
    actorId: ctx.userId,
    payload: { subtaskId },
  });

  return Response.json({ data: { ok: true } });
});
