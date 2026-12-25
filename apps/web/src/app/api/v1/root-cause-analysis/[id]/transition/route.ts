import { db, rootCauseAnalysis } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  canTransitionRca,
  RCA_TRANSITIONS,
  rootCauseAnalysisTransitionSchema,
  type RcaStatus,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";

// [OP-472] POST /api/v1/root-cause-analysis/:id/transition
//
//   open <-> in_progress <-> completed -> closed
//
// Completing requires at least one recorded root cause; closing is the
// review step and is reserved for admin, auditor and risk_manager.

type IdCtx = { params: Promise<{ id: string }> };

const CLOSING_ROLES = ["admin", "auditor", "risk_manager"];

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
    "quality_manager",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const where = and(
    eq(rootCauseAnalysis.id, id),
    eq(rootCauseAnalysis.orgId, ctx.orgId),
  );
  const [existing] = await db
    .select({
      status: rootCauseAnalysis.status,
      rootCauses: rootCauseAnalysis.rootCauses,
    })
    .from(rootCauseAnalysis)
    .where(where);
  if (!existing) {
    return Response.json(
      { error: "Root cause analysis not found" },
      { status: 404 },
    );
  }

  const body = rootCauseAnalysisTransitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const target = body.data.status;
  const current = existing.status;

  if (!canTransitionRca(current, target)) {
    const allowed = RCA_TRANSITIONS[current as RcaStatus] ?? [];
    return Response.json(
      {
        error: `Invalid transition from '${current}' to '${target}'. Allowed: ${allowed.join(", ") || "none"}`,
      },
      { status: 422 },
    );
  }
  if (
    target === "completed" &&
    !(Array.isArray(existing.rootCauses) && existing.rootCauses.length > 0)
  ) {
    return Response.json(
      {
        error: "Record at least one root cause before completing the analysis",
      },
      { status: 422 },
    );
  }
  if (
    target === "closed" &&
    !CLOSING_ROLES.some((r) => ctx.roles?.includes(r))
  ) {
    return Response.json(
      { error: "Closing an analysis requires admin, auditor or risk_manager" },
      { status: 403 },
    );
  }

  const now = new Date();
  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(rootCauseAnalysis)
        .set({
          status: target,
          updatedAt: now,
          ...(target === "completed" ? { completedAt: now } : {}),
          ...(target === "in_progress" && current === "completed"
            ? { completedAt: null }
            : {}),
        })
        .where(and(where, eq(rootCauseAnalysis.status, current)))
        .returning();
      return row;
    },
    { actionDetail: `Root cause analysis ${current} -> ${target}` },
  );
  if (!updated) {
    return Response.json(
      { error: "The analysis changed meanwhile; reload it" },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
