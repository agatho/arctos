import { db, wbCase, wbInvestigation, wbInvestigationLog } from "@grc/db";
import {
  createInvestigationSchema,
  advanceInvestigationPhaseSchema,
  isValidInvestigationTransition,
  INVESTIGATION_TRANSITIONS,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count, inArray } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { isUuidParam, invalidUuidParam } from "@/lib/query-schema";
import {
  WB_HANDLER_ROLES,
  WB_READ_ROLES,
  assignedCases,
  caseInOrg,
  denyCaseAccess,
  handlesCases,
  redactFor,
} from "@/lib/whistleblowing-access";

// #WAVE13-RBAC-03: risk_manager removed from all three handlers — HinSchG
// case files contain protected reporter identities (§§16, 32 HinSchG) and
// don't belong in regular risk-management workflows. Replaced with the
// whistleblowing officer set + auditor (LoD3 oversight).
//
// [OP-381] The auditor reads only (see lib/whistleblowing-access.ts): the
// decision and recommended actions are case content and are left out of
// the auditor's rows.

// GET /api/v1/whistleblowing/investigations
export const GET = withErrorHandler(async function GET(req: Request) {
  // #WAVE19-W7: admin removed (HinSchG isolation; see /cases/route.ts).
  // Auditor retained for LoD3 oversight per §16/§32 HinSchG (assurance
  // that the channel exists + works, without exposing case-content).
  const ctx = await withAuth(...WB_READ_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const { page, limit, offset } = paginate(url.searchParams);
  const phase = url.searchParams.get("phase");

  const conditions = [eq(wbInvestigation.orgId, ctx.orgId)];
  if (phase) conditions.push(eq(wbInvestigation.phase, phase));
  // [OP-399] An ombudsperson sees the investigations of assigned cases.
  const scope = await assignedCases(ctx);
  if (scope !== null) {
    if (scope.size === 0) return paginatedResponse([], 0, page, limit);
    conditions.push(inArray(wbInvestigation.caseId, [...scope.keys()]));
  }
  const where = and(...conditions);

  // [OP-381] With the case number, and the real total (was the page length).
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ investigation: wbInvestigation, caseNumber: wbCase.caseNumber })
      .from(wbInvestigation)
      .innerJoin(wbCase, eq(wbCase.id, wbInvestigation.caseId))
      .where(where)
      .orderBy(desc(wbInvestigation.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(wbInvestigation).where(where),
  ]);

  const handler = handlesCases(ctx.roles);
  return paginatedResponse(
    rows.map((r) => ({
      ...redactFor(r.investigation, handler, [
        "decisionOutcome",
        "recommendedActions",
        "finalReportDocumentId",
      ]),
      caseNumber: r.caseNumber,
      nextPhases: INVESTIGATION_TRANSITIONS[r.investigation.phase] ?? [],
    })),
    total,
    page,
    limit,
  );
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...WB_HANDLER_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const body = createInvestigationSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  if (!(await caseInOrg(ctx.orgId, body.data.caseId))) {
    return Response.json({ error: "Case not found" }, { status: 404 });
  }
  const denied = await denyCaseAccess(
    ctx,
    body.data.caseId,
    "handle",
    "open_investigation",
  );
  if (denied) return denied;
  // [OP-381] One investigation per case; a second one split the record.
  const [existing] = await db
    .select({ id: wbInvestigation.id })
    .from(wbInvestigation)
    .where(
      and(
        eq(wbInvestigation.orgId, ctx.orgId),
        eq(wbInvestigation.caseId, body.data.caseId),
      ),
    );
  if (existing) {
    return Response.json(
      { error: "This case already has an investigation", id: existing.id },
      { status: 409 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [investigation] = await tx
      .insert(wbInvestigation)
      .values({
        orgId: ctx.orgId,
        caseId: body.data.caseId,
        priority: body.data.priority,
      })
      .returning();

    await tx.insert(wbInvestigationLog).values({
      investigationId: investigation.id,
      activityType: "status_changed",
      description: "Investigation created in intake phase",
      performedBy: ctx.userId,
    });

    return investigation;
  });

  return Response.json({ data: created }, { status: 201 });
});

// PATCH /api/v1/whistleblowing/investigations?id=...
export const PATCH = withErrorHandler(async function PATCH(req: Request) {
  const ctx = await withAuth(...WB_HANDLER_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const investigationId = url.searchParams.get("id");
  if (!investigationId)
    return Response.json({ error: "id required" }, { status: 400 });
  if (!isUuidParam(investigationId)) return invalidUuidParam(req, "id");

  const body = advanceInvestigationPhaseSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  const [current] = await db
    .select()
    .from(wbInvestigation)
    .where(
      and(
        eq(wbInvestigation.id, investigationId),
        eq(wbInvestigation.orgId, ctx.orgId),
      ),
    );
  if (!current)
    return Response.json({ error: "Investigation not found" }, { status: 404 });
  const denied = await denyCaseAccess(
    ctx,
    current.caseId,
    "handle",
    "investigation_phase",
  );
  if (denied) return denied;

  if (!isValidInvestigationTransition(current.phase, body.data.newPhase)) {
    return Response.json(
      {
        error: `Invalid transition from ${current.phase} to ${body.data.newPhase}`,
      },
      { status: 400 },
    );
  }

  const phaseTimestamps: Record<string, Record<string, Date>> = {
    triage: { triageDate: new Date() },
    investigation: { investigationStart: new Date() },
    decision: { decisionDate: new Date() },
    resolution: { resolutionDate: new Date() },
    closed: { closedDate: new Date() },
  };

  const updated = await withAuditContext(ctx, async (tx) => {
    // [OP-381] Conditional on the phase read above, so two concurrent
    // transitions cannot both apply (the second would skip a phase).
    const [row] = await tx
      .update(wbInvestigation)
      .set({
        phase: body.data.newPhase,
        ...phaseTimestamps[body.data.newPhase],
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(wbInvestigation.id, investigationId),
          eq(wbInvestigation.phase, current.phase),
        ),
      )
      .returning();
    if (!row) return null;

    await tx.insert(wbInvestigationLog).values({
      investigationId: investigationId,
      activityType: "status_changed",
      description: `Phase advanced from ${current.phase} to ${body.data.newPhase}. ${body.data.justification || ""}`,
      performedBy: ctx.userId,
    });

    return row;
  });
  if (!updated) {
    return Response.json(
      { error: "The investigation changed in the meantime; reload it" },
      { status: 409 },
    );
  }

  return Response.json({ data: updated });
});
