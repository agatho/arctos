// POST /api/v1/bcms/crisis/[id]/transition
//
// Sprint 2.4: crisis status transitions with gates B9/B10.

import { db, crisisScenario, crisisLog, crisisCommunicationLog } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  validateCrisisTransition,
  type CrisisSnapshot,
  type CrisisStatus,
} from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  targetStatus: z.enum(["standby", "activated", "resolved", "post_mortem"]),
  reason: z.string().max(2000).optional(),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const [crisis] = await db
    .select()
    .from(crisisScenario)
    .where(and(eq(crisisScenario.id, id), eq(crisisScenario.orgId, ctx.orgId)));
  if (!crisis) {
    return Response.json(
      { error: "Crisis scenario not found" },
      { status: 404 },
    );
  }

  const [{ logCount }] = await db
    .select({ logCount: sql<number>`count(*)::int` })
    .from(crisisLog)
    .where(eq(crisisLog.crisisScenarioId, id));

  // [OP-353] Counted by crisis_id. The column has no declared foreign key,
  // which is why this was a fixed 0; POST /bcms/crisis/[id]/notify writes
  // it. A failed attempt counts too: gate B10 asks whether communication
  // was documented, and a refused channel is documented.
  const [{ commCount }] = await db
    .select({ commCount: sql<number>`count(*)::int` })
    .from(crisisCommunicationLog)
    .where(
      and(
        eq(crisisCommunicationLog.crisisId, id),
        eq(crisisCommunicationLog.orgId, ctx.orgId),
      ),
    );

  const snapshot: CrisisSnapshot = {
    status: crisis.status,
    name: crisis.name,
    severity: crisis.severity,
    bcpId: crisis.bcpId,
    activatedAt: crisis.activatedAt,
    activatedBy: crisis.activatedBy,
    resolvedAt: crisis.resolvedAt,
    postMortemNotes: crisis.postMortemNotes,
    logEntryCount: logCount ?? 0,
    communicationCount: commCount,
  };

  const validation = validateCrisisTransition({
    currentStatus: crisis.status as CrisisStatus,
    targetStatus: parsed.data.targetStatus,
    snapshot,
    activatingUserId: ctx.userId,
  });

  if (!validation.allowed) {
    return Response.json(
      {
        blocked: true,
        currentStatus: crisis.status,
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
    if (parsed.data.targetStatus === "activated") {
      updates.activatedAt = new Date();
      updates.activatedBy = ctx.userId;
    }
    if (parsed.data.targetStatus === "resolved") {
      updates.resolvedAt = new Date();
    }

    const [updated] = await tx
      .update(crisisScenario)
      .set(updates)
      .where(
        and(eq(crisisScenario.id, id), eq(crisisScenario.orgId, ctx.orgId)),
      )
      .returning();
    return updated;
  });

  // Automatic log entry for the transition
  await withAuditContext(ctx, async (tx) => {
    await tx.insert(crisisLog).values({
      crisisScenarioId: id,
      orgId: ctx.orgId,
      entryType: "status_change",
      title: `Status-Change: ${crisis.status} → ${parsed.data.targetStatus}`,
      description: parsed.data.reason ?? null,
      createdBy: ctx.userId,
    });
  });

  return Response.json({
    data: result,
    previousStatus: crisis.status,
    blockers: validation.blockers,
  });
});
